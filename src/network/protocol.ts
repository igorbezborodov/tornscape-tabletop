import type { PlayerId } from '../types/game';
import type { ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';
import type { RosterSelection } from '../lib/rosterRules';
import type { AgentCommand } from '../agent/types';
import type { SnapshotPatchOp } from './snapshotPatch';

/** Версия протокола: хост и гость должны совпадать. */
export const NETWORK_PROTOCOL_VERSION = 6;

export type NetworkPromptInfo = {
  player: PlayerId;
  kind: string;
};

/** Публичная карточка места в лобби: полный ростер соперника не раскрывается. */
export type NetworkLobbySeatView = {
  connected: boolean;
  name: string | null;
  ready: boolean;
  heroName: string | null;
  factionName: string | null;
  points: number;
  units: number;
  spells: number;
};

export type NetworkLobbyView = {
  hostSeat: PlayerId;
  scenario: ScenarioId;
  hazard: HazardTerrainChoice;
  formatPoints: number;
  seats: Record<PlayerId, NetworkLobbySeatView>;
  /** Полный ростер только для зрителя; сопернику он не отправляется. */
  ownRoster?: RosterSelection | null;
  started: boolean;
};

/**
 * Снимок состояния для одного зрителя. `state` — данные стора в формате
 * сохранения: Map/Set помечены тегами, методы не передаются.
 */
export type NetworkStateSnapshot = {
  viewer: PlayerId;
  revision: number;
  state: Record<string, unknown>;
  /** Кому сейчас принадлежит ввод; null — свободного окна нет. */
  prompt: NetworkPromptInfo | null;
};

export type NetworkHostMessage = {
  type: 'host';
  protocol: number;
  /** Снимок локальной партии хоста в формате сохранения. */
  state: Record<string, unknown>;
  /** За какую сторону играет хост; по умолчанию player1. */
  seat?: PlayerId;
  roomCode?: string;
};

export type NetworkJoinMessage = {
  type: 'join';
  protocol: number;
  roomCode: string;
  name?: string;
  token?: string;
  password?: string;
};

export type NetworkCreateLobbyMessage = {
  type: 'createLobby';
  protocol: number;
  scenario: ScenarioId;
  hazard: HazardTerrainChoice;
  formatPoints: number;
  seat?: PlayerId;
  password?: string;
  name?: string;
};

export type NetworkReadyRosterMessage = {
  type: 'readyRoster';
  protocol: number;
  roster: RosterSelection;
};

export type NetworkLobbyOptionsMessage = {
  type: 'lobbyOptions';
  protocol: number;
  scenario?: ScenarioId;
  hazard?: HazardTerrainChoice;
  formatPoints?: number;
};

export type NetworkUnreadyMessage = {
  type: 'unready';
  protocol: number;
};

export type NetworkKickMessage = {
  type: 'kick';
  protocol: number;
  seat: PlayerId;
};

export type NetworkResumeMessage = {
  type: 'resume';
  protocol: number;
  roomCode: string;
  token: string;
  password?: string;
  name?: string;
};

export type NetworkCommandMessage = {
  type: 'command';
  protocol: number;
  seq: number;
  /** Имя зарегистрированной команды, например `selectAction`. */
  action: string;
  args: unknown[];
};

export type NetworkAgentCommandMessage = {
  type: 'agentCommand';
  protocol: number;
  seq: number;
  command: AgentCommand;
};

export type NetworkResyncMessage = {
  type: 'resync';
  protocol: number;
};

export type NetworkPingMessage = {
  type: 'ping';
  at: number;
};

export type NetworkClientMessage =
  | NetworkHostMessage
  | NetworkJoinMessage
  | NetworkCreateLobbyMessage
  | NetworkReadyRosterMessage
  | NetworkLobbyOptionsMessage
  | NetworkUnreadyMessage
  | NetworkKickMessage
  | NetworkResumeMessage
  | NetworkCommandMessage
  | NetworkAgentCommandMessage
  | NetworkResyncMessage
  | NetworkPingMessage;

export type NetworkJoinedMessage = {
  type: 'joined';
  protocol: number;
  roomCode: string;
  seat: PlayerId;
  token: string;
  mode: 'lobby' | 'game';
  snapshot?: NetworkStateSnapshot | null;
  lobby?: NetworkLobbyView | null;
  /** LAN-адреса, по которым гость может открыть этот сервер. */
  urls?: string[];
};

export type NetworkLobbyMessage = {
  type: 'lobby';
  protocol: number;
  roomCode: string;
  lobby: NetworkLobbyView;
};

export type NetworkSnapshotMessage = {
  type: 'snapshot';
  protocol: number;
  roomCode: string;
  snapshot: NetworkStateSnapshot;
};

/**
 * Изменение снимка относительно baseRevision. Клиент обязан применить
 * патч к последнему состоянию; при несовпадении он просит `resync`.
 */
export type NetworkSnapshotDeltaMessage = {
  type: 'snapshotDelta';
  protocol: number;
  roomCode: string;
  viewer: PlayerId;
  baseRevision: number;
  revision: number;
  patch: SnapshotPatchOp[];
  prompt: NetworkPromptInfo | null;
};

export type NetworkCommandResultMessage = {
  type: 'commandResult';
  protocol: number;
  seq: number;
  ok: boolean;
  error?: string;
};

export type NetworkErrorMessage = {
  type: 'error';
  protocol: number;
  code: NetworkErrorCode;
  message: string;
};

export type NetworkPeerMessage = {
  type: 'peer';
  protocol: number;
  seat: PlayerId;
  connected: boolean;
};

export type NetworkPongMessage = {
  type: 'pong';
  protocol: number;
  at: number;
};

export type NetworkServerMessage =
  | NetworkJoinedMessage
  | NetworkLobbyMessage
  | NetworkSnapshotMessage
  | NetworkSnapshotDeltaMessage
  | NetworkCommandResultMessage
  | NetworkErrorMessage
  | NetworkPeerMessage
  | NetworkPongMessage;

export type NetworkErrorCode =
  | 'protocol'
  | 'bad-message'
  | 'already-hosted'
  | 'not-hosted'
  | 'bad-room'
  | 'room-full'
  | 'bad-token'
  | 'unauthorized'
  | 'rate-limit'
  | 'not-seated'
  | 'not-your-turn'
  | 'unknown-action'
  | 'blocked-action'
  | 'bad-action'
  | 'server-error';

export type NetworkRoomInfo = {
  network: boolean;
  hosted: boolean;
  phase: 'empty' | 'lobby' | 'game';
  roomCode: string;
  seats: Record<PlayerId, boolean>;
  urls: string[];
  /** Активные и сохранённые комнаты (для экрана входа). */
  rooms?: string[];
};
