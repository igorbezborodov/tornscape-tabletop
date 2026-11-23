import { create } from 'zustand';
import { useGameStore } from '../store/gameStore';
import { useAgentConfigStore } from '../agent/configStore';
import type { PlayerId } from '../types/game';
import {
  BLOCKED_ACTIONS,
  LOCAL_ONLY_ACTIONS,
  isAuthoritativeAction,
} from './actions';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkClientMessage,
  type NetworkServerMessage,
  type NetworkStateSnapshot,
} from './protocol';
import { reviveSnapshot, serializeState } from './snapshot';
import { setNetworkUi } from './status';

const SESSION_KEY = 'tornscape:network:session';

type NetworkRole = 'host' | 'guest';
type NetworkStatus = 'idle' | 'connecting' | 'joined' | 'error';

type SavedNetworkSession = {
  role: NetworkRole;
  serverUrl: string;
  roomCode: string;
  token: string;
};

type NetworkStore = {
  status: NetworkStatus;
  role: NetworkRole | null;
  seat: PlayerId | null;
  roomCode: string;
  serverUrl: string;
  token: string;
  error: string | null;
  lastActionError: string | null;
  revision: number;
  promptPlayer: PlayerId | null;
  promptKind: string | null;
  peers: Record<PlayerId, boolean>;
  urls: string[];
  /** Создать комнату из текущей локальной партии. */
  hostGame: () => void;
  /** Присоединиться к комнате по адресу (IP:порт или ws://...) и коду. */
  joinGame: (address: string, roomCode: string) => void;
  /** Восстановить прошлую сессию после перезагрузки страницы. */
  restoreSession: () => boolean;
  /** Выйти из комнаты и вернуться к локальной игре. */
  leaveGame: () => void;
  clearError: () => void;
};

let socket: WebSocket | null = null;
let socketIntentional = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let currentRole: NetworkRole = 'guest';
let commandSeq = 0;
let proxyInstalled = false;

const originalHydrate =
  useGameStore.getState().hydrateGame;

const wsUrlFor = (address: string): string => {
  const raw = address.trim();
  if (!raw) {
    const protocol =
      typeof location !== 'undefined' && location.protocol === 'https:'
        ? 'wss:'
        : 'ws:';
    const host =
      typeof location !== 'undefined' ? location.host : '127.0.0.1:3417';
    return `${protocol}//${host}/ws`;
  }
  if (/^wss?:\/\//i.test(raw)) {
    return raw.endsWith('/ws') ? raw : `${raw.replace(/\/+$/, '')}/ws`;
  }
  let host = raw
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  if (!/:\d+$/.test(host)) host = `${host}:3417`;
  return `ws://${host}/ws`;
};

const sessionStorageSafe = (): Storage | null => {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
};

const saveSession = (session: SavedNetworkSession): void => {
  sessionStorageSafe()?.setItem(SESSION_KEY, JSON.stringify(session));
};

const loadSession = (): SavedNetworkSession | null => {
  const storage = sessionStorageSafe();
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedNetworkSession>;
    if (
      (parsed.role !== 'host' && parsed.role !== 'guest') ||
      typeof parsed.serverUrl !== 'string' ||
      typeof parsed.roomCode !== 'string' ||
      typeof parsed.token !== 'string'
    ) {
      return null;
    }
    return parsed as SavedNetworkSession;
  } catch {
    return null;
  }
};

const clearSession = (): void => {
  sessionStorageSafe()?.removeItem(SESSION_KEY);
};

const send = (message: NetworkClientMessage): void => {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(message));
};

const sendCommand = (action: string, args: unknown[]): void => {
  commandSeq += 1;
  send({
    type: 'command',
    protocol: NETWORK_PROTOCOL_VERSION,
    seq: commandSeq,
    action,
    args,
  });
};

const applySnapshot = (
  snapshot: NetworkStateSnapshot,
): void => {
  originalHydrate(reviveSnapshot(snapshot.state));
  useNetworkStore.setState({
    status: 'joined',
    seat: snapshot.viewer,
    revision: snapshot.revision,
    promptPlayer: snapshot.prompt?.player ?? null,
    promptKind: snapshot.prompt?.kind ?? null,
    error: null,
  });
  setNetworkUi({ status: 'joined', seat: snapshot.viewer });
};

const installActionProxy = (): void => {
  if (proxyInstalled) return;
  proxyInstalled = true;
  useGameStore.setState(state => {
    const next: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(state)) {
      if (typeof value !== 'function') continue;
      if (LOCAL_ONLY_ACTIONS.has(name)) continue;
      if (name === 'hydrateGame') continue;
      if (BLOCKED_ACTIONS.has(name)) {
        next[name] = () => undefined;
        continue;
      }
      // Незарегистрированные методы не отправляем: если это чистый
      // getter, он должен остаться локальным, а не превратиться в дыру.
      if (!isAuthoritativeAction(name)) continue;
      next[name] = (...args: unknown[]) => {
        sendCommand(name, args);
        // UI местами использует синхронный boolean. На LAN снимок придёт
        // сразу после команды; сервер всё равно останется авторитетом.
        return true;
      };
    }
    return next as never;
  });
};

const closeSocket = (): void => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    socketIntentional = true;
    try {
      socket.close();
    } catch {
      // Сокет мог уже закрыться.
    }
    socket = null;
  }
};

type ConnectOptions = {
  role: NetworkRole;
  serverUrl: string;
  roomCode?: string;
  token?: string;
  hostState?: Record<string, unknown> | null;
};

const connect = (options: ConnectOptions): void => {
  closeSocket();
  socketIntentional = false;
  reconnectAttempts = 0;
  currentRole = options.role;
  useNetworkStore.setState({
    status: 'connecting',
    role: options.role,
    serverUrl: options.serverUrl,
    roomCode: options.roomCode ?? '',
    error: null,
    lastActionError: null,
  });
  setNetworkUi({ status: 'connecting' });
  let ws: WebSocket;
  try {
    ws = new WebSocket(options.serverUrl);
  } catch (error) {
    useNetworkStore.setState({
      status: 'error',
      error:
        error instanceof Error
          ? error.message
          : 'Не удалось открыть WebSocket.',
    });
    setNetworkUi({ status: 'error', seat: null });
    return;
  }
  socket = ws;
  ws.onopen = () => {
    reconnectAttempts = 0;
    if (options.role === 'host' && options.hostState) {
      send({
        type: 'host',
        protocol: NETWORK_PROTOCOL_VERSION,
        state: options.hostState,
        seat: 'player1',
      });
      return;
    }
    if (options.token) {
      send({
        type: 'resume',
        protocol: NETWORK_PROTOCOL_VERSION,
        roomCode: options.roomCode ?? '',
        token: options.token,
      });
      return;
    }
    send({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: options.roomCode ?? '',
    });
  };
  ws.onmessage = event => {
    handleServerMessage(event.data);
  };
  ws.onerror = () => {
    // Close придёт следом; сообщение об ошибке покажет onclose.
  };
  ws.onclose = () => {
    socket = null;
    if (socketIntentional) return;
    const state = useNetworkStore.getState();
    if (state.status === 'joined' || state.status === 'connecting') {
      const session = loadSession();
      if (
        session &&
        session.token &&
        reconnectAttempts < 5 &&
        (state.role === 'host' || state.role === 'guest')
      ) {
        reconnectAttempts += 1;
        useNetworkStore.setState({
          status: 'connecting',
          error: `Соединение потеряно. Переподключение (${reconnectAttempts}/5)…`,
        });
        setNetworkUi({ status: 'connecting' });
        reconnectTimer = setTimeout(() => {
          connect({
            role: session.role,
            serverUrl: session.serverUrl,
            roomCode: session.roomCode,
            token: session.token,
          });
        }, 1500);
        return;
      }
    }
    useNetworkStore.setState({
      status: 'error',
      error: 'Соединение с сервером закрыто.',
    });
    setNetworkUi({ status: 'error' });
  };
};

const handleServerMessage = (raw: unknown): void => {
  let message: NetworkServerMessage;
  try {
    message = JSON.parse(String(raw)) as NetworkServerMessage;
  } catch {
    useNetworkStore.setState({
      lastActionError: 'Сервер прислал некорректное сообщение.',
    });
    return;
  }
  if (message.protocol !== NETWORK_PROTOCOL_VERSION) {
    useNetworkStore.setState({
      status: 'error',
      error: 'Версия сетевого протокола не совпадает с сервером.',
    });
    return;
  }
  switch (message.type) {
    case 'joined': {
      useAgentConfigStore.getState().resetControllers();
      useNetworkStore.setState({
        status: 'joined',
        seat: message.seat,
        roomCode: message.roomCode,
        token: message.token,
        urls: message.urls ?? [],
        promptPlayer: message.snapshot.prompt?.player ?? null,
        promptKind: message.snapshot.prompt?.kind ?? null,
        error: null,
        peers: {
          player1: message.seat === 'player1',
          player2: message.seat === 'player2',
        },
      });
      saveSession({
        role: currentRole,
        serverUrl: useNetworkStore.getState().serverUrl,
        roomCode: message.roomCode,
        token: message.token,
      });
      applySnapshot(message.snapshot);
      installActionProxy();
      return;
    }
    case 'snapshot':
      applySnapshot(message.snapshot);
      return;
    case 'commandResult':
      useNetworkStore.setState({
        lastActionError: message.ok
          ? null
          : message.error ?? 'Сервер отклонил действие.',
      });
      return;
    case 'peer':
      useNetworkStore.setState(state => ({
        peers: { ...state.peers, [message.seat]: message.connected },
      }));
      return;
    case 'error':
      useNetworkStore.setState({ error: message.message });
      if (
        message.code === 'protocol' ||
        message.code === 'not-hosted' ||
        message.code === 'bad-room' ||
        message.code === 'room-full' ||
        message.code === 'bad-token' ||
        message.code === 'already-hosted'
      ) {
        closeSocket();
        useNetworkStore.setState({ status: 'error' });
        setNetworkUi({ status: 'error' });
      }
      return;
    case 'pong':
      return;
    default:
      return;
  }
};

export const useNetworkStore = create<NetworkStore>(set => ({
  status: 'idle',
  role: null,
  seat: null,
  roomCode: '',
  serverUrl: '',
  token: '',
  error: null,
  lastActionError: null,
  revision: 0,
  promptPlayer: null,
  promptKind: null,
  peers: { player1: false, player2: false },
  urls: [],
  hostGame: () => {
    const state = useGameStore.getState();
    if (state.units.length === 0 || state.setupStage !== 'complete') {
      set({
        status: 'error',
        error:
          'Сначала соберите ростеры и завершите подготовку партии. Затем создайте сетевую комнату.',
      });
      return;
    }
    const hostState = serializeState(
      state as unknown as Record<string, unknown>,
    );
    connect({
      role: 'host',
      serverUrl: wsUrlFor(''),
      hostState,
    });
  },
  joinGame: (address, roomCode) => {
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      set({ status: 'error', error: 'Введите код комнаты.' });
      return;
    }
    const session = loadSession();
    const serverUrl = wsUrlFor(address);
    const token =
      session &&
      session.serverUrl === serverUrl &&
      session.roomCode.toUpperCase() === code
        ? session.token
        : undefined;
    connect({
      role: 'guest',
      serverUrl,
      roomCode: code,
      token,
    });
  },
  restoreSession: () => {
    const session = loadSession();
    if (!session) return false;
    connect({
      role: session.role,
      serverUrl: session.serverUrl,
      roomCode: session.roomCode,
      token: session.token,
    });
    return true;
  },
  leaveGame: () => {
    closeSocket();
    clearSession();
    set({
      status: 'idle',
      role: null,
      seat: null,
      roomCode: '',
      token: '',
      error: null,
      lastActionError: null,
      promptPlayer: null,
      promptKind: null,
      peers: { player1: false, player2: false },
    });
    setNetworkUi({ status: 'idle', seat: null });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  },
  clearError: () => set({ error: null, lastActionError: null }),
}));

export type SavedSessionInfo = {
  role: NetworkRole;
  serverUrl: string;
  roomCode: string;
};

/** Сведения о сохранённой сессии без токена: для кнопки «Вернуться». */
export const savedSessionInfo = (): SavedSessionInfo | null => {
  const session = loadSession();
  return session
    ? {
        role: session.role,
        serverUrl: session.serverUrl,
        roomCode: session.roomCode,
      }
    : null;
};

/** Нужен панели, чтобы показать, что комната уже кем-то создана. */
export const fetchNetworkInfo = async (): Promise<{
  hosted: boolean;
  roomCode: string;
  urls: string[];
  seats: Record<PlayerId, boolean>;
} | null> => {
  try {
    const response = await fetch('/api/network/info', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as {
      hosted: boolean;
      roomCode: string;
      urls: string[];
      seats: Record<PlayerId, boolean>;
    };
  } catch {
    return null;
  }
};
