import { create } from 'zustand';
import { useGameStore } from '../store/gameStore';
import { useAgentConfigStore } from '../agent/configStore';
import type { PlayerId } from '../types/game';
import type { RosterSelection } from '../lib/rosterRules';
import type { ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';
import {
  BLOCKED_ACTIONS,
  LOCAL_ONLY_ACTIONS,
  isAuthoritativeAction,
} from './actions';
import { validateActionArgs } from './actionArgs';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkClientMessage,
  type NetworkLobbyView,
  type NetworkServerMessage,
  type NetworkStateSnapshot,
} from './protocol';
import { reviveSnapshot, serializeState } from './snapshot';
import { applySnapshotPatch } from './snapshotPatch';
import { setNetworkUi } from './status';

const SESSION_KEY = 'tornscape:network:session';

type NetworkRole = 'host' | 'guest';
type NetworkStatus = 'idle' | 'connecting' | 'joined' | 'error';

type SavedNetworkSession = {
  role: NetworkRole;
  serverUrl: string;
  roomCode: string;
  token: string;
  password?: string;
  name?: string;
};

export type NetworkLobbyOptions = {
  scenario: ScenarioId;
  hazard: HazardTerrainChoice;
  formatPoints: number;
  password?: string;
  name?: string;
};

type NetworkStore = {
  status: NetworkStatus;
  phase: 'lobby' | 'game' | null;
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
  lobby: NetworkLobbyView | null;
  peers: Record<PlayerId, boolean>;
  urls: string[];
  /** Создать лобби, в котором каждый игрок собирает свой ростер. */
  createLobby: (options: NetworkLobbyOptions) => void;
  /** Отправить серверу свой готовый ростер. */
  submitRoster: (roster: RosterSelection) => void;
  /** Хост меняет сценарий/ландшафт/формат до готовности игроков. */
  updateLobbyOptions: (options: Partial<NetworkLobbyOptions>) => void;
  /** Отменить свою готовность и снова редактировать ростер. */
  unready: () => void;
  /** Хост исключает гостя из лобби. */
  kickPlayer: (seat: PlayerId) => void;
  /** Создать комнату из текущей локальной партии (legacy-режим). */
  hostGame: () => void;
  /** Присоединиться к комнате по адресу (IP:порт или ws://...) и коду. */
  joinGame: (
    address: string,
    roomCode: string,
    password?: string,
    name?: string,
  ) => void;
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
let currentPassword = '';
let currentName = '';
let commandSeq = 0;
let proxyInstalled = false;
/** Последний полный/уже пропатченный снимок для применения дельт. */
let lastSnapshotRaw: Record<string, unknown> | null = null;
let lastSnapshotRevision = 0;
let resyncRequested = false;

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
  if (/^https?:\/\//i.test(raw)) {
    // Ссылка туннеля/прокси: у неё порт обычно 443/80, подставлять 3417
    // нельзя, иначе WebSocket уходит на несуществующий порт.
    const url = new URL(raw);
    const path = url.pathname.replace(/\/+$/, '');
    const wsPath = path.endsWith('/ws') ? path : `${path}/ws`;
    return `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}${wsPath}`;
  }
  let host = raw.replace(/\/+$/, '');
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
      typeof parsed.token !== 'string' ||
      (parsed.password !== undefined && typeof parsed.password !== 'string')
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
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    useNetworkStore.setState({
      lastActionError: 'Нет соединения с сервером.',
    });
    return;
  }
  try {
    socket.send(JSON.stringify(message));
  } catch (error) {
    useNetworkStore.setState({
      lastActionError:
        error instanceof Error
          ? `Не удалось отправить команду: ${error.message}`
          : 'Не удалось отправить команду.',
    });
  }
};

const isDomEventLike = (value: unknown): boolean => {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.preventDefault === 'function' ||
    typeof record.stopPropagation === 'function' ||
    'nativeEvent' in record ||
    ('target' in record && 'currentTarget' in record)
  );
};

const sendCommand = (action: string, rawArgs: unknown[]): boolean => {
  // `onClick={rollSetupInitiative}` передаёт React-событие первым
  // аргументом. У события циклические ссылки — в JSON его отправлять
  // нельзя, а движок всё равно не ждёт аргументов.
  const args = rawArgs.filter(arg => !isDomEventLike(arg));
  const error = validateActionArgs(action, args);
  if (error) {
    useNetworkStore.setState({ lastActionError: error });
    return false;
  }
  commandSeq += 1;
  send({
    type: 'command',
    protocol: NETWORK_PROTOCOL_VERSION,
    seq: commandSeq,
    action,
    args,
  });
  return true;
};

const requestResync = (): void => {
  if (resyncRequested) return;
  resyncRequested = true;
  send({
    type: 'resync',
    protocol: NETWORK_PROTOCOL_VERSION,
  });
};

const applySnapshot = (
  snapshot: NetworkStateSnapshot,
): void => {
  lastSnapshotRaw = snapshot.state;
  lastSnapshotRevision = snapshot.revision;
  resyncRequested = false;
  originalHydrate(reviveSnapshot(snapshot.state));
  useNetworkStore.setState({
    status: 'joined',
    phase: 'game',
    seat: snapshot.viewer,
    revision: snapshot.revision,
    lobby: null,
    promptPlayer: snapshot.prompt?.player ?? null,
    promptKind: snapshot.prompt?.kind ?? null,
    error: null,
  });
  setNetworkUi({
    status: 'joined',
    seat: snapshot.viewer,
    phase: 'game',
  });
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
        // UI местами использует синхронный boolean. На LAN снимок придёт
        // сразу после команды; сервер всё равно останется авторитетом.
        sendCommand(name, args);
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
  password?: string;
  name?: string;
  hostState?: Record<string, unknown> | null;
  lobbyOptions?: NetworkLobbyOptions;
};

const connect = (options: ConnectOptions): void => {
  closeSocket();
  lastSnapshotRaw = null;
  lastSnapshotRevision = 0;
  resyncRequested = false;
  socketIntentional = false;
  reconnectAttempts = 0;
  currentRole = options.role;
  currentPassword = options.password ?? options.lobbyOptions?.password ?? '';
  currentName = options.name ?? options.lobbyOptions?.name ?? '';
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
    if (options.role === 'host' && options.lobbyOptions) {
      send({
        type: 'createLobby',
        protocol: NETWORK_PROTOCOL_VERSION,
        scenario: options.lobbyOptions.scenario,
        hazard: options.lobbyOptions.hazard,
        formatPoints: options.lobbyOptions.formatPoints,
        seat: 'player1',
        password: options.lobbyOptions.password,
        name: options.lobbyOptions.name,
      });
      return;
    }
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
        password: options.password,
        name: options.name,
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
            password: session.password,
            name: session.name,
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
        phase: message.mode === 'game' ? 'game' : 'lobby',
        seat: message.seat,
        roomCode: message.roomCode,
        token: message.token,
        urls: message.urls ?? [],
        lobby: message.lobby ?? null,
        promptPlayer: message.snapshot?.prompt?.player ?? null,
        promptKind: message.snapshot?.prompt?.kind ?? null,
        error: null,
        peers: {
          player1: message.seat === 'player1',
          player2: message.seat === 'player2',
        },
      });
      setNetworkUi({
        status: 'joined',
        seat: message.seat,
        phase: message.mode === 'game' ? 'game' : 'lobby',
      });
      saveSession({
        role: currentRole,
        serverUrl: useNetworkStore.getState().serverUrl,
        roomCode: message.roomCode,
        token: message.token,
        password: currentPassword,
        name: currentName,
      });
      if (message.mode === 'game' && message.snapshot) {
        applySnapshot(message.snapshot);
        installActionProxy();
      }
      return;
    }
    case 'lobby':
      // Даже при started=true ждём snapshot: до него в gameStore ещё нет
      // партии, и переключение на игровое поле показало бы пустую сцену.
      useNetworkStore.setState({
        lobby: message.lobby,
        phase: 'lobby',
      });
      setNetworkUi({ status: 'joined', phase: 'lobby' });
      return;
    case 'snapshot':
      applySnapshot(message.snapshot);
      // Первый игровой снимок приходит после лобби; именно здесь клиент
      // переключается с локального конструктора на сетевые команды.
      installActionProxy();
      return;
    case 'snapshotDelta': {
      const viewer = useNetworkStore.getState().seat;
      if (
        !lastSnapshotRaw ||
        !Array.isArray(message.patch) ||
        (viewer !== null && message.viewer !== viewer) ||
        message.baseRevision !== lastSnapshotRevision ||
        message.revision < lastSnapshotRevision
      ) {
        requestResync();
        return;
      }
      const patched = applySnapshotPatch(lastSnapshotRaw, message.patch);
      if (!patched) {
        // Патч мог испортить объект посередине; до полного снимка доверять
        // ему нельзя.
        lastSnapshotRaw = null;
        requestResync();
        return;
      }
      applySnapshot({
        viewer: message.viewer,
        revision: message.revision,
        state: patched,
        prompt: message.prompt,
      });
      installActionProxy();
      return;
    }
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
  phase: null,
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
  lobby: null,
  peers: { player1: false, player2: false },
  urls: [],
  createLobby: options => {
    set({ lobby: null, phase: null });
    connect({
      role: 'host',
      serverUrl: wsUrlFor(''),
      lobbyOptions: options,
    });
  },
  submitRoster: roster => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      set({
        lastActionError: 'Нет соединения с сервером.',
      });
      return;
    }
    send({
      type: 'readyRoster',
      protocol: NETWORK_PROTOCOL_VERSION,
      roster,
    });
    set({ lastActionError: null });
  },
  updateLobbyOptions: options => {
    send({
      type: 'lobbyOptions',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: options.scenario,
      hazard: options.hazard,
      formatPoints: options.formatPoints,
    });
  },
  unready: () => {
    send({
      type: 'unready',
      protocol: NETWORK_PROTOCOL_VERSION,
    });
  },
  kickPlayer: seat => {
    send({
      type: 'kick',
      protocol: NETWORK_PROTOCOL_VERSION,
      seat,
    });
  },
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
  joinGame: (address, roomCode, password, name) => {
    const code = roomCode.trim().toUpperCase();
    set({ lobby: null, phase: null });
    const session = code ? loadSession() : null;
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
      password,
      name,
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
      password: session.password,
      name: session.name,
    });
    return true;
  },
  leaveGame: () => {
    closeSocket();
    clearSession();
    lastSnapshotRaw = null;
    lastSnapshotRevision = 0;
    resyncRequested = false;
    set({
      status: 'idle',
      phase: null,
      role: null,
      seat: null,
      roomCode: '',
      token: '',
      error: null,
      lastActionError: null,
      promptPlayer: null,
      promptKind: null,
      lobby: null,
      peers: { player1: false, player2: false },
    });
    setNetworkUi({ status: 'idle', seat: null, phase: null });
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
  rooms?: string[];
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
      rooms?: string[];
    };
  } catch {
    return null;
  }
};
