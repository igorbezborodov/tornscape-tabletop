/**
 * Эфирные Вихри (глава «Эфирные Вихри»).
 *
 * Правила:
 *  - Вихрь занимает один Гексон (центр «цветка» из 7 гексов);
 *  - Вихрь имеет запас Кристаллов Эфира: миниатюра, заканчивающая движение в
 *    смежном с Вихрем гексе, может забрать Кристаллы (действие «Исследовать»);
 *  - У Вихря есть Приверженность: если Приверженность враждебна домену
 *    миниатюры, миниатюра не может забирать Кристаллы и получает штрафы;
 *  - Приверженность меняется, когда миниатюра вносит Кристаллы Эфира;
 *  - Фаза V «Движение Вихрей»: игроки по очереди, начиная с того, кто первым
 *    активировал все свои миниатюры, бросают 2 Кубика Атаки и по выпавшему
 *    значению определяют направление, после чего могут повернуть Вихрь в любую
 *    сторону;
 *  - Вихрь создаёт Зону Плохой Видимости и запрещает Реакции стоящим в нём;
 *  - «Вихрь-Смерч» (сценарий 16) определяет Приверженность при каждом
 *    взаимодействии.
 */

import type { DieResult, DomainSlug, HexCoord, PlayerId, Whirlwind } from '../types/game';
import { HOSTILE_DOMAINS } from '../types/game';
import { HEXSON_DIRS, hexKey, hexsonDistance, hexsonLine, hexsonNeighbors } from './hex';
import { describeDice, rollPool } from './dice';

/** Сколько Кристаллов Эфира содержит новый Вихрь. */
export const DEFAULT_ETHER_CRYSTALS = 3;

let whirlwindCounter = 0;
const nextWhirlwindId = (): string => {
  whirlwindCounter += 1;
  return `ww-${whirlwindCounter.toString(36)}`;
};

/** Создаёт нейтральный Вихрь в указанном Гексоне. */
export const createWhirlwind = (
  position: HexCoord,
  options: {
    etherCrystals?: number;
    domain?: DomainSlug | null;
    isMaelstrom?: boolean;
    orientation?: number;
  } = {},
): Whirlwind => ({
  id: nextWhirlwindId(),
  position,
  etherCrystals: options.etherCrystals ?? DEFAULT_ETHER_CRYSTALS,
  allegiance: null,
  domain: options.domain ?? null,
  orientation: options.orientation ?? 2,
  isMaelstrom: options.isMaelstrom ?? false,
});

/**
 * Приверженность Вихря по отношению к домену миниатюры:
 *  - 'allied'   — домен совпадает или Вихрь нейтрален;
 *  - 'hostile'  — домен враждебен домену миниатюры;
 *  - 'neutral'  — у Вихря нет домена.
 */
export const allegianceFor = (
  whirlwind: Whirlwind,
  domain?: DomainSlug,
): 'allied' | 'hostile' | 'neutral' => {
  if (!whirlwind.domain || !domain) return 'neutral';
  if (whirlwind.domain === domain) return 'allied';
  return HOSTILE_DOMAINS[domain] === whirlwind.domain ? 'hostile' : 'neutral';
};

/** Миниатюра может забирать Кристаллы, если Вихрь не враждебен её домену. */
export const canTakeEther = (whirlwind: Whirlwind, domain?: DomainSlug): boolean =>
  allegianceFor(whirlwind, domain) !== 'hostile';

/**
 * Забирает Кристаллы Эфира из Запаса Вихря. Приверженность Вихря — это
 * принадлежность к Домену, а не к игроку; изъятие Кристаллов её не меняет.
 */
export const takeEtherCrystals = (
  whirlwind: Whirlwind,
  amount: number,
): { whirlwind: Whirlwind; taken: number } => {
  const taken = Math.max(0, Math.min(amount, whirlwind.etherCrystals));
  return {
    whirlwind: {
      ...whirlwind,
      etherCrystals: whirlwind.etherCrystals - taken,
    },
    taken,
  };
};

/**
 * Миниатюра находится «в Вихре», если её Гексон совпадает с центром Вихря или
 * является одним из шести соседних.
 */
export const isInWhirlwind = (whirlwind: Whirlwind, position: HexCoord): boolean =>
  hexsonDistance(whirlwind.position, position) < 1.5;

/** Гексоны Зоны Плохой Видимости вокруг Вихря. */
export const poorVisibilityHexsons = (whirlwind: Whirlwind): string[] =>
  [whirlwind.position, ...hexsonNeighbors(whirlwind.position)].map(hexKey);

/** Реакции недоступны миниатюре, стоящей в Вихре. */
export const reactionsBlockedInWhirlwind = (whirlwinds: Whirlwind[], position: HexCoord): boolean =>
  whirlwinds.some(whirlwind => isInWhirlwind(whirlwind, position));

/** Одна из шести пар символов на плите Вихря. */
export type WhirlwindSymbolPair = {
  key:
    | 'successSuccess'
    | 'successBlank'
    | 'blankBlank'
    | 'criticalBlank'
    | 'criticalCritical'
    | 'criticalSuccess';
  label: string;
  /** Смещение от стороны «Успех + Успех» по часовой стрелке. */
  offset: number;
};

/**
 * Направление стороны с выпавшей парой символов.
 *
 * Пара определяется без учёта порядка кубиков. Отсчёт сторон идёт от
 * красной стрелки (сторона «Успех + Успех») по часовой стрелке. Стрелка
 * указывает на угол Гексона, поэтому ориентация `orientation` задаёт этот
 * угол как `orientation - 1`.
 */
export const whirlwindSymbolPairFor = (dice: DieResult[]): WhirlwindSymbolPair => {
  const successes = dice.filter(die => die.face === 'success').length;
  const criticals = dice.filter(die => die.face === 'critical').length;

  if (successes === 2) {
    return { key: 'successSuccess', label: 'Успех + Успех', offset: 0 };
  }
  if (successes === 1 && criticals === 0) {
    return { key: 'successBlank', label: 'Успех + Ничего', offset: 1 };
  }
  if (successes === 0 && criticals === 0) {
    return { key: 'blankBlank', label: 'Ничего + Ничего', offset: 2 };
  }
  if (successes === 0 && criticals === 1) {
    return { key: 'criticalBlank', label: 'Критический Успех + Ничего', offset: 3 };
  }
  if (criticals === 2) {
    return { key: 'criticalCritical', label: 'Критический Успех + Критический Успех', offset: 4 };
  }
  if (successes === 1 && criticals === 1) {
    return { key: 'criticalSuccess', label: 'Критический Успех + Успех', offset: 5 };
  }

  throw new Error('Для определения направления нужны 2 Кубика Атаки');
};

/** Индекс направления движения по паре символов и текущей ориентации плитки. */
export const whirlwindDirectionIndex = (
  orientation: number,
  pair: WhirlwindSymbolPair,
): number => {
  const normalized =
    ((orientation % HEXSON_DIRS.length) + HEXSON_DIRS.length) % HEXSON_DIRS.length;
  const arrowCorner = (normalized - 1 + HEXSON_DIRS.length) % HEXSON_DIRS.length;
  return (arrowCorner + pair.offset) % HEXSON_DIRS.length;
};

/**
 * Фаза V: направление движения Вихря по 2 Кубикам Атаки.
 *
 * Значения на гранях переводятся в одно из шести направлений Гексонов:
 * каждый успех сдвигает на 1 Гексон, Критический Успех — на 2. Итоговый сдвиг
 * складывается по модулю 6 направлений. Игрок после броска может повернуть
 * Вихрь в любую сторону — это реализовано параметром `rotateTo`.
 */
export type WhirlwindMoveResult = {
  whirlwind: Whirlwind;
  dice: ReturnType<typeof rollPool>;
  log: string;
  direction: HexCoord;
  /** Сколько Гексонов пролетел Вихрь. */
  distance: number;
};

export const moveWhirlwind = (
  whirlwind: Whirlwind,
  options: {
    rotateTo?: number;
    inBounds?: (h: HexCoord) => boolean;
    /** Гексоны, на которые Вихрь не может встать (Узлы/Маркеры сценария). */
    forbidden?: Set<string>;
  } = {},
): WhirlwindMoveResult => {
  const dice = rollPool({ attack: 2, agility: 0, mastery: 0 });

  // Направление: сумма «весов» кубиков по кругу из шести направлений.
  const weighted = dice.reduce((total, die, index) => {
    const weight = die.face === 'critical' ? 2 : die.face === 'success' ? 1 : 0;
    return total + weight * (index + 1);
  }, 0);

  const directionIndex = options.rotateTo ?? (weighted % HEXSON_DIRS.length);
  const direction = HEXSON_DIRS[directionIndex];

  // Официальное правило: перемещение ровно на 1 Гексон.
  const distance = 1;
  let position = whirlwind.position;

  for (let step = 0; step < distance; step++) {
    const candidate = { q: position.q + direction.q, r: position.r + direction.r };
    if (options.inBounds && !options.inBounds(candidate)) break;
    if (options.forbidden?.has(hexKey(candidate))) break;
    position = candidate;
  }

  return {
    whirlwind: { ...whirlwind, position },
    dice,
    direction,
    distance,
    log:
      `Вихрь в ${hexKey(whirlwind.position)}: бросок 2 Кубиков Атаки → ${describeDice(dice)}; ` +
      `направление ${directionIndex + 1}, смещение на ${distance} Гексон(а) → ${hexKey(position)}` +
      (options.rotateTo !== undefined ? ' (повёрнут игроком).' : '.'),
  };
};

/**
 * Линия полёта Вихря для отрисовки на поле: Гексоны от старого к новому центру.
 * Используется интерфейсом, чтобы показать траекторию.
 */
export const whirlwindPath = (from: HexCoord, to: HexCoord): HexCoord[] => hexsonLine(from, to);

/** Оставшиеся Кристаллы Эфира на всех Вихрях (для сценариев). */
export const totalEtherCrystals = (whirlwinds: Whirlwind[]): number =>
  whirlwinds.reduce((total, whirlwind) => total + whirlwind.etherCrystals, 0);

/** Вихри, чья Приверженность принадлежит указанному игроку. */
export const whirlwindsOf = (whirlwinds: Whirlwind[], player: PlayerId): Whirlwind[] =>
  whirlwinds.filter(whirlwind => whirlwind.allegiance === player);
