import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { RawData, WebSocket } from 'ws';
import { useGameStore } from '../../src/store/gameStore.js';
import { useAgentConfigStore } from '../../src/agent/configStore.js';
import { promptFor } from '../../src/agent/prompts.js';
import {
  actionAllowedForWindow,
  isAuthoritativeAction,
} from '../../src/network/actions.js';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkClientMessage,
  type NetworkErrorCode,
  type NetworkRoomInfo,
  type NetworkServerMessage,
  type NetworkStateSnapshot,
} from '../../src/network/protocol.js';
import {
  reviveSnapshot,
  sanitizeSnapshot,
  serializeState,
} from '../../src/network/snapshot.js';
import type { PlayerId } from '../../src/types/game.js';

type Seat = PlayerId;

type ClientRecord = {
  seat: Seat;
  token: string;
  socket: WebSocket;
  name?: string;
};

type NetworkRoomOptions = {
  /** LAN-адреса этого сервера для гостя. */
  urls?: () => string[];
  /** JSON-файл для восстановления партии после перезапуска сервера. */
  persistPath?: string;
};

type PersistedRoom = {
  version: 1;
  roomCode: string;
  hostSeat: Seat;
  revision: number;
  state: Record<string, unknown>;
  tokens: Array<[string, Seat]>;
  savedAt: number;
};

const otherPlayer = (player: Seat): Seat =>
  player === 'player1' ? 'player2' : 'player1';

const makeRoomCode = (): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(4);
  return [...bytes]
    .map(byte => alphabet[byte % alphabet.length])
    .join('');
};

const makeToken = (): string => randomBytes(24).toString('hex');

const normalizeRoomCode = (value: unknown): string =>
  typeof value === 'string'
    ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
    : '';

/**
 * Одна комната на запущенный сервер. Хост загружает готовую партию,
 * сервер становится единственным источником истины, а оба игрока
 * получают отфильтрованные снимки и отправляют команды.
 */
export class NetworkRoom {
  roomCode = makeRoomCode();
  private readonly options: NetworkRoomOptions;
  private readonly clients = new Map<Seat, ClientRecord>();
  private readonly tokens = new Map<string, Seat>();
  private hostSeat: Seat = 'player1';
  private hosted = false;
  private revision = 0;
  private closed = false;

  constructor(options: NetworkRoomOptions = {}) {
    this.options = options;
    this.loadPersisted();
  }

  private loadPersisted(): void {
    const file = this.options.persistPath;
    if (!file || !existsSync(file)) return;
    try {
      const parsed = JSON.parse(
        readFileSync(file, 'utf8'),
      ) as Partial<PersistedRoom>;
      if (
        parsed.version !== 1 ||
        typeof parsed.roomCode !== 'string' ||
        !parsed.state ||
        typeof parsed.state !== 'object' ||
        !Array.isArray(parsed.tokens)
      ) {
        return;
      }
      useAgentConfigStore.getState().resetControllers();
      useGameStore
        .getState()
        .hydrateGame(reviveSnapshot(parsed.state as Record<string, unknown>));
      this.roomCode = parsed.roomCode;
      this.hostSeat =
        parsed.hostSeat === 'player2' ? 'player2' : 'player1';
      this.revision =
        typeof parsed.revision === 'number' ? parsed.revision : 0;
      this.hosted = true;
      this.tokens.clear();
      for (const entry of parsed.tokens) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [token, seat] = entry;
        if (
          typeof token === 'string' &&
          (seat === 'player1' || seat === 'player2')
        ) {
          this.tokens.set(token, seat);
        }
      }
      console.log(
        `[network] Восстановлена комната ${this.roomCode} (ход ${useGameStore.getState().turn}).`,
      );
    } catch (error) {
      console.error(
        '[network] Не удалось восстановить комнату:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  private persist(): void {
    const file = this.options.persistPath;
    if (!file || !this.hosted) return;
    try {
      const payload: PersistedRoom = {
        version: 1,
        roomCode: this.roomCode,
        hostSeat: this.hostSeat,
        revision: this.revision,
        state: serializeState(
          useGameStore.getState() as unknown as Record<string, unknown>,
        ),
        tokens: [...this.tokens.entries()],
        savedAt: Date.now(),
      };
      mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, JSON.stringify(payload), 'utf8');
      renameSync(temporary, file);
    } catch (error) {
      console.error(
        '[network] Не удалось сохранить комнату:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  info(): NetworkRoomInfo {
    return {
      network: true,
      hosted: this.hosted,
      roomCode: this.roomCode,
      seats: {
        player1: this.clients.has('player1'),
        player2: this.clients.has('player2'),
      },
      urls: this.options.urls?.() ?? [],
    };
  }

  attach(socket: WebSocket): void {
    if (this.closed) {
      socket.close();
      return;
    }
    socket.on('message', (data: RawData) => {
      this.onMessage(socket, data);
    });
    socket.on('close', () => {
      this.onClose(socket);
    });
    socket.on('error', () => {
      // Обрыв соединения обрабатывается в close; не засоряем лог.
    });
  }

  close(): void {
    this.persist();
    this.closed = true;
    for (const client of this.clients.values()) {
      client.socket.close(1001, 'Server stopped');
    }
    this.clients.clear();
  }

  private send(socket: WebSocket, message: NetworkServerMessage): void {
    if (socket.readyState !== socket.OPEN) return;
    socket.send(JSON.stringify(message));
  }

  private error(
    socket: WebSocket,
    code: NetworkErrorCode,
    message: string,
  ): void {
    this.send(socket, {
      type: 'error',
      protocol: NETWORK_PROTOCOL_VERSION,
      code,
      message,
    });
  }

  private onMessage(socket: WebSocket, raw: RawData): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      this.error(socket, 'bad-message', 'Сообщение не является корректным JSON.');
      return;
    }
    if (!parsed || typeof parsed !== 'object') {
      this.error(socket, 'bad-message', 'Ожидался объект сообщения.');
      return;
    }
    const message = parsed as Partial<NetworkClientMessage> & {
      type?: string;
      protocol?: number;
    };
    if (message.protocol !== NETWORK_PROTOCOL_VERSION) {
      this.error(
        socket,
        'protocol',
        `Версия протокола не совпадает: сервер ${NETWORK_PROTOCOL_VERSION}.`,
      );
      return;
    }
    switch (message.type) {
      case 'host':
        this.onHost(socket, message);
        return;
      case 'join':
        this.onJoin(socket, message);
        return;
      case 'resume':
        this.onResume(socket, message);
        return;
      case 'command':
        this.onCommand(socket, message);
        return;
      case 'ping':
        this.send(socket, {
          type: 'pong',
          protocol: NETWORK_PROTOCOL_VERSION,
          at: typeof message.at === 'number' ? message.at : 0,
        });
        return;
      default:
        this.error(socket, 'bad-message', 'Неизвестный тип сообщения.');
    }
  }

  private onHost(
    socket: WebSocket,
    message: {
      state?: unknown;
      seat?: unknown;
      roomCode?: unknown;
    },
  ): void {
    if (this.hosted) {
      this.error(
        socket,
        'already-hosted',
        'В этой комнате уже есть партия. Присоединяйтесь по коду.',
      );
      return;
    }
    const state =
      message.state && typeof message.state === 'object'
        ? (message.state as Record<string, unknown>)
        : null;
    if (
      !state ||
      !Array.isArray(state.units) ||
      state.units.length === 0 ||
      state.setupStage !== 'complete' ||
      state.matchFinished === true
    ) {
      this.error(
        socket,
        'bad-action',
        'Хост должен отправить завершённую подготовку партии (setupStage = complete).',
      );
      return;
    }
    const seat: Seat = message.seat === 'player2' ? 'player2' : 'player1';
    try {
      useAgentConfigStore.getState().resetControllers();
      useGameStore.getState().hydrateGame(reviveSnapshot(state));
    } catch (error) {
      this.error(
        socket,
        'server-error',
        `Не удалось загрузить партию: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    this.hosted = true;
    this.hostSeat = seat;
    const token = this.attachSeat(socket, seat);
    this.revision += 1;
    this.persist();
    this.sendJoined(socket, seat, token);
    this.broadcastPeers();
    console.log(
      `[network] Партия загружена. Комната ${this.roomCode}, хост: ${seat}.`,
    );
  }

  private onJoin(
    socket: WebSocket,
    message: {
      roomCode?: unknown;
      token?: unknown;
      name?: unknown;
    },
  ): void {
    if (!this.hosted) {
      this.error(
        socket,
        'not-hosted',
        'В этой комнате ещё нет партии. Сначала хост должен создать игру.',
      );
      return;
    }
    if (normalizeRoomCode(message.roomCode) !== this.roomCode) {
      this.error(socket, 'bad-room', 'Неверный код комнаты.');
      return;
    }
    if (typeof message.token === 'string' && message.token) {
      const seat = this.tokens.get(message.token);
      if (seat) {
        this.attachSeat(socket, seat, message.name, message.token);
        this.sendJoined(socket, seat, message.token);
        this.broadcastPeers();
        return;
      }
    }
    const guestSeat = otherPlayer(this.hostSeat);
    if (this.clients.has(guestSeat)) {
      this.error(socket, 'room-full', 'В комнате уже два игрока.');
      return;
    }
    const token = this.attachSeat(socket, guestSeat, message.name);
    this.sendJoined(socket, guestSeat, token);
    this.broadcastPeers();
    console.log(`[network] Гость подключился: ${guestSeat}.`);
  }

  private onResume(
    socket: WebSocket,
    message: { roomCode?: unknown; token?: unknown },
  ): void {
    if (!this.hosted) {
      this.error(socket, 'not-hosted', 'Партия ещё не создана.');
      return;
    }
    if (normalizeRoomCode(message.roomCode) !== this.roomCode) {
      this.error(socket, 'bad-room', 'Неверный код комнаты.');
      return;
    }
    const token = typeof message.token === 'string' ? message.token : '';
    const seat = this.tokens.get(token);
    if (!seat) {
      this.error(socket, 'bad-token', 'Сессия не найдена. Присоединитесь заново.');
      return;
    }
    this.attachSeat(socket, seat, undefined, token);
    this.sendJoined(socket, seat, token);
    this.broadcastPeers();
  }

  private attachSeat(
    socket: WebSocket,
    seat: Seat,
    name?: unknown,
    existingToken?: string,
  ): string {
    const old = this.clients.get(seat);
    if (old && old.socket !== socket) {
      try {
        old.socket.close(4000, 'Replaced by a new connection');
      } catch {
        // Сокет мог уже закрыться.
      }
    }
    const token =
      existingToken && this.tokens.get(existingToken) === seat
        ? existingToken
        : makeToken();
    this.tokens.set(token, seat);
    this.clients.set(seat, {
      seat,
      token,
      socket,
      name: typeof name === 'string' ? name.slice(0, 60) : undefined,
    });
    this.persist();
    return token;
  }

  private sendJoined(
    socket: WebSocket,
    seat: Seat,
    token: string,
  ): void {
    this.send(socket, {
      type: 'joined',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: this.roomCode,
      seat,
      token,
      snapshot: this.snapshotFor(seat),
      urls: this.options.urls?.() ?? [],
    });
  }

  private onCommand(
    socket: WebSocket,
    message: {
      seq?: unknown;
      action?: unknown;
      args?: unknown;
    },
  ): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client) {
      this.error(socket, 'not-seated', 'Сначала присоединитесь к комнате.');
      return;
    }
    const seq = typeof message.seq === 'number' ? message.seq : 0;
    const actionName =
      typeof message.action === 'string' ? message.action : '';
    const args = Array.isArray(message.args)
      ? message.args
      : [];
    if (
      !this.hosted ||
      !isAuthoritativeAction(actionName) ||
      args.length > 64
    ) {
      this.error(
        socket,
        'unknown-action',
        `Недопустимое действие: ${actionName || '—'}.`,
      );
      return;
    }
    const prompt = promptFor(useGameStore.getState());
    if (
      !actionAllowedForWindow(
        actionName,
        prompt ? { player: prompt.player, kind: prompt.kind } : null,
        client.seat,
        args,
      )
    ) {
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: false,
        error: 'Сейчас очередь другого игрока.',
      });
      return;
    }
    try {
      const storeAction = (
        useGameStore.getState() as unknown as Record<string, unknown>
      )[actionName];
      if (typeof storeAction !== 'function') {
        throw new Error(`Команда ${actionName} не найдена.`);
      }
      const result = (storeAction as (...params: unknown[]) => unknown)(
        ...args,
      );
      this.revision += 1;
      this.persist();
      this.broadcastSnapshot();
      const rejected = result === false;
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: !rejected,
        ...(rejected
          ? { error: 'Движок отклонил действие.' }
          : {}),
      });
    } catch (error) {
      // Команда могла изменить часть состояния до исключения: вернём
      // игрокам авторитетный снимок, а не оставим клиент в фантазии.
      this.revision += 1;
      this.persist();
      this.broadcastSnapshot();
      this.error(
        socket,
        'server-error',
        `Ошибка выполнения ${actionName}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private onClose(socket: WebSocket): void {
    const entry = [...this.clients.entries()].find(
      ([, client]) => client.socket === socket,
    );
    if (!entry) return;
    const [seat] = entry;
    this.clients.delete(seat);
    for (const client of this.clients.values()) {
      this.send(client.socket, {
        type: 'peer',
        protocol: NETWORK_PROTOCOL_VERSION,
        seat,
        connected: false,
      });
    }
    console.log(`[network] Отключился ${seat}.`);
  }

  private broadcastPeers(): void {
    for (const client of this.clients.values()) {
      for (const other of this.clients.values()) {
        if (other.seat === client.seat) continue;
        this.send(client.socket, {
          type: 'peer',
          protocol: NETWORK_PROTOCOL_VERSION,
          seat: other.seat,
          connected: true,
        });
      }
    }
  }

  private snapshotFor(viewer: Seat): NetworkStateSnapshot {
    const state = useGameStore.getState();
    const prompt = promptFor(state);
    return {
      viewer,
      revision: this.revision,
      state: sanitizeSnapshot(
        serializeState(state as unknown as Record<string, unknown>),
        viewer,
      ),
      prompt: prompt ? { player: prompt.player, kind: prompt.kind } : null,
    };
  }

  private broadcastSnapshot(): void {
    for (const client of this.clients.values()) {
      this.send(client.socket, {
        type: 'snapshot',
        protocol: NETWORK_PROTOCOL_VERSION,
        roomCode: this.roomCode,
        snapshot: this.snapshotFor(client.seat),
      });
    }
  }
}
