import { createHash, randomBytes } from 'node:crypto';
import type { RawData, WebSocket } from 'ws';
import { useGameStore } from '../../src/store/gameStore.js';
import { useAgentConfigStore } from '../../src/agent/configStore.js';
import { promptFor } from '../../src/agent/prompts.js';
import {
  applyAgentCommand,
  legalCommandsFor,
} from '../../src/agent/legal.js';
import {
  actionAllowedForWindow,
  isAuthoritativeAction,
} from '../../src/network/actions.js';
import { validateActionArgs } from '../../src/network/actionArgs.js';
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
import { diffSnapshots } from '../../src/network/snapshotPatch.js';
import type { PlayerId } from '../../src/types/game.js';
import type {
  GodCardInput,
} from '../../src/types/game.js';
import type { DomainSlug } from '../../src/types/game.js';
import {
  expandUnitsForBattle,
  rosterReadyForStart,
  selectionPoints,
  selectionProblems,
  selectionSpellCount,
  selectionUnitCount,
  type RosterSelection,
} from '../../src/lib/rosterRules.js';
import { SCENARIOS, type ScenarioId } from '../../src/lib/scenarios.js';
import type { HazardTerrainChoice } from '../../src/lib/setup.js';
import type {
  NetworkLobbySeatView,
  NetworkLobbyView,
} from '../../src/network/protocol.js';
import { RoomStore } from './roomStore.js';

type Seat = PlayerId;

type ClientRecord = {
  seat: Seat;
  token: string;
  socket: WebSocket;
  name?: string;
  /** Последний отправленный снимок — база для следующей дельты. */
  lastSnapshot?: NetworkStateSnapshot;
  lastResyncAt?: number;
};

type NetworkRoomOptions = {
  /** LAN-адреса этого сервера для гостя. */
  urls?: () => string[];
  /** SQLite-база для восстановления партии после перезапуска сервера. */
  storePath?: string;
  /** Код комнаты; задаётся менеджером нескольких комнат. */
  roomCode?: string;
};

type LobbySeat = {
  ready: boolean;
  roster?: RosterSelection;
};

type LobbyState = {
  hostSeat: Seat;
  scenario: ScenarioId;
  hazard: HazardTerrainChoice;
  formatPoints: number;
  seats: Record<Seat, LobbySeat>;
};

type PersistedRoom = {
  /** 1 — старый JSON с токенами в открытом виде; 2 — SQLite и хеши. */
  version: 1 | 2;
  roomCode: string;
  hostSeat: Seat;
  revision: number;
  gameStarted: boolean;
  lobby: LobbyState | null;
  state: Record<string, unknown>;
  /** Для версии 2 — SHA-256 токенов. */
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

/** Не даём дельтам накапливать расхождение и ограничиваем размер патча. */
const MAX_DELTA_OPS = 500;
const KEYFRAME_EVERY = 20;
const RESYNC_THROTTLE_MS = 1000;

/** В памяти и в базе живут только хеши; клиент получает сырой токен. */
const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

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
  roomCode: string;
  private readonly options: NetworkRoomOptions;
  private readonly clients = new Map<Seat, ClientRecord>();
  private readonly tokens = new Map<string, Seat>();
  private readonly store: RoomStore | null;
  private hostSeat: Seat = 'player1';
  private hosted = false;
  private gameStarted = false;
  private lobby: LobbyState | null = null;
  private revision = 0;
  private closed = false;

  constructor(options: NetworkRoomOptions = {}) {
    this.options = options;
    this.roomCode = options.roomCode ?? makeRoomCode();
    this.store = options.storePath ? new RoomStore(options.storePath) : null;
    this.loadPersisted();
  }

  private loadPersisted(): void {
    if (!this.store) return;
    try {
      const raw = this.store.read(this.roomCode);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedRoom>;
      if (
        (parsed.version !== 1 && parsed.version !== 2) ||
        typeof parsed.roomCode !== 'string' ||
        !Array.isArray(parsed.tokens)
      ) {
        return;
      }
      if (parsed.roomCode !== this.roomCode) {
        console.warn(
          `[network] Комната ${this.roomCode} содержит чужой код ${parsed.roomCode}.`,
        );
        return;
      }
      const gameStarted =
        parsed.gameStarted === true ||
        (parsed.gameStarted === undefined &&
          Boolean(parsed.state) &&
          !parsed.lobby);
      if (gameStarted) {
        if (!parsed.state || typeof parsed.state !== 'object') return;
        useAgentConfigStore.getState().resetControllers();
        useGameStore
          .getState()
          .hydrateGame(reviveSnapshot(parsed.state));
      } else if (parsed.lobby) {
        const lobby = parsed.lobby;
        if (
          !(lobby.scenario in SCENARIOS) ||
          !Number.isFinite(lobby.formatPoints) ||
          !lobby.seats
        ) {
          return;
        }
        this.lobby = {
          hostSeat: lobby.hostSeat === 'player2' ? 'player2' : 'player1',
          scenario: lobby.scenario,
          hazard: lobby.hazard,
          formatPoints: lobby.formatPoints,
          seats: {
            player1: {
              ready: Boolean(lobby.seats.player1?.ready),
              roster: lobby.seats.player1?.roster,
            },
            player2: {
              ready: Boolean(lobby.seats.player2?.ready),
              roster: lobby.seats.player2?.roster,
            },
          },
        };
      } else {
        return;
      }
      this.roomCode = parsed.roomCode;
      this.hostSeat = this.lobby
        ? this.lobby.hostSeat
        : parsed.hostSeat === 'player2'
          ? 'player2'
          : 'player1';
      this.revision =
        typeof parsed.revision === 'number' ? parsed.revision : 0;
      this.hosted = true;
      this.gameStarted = gameStarted;
      this.tokens.clear();
      for (const entry of parsed.tokens) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [token, seat] = entry;
        if (
          typeof token === 'string' &&
          (seat === 'player1' || seat === 'player2')
        ) {
          // Старые комнаты хранили сырой токен; новые — только хеш.
          this.tokens.set(
            parsed.version === 1 ? hashToken(token) : token,
            seat,
          );
        }
      }
      if (
        !this.gameStarted &&
        this.lobby?.seats.player1.ready &&
        this.lobby.seats.player2.ready
      ) {
        // Оба ростера были готовы до падения сервера: завершаем старт,
        // чтобы клиенты после resume получили уже игровое состояние.
        this.startLobbyGame();
      }
      // Сразу перезаписываем старую комнату: иначе сырые токены останутся
      // в SQLite до первого действия игрока.
      if (parsed.version === 1) {
        this.persist();
      }
      console.log(
        this.gameStarted
          ? `[network] Восстановлена комната ${this.roomCode} (ход ${useGameStore.getState().turn}).`
          : `[network] Восстановлено лобби ${this.roomCode}.`,
      );
    } catch (error) {
      console.error(
        '[network] Не удалось восстановить комнату:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  private persist(): void {
    if (!this.store || !this.hosted) return;
    try {
      const payload: PersistedRoom = {
        version: 2,
        roomCode: this.roomCode,
        hostSeat: this.hostSeat,
        revision: this.revision,
        gameStarted: this.gameStarted,
        lobby: this.lobby,
        state: this.gameStarted
          ? serializeState(
              useGameStore.getState() as unknown as Record<string, unknown>,
            )
          : {},
        tokens: [...this.tokens.entries()],
        savedAt: Date.now(),
      };
      this.store.write(this.roomCode, JSON.stringify(payload));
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
      phase: !this.hosted
        ? 'empty'
        : this.gameStarted
          ? 'game'
          : 'lobby',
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
    if (this.closed) return;
    this.persist();
    this.closed = true;
    for (const client of this.clients.values()) {
      client.socket.close(1001, 'Server stopped');
    }
    this.clients.clear();
    this.store?.close();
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
      case 'createLobby':
        this.onCreateLobby(socket, message);
        return;
      case 'readyRoster':
        this.onReadyRoster(socket, message);
        return;
      case 'lobbyOptions':
        this.onLobbyOptions(socket, message);
        return;
      case 'unready':
        this.onUnready(socket);
        return;
      case 'kick':
        this.onKick(socket, message);
        return;
      case 'resume':
        this.onResume(socket, message);
        return;
      case 'command':
        this.onCommand(socket, message);
        return;
      case 'agentCommand':
        this.onAgentCommand(socket, message);
        return;
      case 'resync':
        this.onResync(socket);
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
    this.gameStarted = true;
    this.lobby = null;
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
    const requestedCode = normalizeRoomCode(message.roomCode);
    if (requestedCode && requestedCode !== this.roomCode) {
      this.error(socket, 'bad-room', 'Неверный код комнаты.');
      return;
    }
    if (typeof message.token === 'string' && message.token) {
      const seat = this.tokens.get(hashToken(message.token));
      if (seat) {
        this.attachSeat(socket, seat, message.name, message.token);
        this.sendJoined(socket, seat, message.token);
        this.broadcastPeers();
        if (!this.gameStarted) this.broadcastLobby();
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
    if (!this.gameStarted) this.broadcastLobby();
    console.log(`[network] Гость подключился: ${guestSeat}.`);
  }

  private onResume(
    socket: WebSocket,
    message: { roomCode?: unknown; token?: unknown; name?: unknown },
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
    const seat = this.tokens.get(hashToken(token));
    if (!seat) {
      this.error(socket, 'bad-token', 'Сессия не найдена. Присоединитесь заново.');
      return;
    }
    this.attachSeat(socket, seat, message.name, token);
    this.sendJoined(socket, seat, token);
    this.broadcastPeers();
    if (!this.gameStarted) this.broadcastLobby();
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
      existingToken && this.tokens.get(hashToken(existingToken)) === seat
        ? existingToken
        : makeToken();
    this.tokens.set(hashToken(token), seat);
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
    const snapshot = this.gameStarted ? this.snapshotFor(seat) : null;
    if (snapshot) {
      const client = this.clients.get(seat);
      if (client) client.lastSnapshot = snapshot;
    }
    this.send(socket, {
      type: 'joined',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: this.roomCode,
      seat,
      token,
      mode: this.gameStarted ? 'game' : 'lobby',
      snapshot,
      lobby: this.gameStarted ? null : this.lobbyView(seat),
      urls: this.options.urls?.() ?? [],
    });
  }

  private onCreateLobby(
    socket: WebSocket,
    message: {
      scenario?: unknown;
      hazard?: unknown;
      formatPoints?: unknown;
      seat?: unknown;
      name?: unknown;
    },
  ): void {
    if (this.hosted) {
      this.error(
        socket,
        'already-hosted',
        'В этой комнате уже есть партия или лобби.',
      );
      return;
    }
    const scenario: ScenarioId =
      typeof message.scenario === 'string' &&
      message.scenario in SCENARIOS
        ? (message.scenario as ScenarioId)
        : 'meetingEngagement';
    const hazard: HazardTerrainChoice =
      message.hazard === 'flame' ||
      message.hazard === 'swamp' ||
      message.hazard === 'quicksand'
        ? message.hazard
        : 'none';
    const requestedFormat =
      typeof message.formatPoints === 'number'
        ? Math.floor(message.formatPoints)
        : 200;
    const formatPoints = Math.min(
      600,
      Math.max(50, Number.isFinite(requestedFormat) ? requestedFormat : 200),
    );
    const hostSeat: Seat =
      message.seat === 'player2' ? 'player2' : 'player1';
    this.hosted = true;
    this.gameStarted = false;
    this.hostSeat = hostSeat;
    this.lobby = {
      hostSeat,
      scenario,
      hazard,
      formatPoints,
      seats: {
        player1: { ready: false },
        player2: { ready: false },
      },
    };
    const token = this.attachSeat(socket, hostSeat, message.name);
    this.revision += 1;
    this.persist();
    this.sendJoined(socket, hostSeat, token);
    this.broadcastPeers();
    this.broadcastLobby();
    console.log(
      `[network] Создано лобби ${this.roomCode} (${scenario}, ${hazard}, ${formatPoints} очков).`,
    );
  }

  private onLobbyOptions(
    socket: WebSocket,
    message: {
      scenario?: unknown;
      hazard?: unknown;
      formatPoints?: unknown;
    },
  ): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client || !this.lobby || this.gameStarted) {
      this.error(socket, 'bad-action', 'Лобби сейчас недоступно.');
      return;
    }
    if (client.seat !== this.lobby.hostSeat) {
      this.error(socket, 'bad-action', 'Настройки лобби меняет только хост.');
      return;
    }
    if (
      this.lobby.seats.player1.ready ||
      this.lobby.seats.player2.ready
    ) {
      this.error(
        socket,
        'bad-action',
        'Сначала отмените готовность обоих игроков.',
      );
      return;
    }
    if (
      typeof message.scenario === 'string' &&
      message.scenario in SCENARIOS
    ) {
      this.lobby.scenario = message.scenario as ScenarioId;
    }
    if (
      message.hazard === 'none' ||
      message.hazard === 'flame' ||
      message.hazard === 'swamp' ||
      message.hazard === 'quicksand'
    ) {
      this.lobby.hazard = message.hazard;
    }
    if (typeof message.formatPoints === 'number') {
      const format = Math.floor(message.formatPoints);
      if (Number.isFinite(format)) {
        this.lobby.formatPoints = Math.min(600, Math.max(50, format));
        // Ростеры при смене формата больше не соответствуют бюджету.
        this.lobby.seats.player1 = { ready: false };
        this.lobby.seats.player2 = { ready: false };
      }
    }
    this.revision += 1;
    this.persist();
    this.broadcastLobby();
  }

  private onKick(
    socket: WebSocket,
    message: { seat?: unknown },
  ): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client || !this.lobby || this.gameStarted) {
      this.error(socket, 'bad-action', 'Исключить игрока можно только в лобби.');
      return;
    }
    if (client.seat !== this.lobby.hostSeat) {
      this.error(socket, 'bad-action', 'Исключает игрока только хост.');
      return;
    }
    const targetSeat =
      message.seat === 'player1' || message.seat === 'player2'
        ? message.seat
        : null;
    if (!targetSeat || targetSeat === client.seat) {
      this.error(socket, 'bad-action', 'Неверная цель исключения.');
      return;
    }
    const target = this.clients.get(targetSeat);
    if (!target) {
      this.error(socket, 'bad-action', 'Этот игрок не подключён.');
      return;
    }
    for (const [token, seat] of this.tokens) {
      if (seat === targetSeat) this.tokens.delete(token);
    }
    this.clients.delete(targetSeat);
    this.lobby.seats[targetSeat] = { ready: false };
    try {
      target.socket.close(4002, 'Kicked by host');
    } catch {
      // Сокет мог уже закрыться.
    }
    for (const other of this.clients.values()) {
      this.send(other.socket, {
        type: 'peer',
        protocol: NETWORK_PROTOCOL_VERSION,
        seat: targetSeat,
        connected: false,
      });
    }
    this.revision += 1;
    this.persist();
    this.broadcastLobby();
  }

  private onUnready(socket: WebSocket): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client || !this.lobby || this.gameStarted) return;
    const seat = this.lobby.seats[client.seat];
    if (!seat.ready) return;
    this.lobby.seats[client.seat] = {
      ready: false,
      roster: seat.roster,
    };
    this.revision += 1;
    this.persist();
    this.broadcastLobby();
  }

  private onReadyRoster(
    socket: WebSocket,
    message: { roster?: unknown },
  ): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client) {
      this.error(socket, 'not-seated', 'Сначала присоединитесь к комнате.');
      return;
    }
    if (!this.lobby || this.gameStarted) {
      this.error(socket, 'bad-action', 'Сейчас нет открытого лобби.');
      return;
    }
    const seatState = this.lobby.seats[client.seat];
    if (seatState.ready) {
      this.error(socket, 'bad-action', 'Ростер уже принят.');
      return;
    }
    const roster = message.roster as RosterSelection | undefined;
    if (
      !roster ||
      typeof roster !== 'object' ||
      !Array.isArray(roster.units) ||
      !Array.isArray(roster.companions) ||
      !Array.isArray(roster.spells) ||
      !Array.isArray(roster.equipment)
    ) {
      this.error(socket, 'bad-action', 'Ростер имеет неверный формат.');
      return;
    }
    if (roster.formatPoints !== this.lobby.formatPoints) {
      this.error(
        socket,
        'bad-action',
        `Ростер должен быть на ${this.lobby.formatPoints} очков.`,
      );
      return;
    }
    try {
      const problems = selectionProblems(roster);
      if (
        problems.length > 0 ||
        !rosterReadyForStart(roster, 'manual')
      ) {
        this.error(
          socket,
          'bad-action',
          `Ростер не готов: ${
            problems.slice(0, 4).join(' ') || 'выберите лидера и юнитов.'
          }`,
        );
        return;
      }
    } catch (error) {
      this.error(
        socket,
        'bad-action',
        `Не удалось проверить ростер: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    this.lobby.seats[client.seat] = { ready: true, roster };
    this.revision += 1;
    this.persist();
    this.broadcastLobby();
    if (
      this.lobby.seats.player1.ready &&
      this.lobby.seats.player2.ready
    ) {
      this.startLobbyGame();
    }
  }

  private lobbySeatView(seat: Seat): NetworkLobbySeatView {
    const state = this.lobby?.seats[seat];
    const roster = state?.roster;
    return {
      connected: this.clients.has(seat),
      name: this.clients.get(seat)?.name ?? null,
      ready: Boolean(state?.ready),
      heroName: roster?.heroName ?? null,
      factionName: roster?.factionName ?? null,
      points: roster ? selectionPoints(roster) : 0,
      units: roster ? selectionUnitCount(roster) : 0,
      spells: roster ? selectionSpellCount(roster) : 0,
    };
  }

  private lobbyView(viewer?: Seat): NetworkLobbyView | null {
    if (!this.lobby) return null;
    return {
      hostSeat: this.lobby.hostSeat,
      scenario: this.lobby.scenario,
      hazard: this.lobby.hazard,
      formatPoints: this.lobby.formatPoints,
      seats: {
        player1: this.lobbySeatView('player1'),
        player2: this.lobbySeatView('player2'),
      },
      ownRoster: viewer
        ? this.lobby.seats[viewer].roster ?? null
        : null,
      started: this.gameStarted,
    };
  }

  private broadcastLobby(): void {
    if (!this.lobby) return;
    for (const client of this.clients.values()) {
      this.send(client.socket, {
        type: 'lobby',
        protocol: NETWORK_PROTOCOL_VERSION,
        roomCode: this.roomCode,
        lobby: this.lobbyView(client.seat)!,
      });
    }
  }

  private godCardsFor(roster: RosterSelection): GodCardInput[] {
    return roster.spells.flatMap(spell =>
      Array.from({ length: spell.quantity }, () => ({
        slug: spell.slug,
        name: spell.name,
        faithCost: spell.faithCost ?? null,
        domains: spell.domainSlug
          ? [spell.domainSlug as DomainSlug]
          : [],
        tags: spell.tags ?? [],
        conditionText: spell.conditionText ?? null,
        effectText: spell.effectText ?? null,
        imageUrl: spell.imageUrl ?? null,
      })),
    );
  }

  private startLobbyGame(): void {
    const lobby = this.lobby;
    if (!lobby || this.gameStarted) return;
    const p1 = lobby.seats.player1.roster;
    const p2 = lobby.seats.player2.roster;
    if (!p1 || !p2) return;
    try {
      useAgentConfigStore.getState().resetControllers();
      useGameStore.getState().startGameWithRosters(
        expandUnitsForBattle(p1),
        expandUnitsForBattle(p2),
        {
          scenario: lobby.scenario,
          hazard: lobby.hazard,
          godCards: {
            player1: this.godCardsFor(p1),
            player2: this.godCardsFor(p2),
          },
        },
      );
      this.gameStarted = true;
      lobby.seats.player1.ready = true;
      lobby.seats.player2.ready = true;
      this.revision += 1;
      this.persist();
      this.broadcastLobby();
      this.broadcastSnapshot();
      console.log(
        `[network] Партия ${this.roomCode} началась: ${lobby.scenario}.`,
      );
    } catch (error) {
      lobby.seats.player1.ready = false;
      lobby.seats.player2.ready = false;
      this.persist();
      for (const client of this.clients.values()) {
        this.error(
          client.socket,
          'server-error',
          `Не удалось начать партию: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      this.broadcastLobby();
    }
  }

  private onAgentCommand(
    socket: WebSocket,
    message: {
      seq?: unknown;
      command?: unknown;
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
    if (
      !this.gameStarted ||
      !message.command ||
      typeof message.command !== 'object'
    ) {
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: false,
        error: 'Партия ещё не началась или команда пуста.',
      });
      return;
    }
    const command = message.command as Parameters<typeof applyAgentCommand>[0];
    const legal = legalCommandsFor(useGameStore.getState(), client.seat);
    const key = JSON.stringify(command);
    if (!legal.some(candidate => JSON.stringify(candidate) === key)) {
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: false,
        error: 'Команда не входит в законные действия текущего окна.',
      });
      return;
    }
    try {
      const applied = applyAgentCommand(command);
      this.revision += 1;
      this.persist();
      this.broadcastSnapshot();
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: applied,
        ...(applied ? {} : { error: 'Движок отклонил команду.' }),
      });
    } catch (error) {
      this.revision += 1;
      this.persist();
      this.broadcastSnapshot();
      this.error(
        socket,
        'server-error',
        'Ошибка команды агента: ' +
          (error instanceof Error ? error.message : String(error)),
      );
    }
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
      !this.gameStarted ||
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
    const argumentError = validateActionArgs(actionName, args);
    if (argumentError) {
      this.send(socket, {
        type: 'commandResult',
        protocol: NETWORK_PROTOCOL_VERSION,
        seq,
        ok: false,
        error: argumentError,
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
    if (!this.gameStarted) this.broadcastLobby();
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

  private onResync(socket: WebSocket): void {
    const client = [...this.clients.values()].find(
      item => item.socket === socket,
    );
    if (!client || !this.gameStarted) return;
    const now = Date.now();
    if (now - (client.lastResyncAt ?? 0) < RESYNC_THROTTLE_MS) return;
    client.lastResyncAt = now;
    this.sendSnapshotTo(client, true);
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

  private sendSnapshotTo(client: ClientRecord, forceFull = false): void {
    if (!this.gameStarted) return;
    const snapshot = this.snapshotFor(client.seat);
    const last = client.lastSnapshot;
    if (
      !forceFull &&
      last &&
      this.revision >= last.revision &&
      this.revision - last.revision <= KEYFRAME_EVERY
    ) {
      const patch = diffSnapshots(last.state, snapshot.state, MAX_DELTA_OPS);
      if (patch) {
        this.send(client.socket, {
          type: 'snapshotDelta',
          protocol: NETWORK_PROTOCOL_VERSION,
          roomCode: this.roomCode,
          viewer: client.seat,
          baseRevision: last.revision,
          revision: this.revision,
          patch,
          prompt: snapshot.prompt,
        });
        client.lastSnapshot = snapshot;
        return;
      }
    }
    this.send(client.socket, {
      type: 'snapshot',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: this.roomCode,
      snapshot,
    });
    client.lastSnapshot = snapshot;
  }

  private broadcastSnapshot(): void {
    for (const client of this.clients.values()) {
      this.sendSnapshotTo(client);
    }
  }
}
