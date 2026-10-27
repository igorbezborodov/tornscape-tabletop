import type { DamageType, HexCoord, PlayerId } from '../types/game';

/**
 * Универсальные события игрового движка.
 *
 * Очередь разрешается по приоритету: сначала смерти и урон, затем броски,
 * затем перемещение; события Хода и Активации идут последними. Это сохраняет
 * порядок, при котором эффект «при убийстве» видит уже применённый урон.
 */
export type GameEventType =
  | 'activationStart'
  | 'activationEnd'
  | 'moveEnd'
  | 'attackRoll'
  | 'defenseRoll'
  | 'damageDealt'
  | 'unitKilled'
  | 'turnStart'
  | 'turnEnd'
  | 'whirlwindEntered';

export type GameEvent = {
  type: GameEventType;
  turn: number;
  unitId?: string;
  player?: PlayerId;
  amount?: number;
  /** Участники боевого события. */
  attackerId?: string;
  defenderId?: string;
  damageType?: DamageType;
  /** Позиция или идентификатор Вихря для событий перемещения. */
  position?: HexCoord;
  whirlwindId?: string;
  /** Человекочитаемый источник события для журнала и тестов. */
  source?: string;
};

export const GAME_EVENT_PRIORITY: Record<GameEventType, number> = {
  unitKilled: 0,
  damageDealt: 1,
  attackRoll: 2,
  defenseRoll: 3,
  moveEnd: 4,
  whirlwindEntered: 5,
  activationStart: 6,
  activationEnd: 7,
  turnStart: 8,
  turnEnd: 9,
};

export const gameEventPriority = (event: GameEvent): number =>
  GAME_EVENT_PRIORITY[event.type] ?? 99;

export const sortGameEvents = (events: GameEvent[]): GameEvent[] =>
  [...events].sort((a, b) => gameEventPriority(a) - gameEventPriority(b));

export const makeGameEvent = (event: GameEvent): GameEvent => event;
