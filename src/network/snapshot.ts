import type { PlayerId } from '../types/game';

const MAP_TAG = '__tornscapeMap';
const SET_TAG = '__tornscapeSet';

const serializeReplacer = (_key: string, value: unknown): unknown => {
  if (value instanceof Map) {
    return { [MAP_TAG]: [...value.entries()] };
  }
  if (value instanceof Set) {
    return { [SET_TAG]: [...value] };
  }
  return value;
};

const serializeReviver = (_key: string, value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record[MAP_TAG])) {
    return new Map(record[MAP_TAG] as Array<[unknown, unknown]>);
  }
  if (Array.isArray(record[SET_TAG])) {
    return new Set(record[SET_TAG] as unknown[]);
  }
  return value;
};

/** Только данные: методы стора не должны уйти на сервер или клиенту. */
export const stateData = (
  state: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(state).filter(([, value]) => typeof value !== 'function'),
  );

/**
 * Сериализует состояние с тегами Map/Set. Результат — обычный JSON-объект,
 * который можно отправить по WebSocket и сохранить в JSON.
 */
export const serializeState = (
  state: Record<string, unknown>,
): Record<string, unknown> =>
  JSON.parse(JSON.stringify(stateData(state), serializeReplacer)) as Record<
    string,
    unknown
  >;

/** Восстанавливает Map/Set из снимка перед `hydrateGame`. */
export const reviveSnapshot = (
  snapshot: Record<string, unknown>,
): Record<string, unknown> =>
  JSON.parse(JSON.stringify(snapshot), serializeReviver) as Record<
    string,
    unknown
  >;

const otherPlayer = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

/**
 * Скрывает приватные данные от зрителя:
 * – руку и порядок колоды противника;
 * – подготовленную, но ещё не заявленную Карту Бога;
 * – верхние карты «Предсказания» и содержимое чужой руки в «Порче».
 *
 * Публичные счётчики (Вера, Эфир, сброс) и открытый стек остаются.
 */
export const sanitizeSnapshot = (
  snapshot: Record<string, unknown>,
  viewer: PlayerId,
): Record<string, unknown> => {
  const copy = JSON.parse(JSON.stringify(snapshot)) as Record<
    string,
    unknown
  >;
  const opponent = otherPlayer(viewer);
  const godHand = copy.godHand as
    | Partial<Record<PlayerId, unknown[]>>
    | undefined;
  if (godHand) {
    godHand[opponent] = [];
  }
  const godDeck = copy.godDeck as
    | Partial<Record<PlayerId, unknown[]>>
    | undefined;
  if (godDeck) {
    godDeck[opponent] = [];
  }

  const pendingOwner =
    (copy.pendingGodCardPlayer as PlayerId | null | undefined) ??
    (copy.resolvingGodCardPlayer as PlayerId | null | undefined) ??
    null;
  if (pendingOwner && pendingOwner !== viewer) {
    copy.pendingGodCard = null;
    copy.pendingGodCardPlayer = null;
    copy.resolvingGodCardPlayer = null;
  }

  const foretell = copy.pendingForetell as
    | { player?: PlayerId }
    | null
    | undefined;
  if (foretell && foretell.player && foretell.player !== viewer) {
    copy.pendingForetell = null;
  }

  const spoilage = copy.pendingSpoilage as
    | { player?: PlayerId }
    | null
    | undefined;
  if (spoilage && spoilage.player && spoilage.player !== viewer) {
    copy.pendingSpoilage = null;
  }

  return copy;
};
