import type { HexCoord, MiniSize, Unit } from '../types/game';
import {
  HEXSON_DIRS,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexesOfHexson,
  hexsonNeighbors,
  hexsonOf,
  hexsonStepDistance,
} from './hex';

/**
 * Геометрия Миниатюры на поле.
 *
 *  - Пехотная — 1 Гекс;
 *  - Крупная Пехотная — 3 Гекса треугольником (все три попарно смежны);
 *  - Большая — 1 Гексон (7 Гексов);
 *  - Огромная — 3 Гексона треугольником (все три попарно смежны).
 *
 * У Крупной Пехоты и Огромной по 6 ориентаций треугольника. Большие и
 * Огромные двигаются по Гексонам и не могут остановиться на пересечении:
 * их якорь всегда центр Гексона.
 */
export type Footprint = {
  size: MiniSize;
  anchor: HexCoord;
  orientation: number;
  hexes: HexCoord[];
  hexsons: HexCoord[];
};

/** Шесть направлений соседних Гексов; треугольник — якорь + два следующих. */
export const HEX_DIRS: HexCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export const orientationCount = (size: MiniSize): number => {
  if (size === 'largeInfantry' || size === 'huge') return 6;
  return 1;
};

export const normalizeOrientation = (size: MiniSize, orientation = 0): number => {
  const count = orientationCount(size);
  return count > 0 ? ((orientation % count) + count) % count : 0;
};

export const isHexsonMover = (size: MiniSize): boolean =>
  size === 'big' || size === 'huge';

const dedupe = (hexes: HexCoord[]): HexCoord[] => {
  const seen = new Set<string>();
  return hexes.filter(hex => {
    const key = hexKey(hex);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Строит след Миниатюры для указанного размера, якоря и ориентации. */
export const footprintFor = (
  size: MiniSize,
  anchor: HexCoord,
  orientation: number,
  hexsonCenters: Set<string>,
): Footprint => {
  const normalized = normalizeOrientation(size, orientation);

  if (size === 'infantry') {
    return {
      size,
      anchor,
      orientation: 0,
      hexes: [anchor],
      hexsons: [hexsonOf(anchor, hexsonCenters)],
    };
  }

  if (size === 'largeInfantry') {
    const d1 = HEX_DIRS[normalized];
    const d2 = HEX_DIRS[(normalized + 1) % 6];
    const hexes = [
      anchor,
      { q: anchor.q + d1.q, r: anchor.r + d1.r },
      { q: anchor.q + d2.q, r: anchor.r + d2.r },
    ];
    return {
      size,
      anchor,
      orientation: normalized,
      hexes,
      hexsons: dedupe(hexes.map(hex => hexsonOf(hex, hexsonCenters))),
    };
  }

  // Большая и Огромная всегда стоят на центрах Гексонов.
  const center = hexsonCenters.has(hexKey(anchor))
    ? anchor
    : hexsonOf(anchor, hexsonCenters);

  if (size === 'big') {
    return {
      size,
      anchor: center,
      orientation: 0,
      hexes: hexesOfHexson(center),
      hexsons: [center],
    };
  }

  const d1 = HEXSON_DIRS[normalized];
  const d2 = HEXSON_DIRS[(normalized + 1) % 6];
  const hexsons = dedupe([
    center,
    { q: center.q + d1.q, r: center.r + d1.r },
    { q: center.q + d2.q, r: center.r + d2.r },
  ]);
  return {
    size,
    anchor: center,
    orientation: normalized,
    hexes: dedupe(hexsons.flatMap(hex => hexesOfHexson(hex))),
    hexsons,
  };
};

/** След конкретной Миниатюры с её текущей ориентацией. */
export const unitFootprint = (unit: Unit, hexsonCenters: Set<string>): Footprint =>
  footprintAt(unit, unit.position, hexsonCenters);

/** След Миниатюры, как если бы она стояла в другом якоре. */
export const footprintAt = (
  unit: Unit,
  anchor: HexCoord,
  hexsonCenters: Set<string>,
  orientation = unit.orientation ?? 0,
): Footprint => {
  const footprint = footprintFor(unit.size, anchor, orientation, hexsonCenters);
  // У круглой подставки поворот не меняет клетки, но задаёт арки машины.
  if (unit.size === 'big' && unit.defenseArcs) footprint.orientation = ((orientation % 6) + 6) % 6;
  return footprint;
};

export const footprintHexKeys = (footprint: Footprint): Set<string> =>
  new Set(footprint.hexes.map(hexKey));

export const footprintHexsonKeys = (footprint: Footprint): Set<string> =>
  new Set(footprint.hexsons.map(hexKey));

/** Пересекаются ли следы двух Миниатюр (по Гексам). */
export const footprintsOverlap = (a: Footprint, b: Footprint): boolean => {
  const keys = footprintHexKeys(a);
  return b.hexes.some(hex => keys.has(hexKey(hex)));
};

export const unitsOverlap = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
): boolean => footprintsOverlap(unitFootprint(a, hexsonCenters), unitFootprint(b, hexsonCenters));

/** Минимальная дистанция в Гексах между следами. */
export const minHexDistanceBetween = (a: Footprint, b: Footprint): number => {
  let best = Number.POSITIVE_INFINITY;
  for (const ha of a.hexes) {
    for (const hb of b.hexes) {
      const distance = hexDistance(ha, hb);
      if (distance < best) best = distance;
    }
  }
  return best;
};

/**
 * Зона «Атаки по Региону»: Гекс первичной цели и два соседних Гекса,
 * образующих с ним треугольник из трёх попарно смежных Гексов
 * (схема в правилах). Атакующий выбирает одну из шести ориентаций;
 * по умолчанию берётся треугольник, уходящий дальше всего от атакующего.
 */
/**
 * Допустимые ориентации треугольника Региона: правила 1.13 требуют, чтобы
 * все три Гекса находились внутри одного Гексона. Если цель стоит в центре
 * Гексона, подходят все шесть ориентаций; если на краю — только те, где
 * оба соседних Гекса остаются в том же Гексоне.
 */
export const regionAttackOrientations = (
  primary: Unit,
  hexsonCenters?: Set<string>,
): number[] => {
  if (!hexsonCenters) return [0, 1, 2, 3, 4, 5];
  const center = hexsonOf(primary.position, hexsonCenters);
  const inside = new Set(hexesOfHexson(center).map(hexKey));
  const neighbors = hexNeighbors(primary.position);
  const valid: number[] = [];
  for (let index = 0; index < neighbors.length; index += 1) {
    const first = neighbors[index]!;
    const second = neighbors[(index + 1) % neighbors.length]!;
    if (inside.has(hexKey(first)) && inside.has(hexKey(second))) {
      valid.push(index);
    }
  }
  return valid.length > 0 ? valid : [0];
};

/** Ближайшая допустимая ориентация Региона (по кругу 0–5). */
export const normalizeRegionOrientation = (
  primary: Unit,
  orientation: number,
  hexsonCenters?: Set<string>,
): number => {
  const valid = regionAttackOrientations(primary, hexsonCenters);
  const raw = Number.isFinite(orientation) ? Math.round(orientation) : 0;
  const normalized = ((raw % 6) + 6) % 6;
  if (valid.includes(normalized)) return normalized;
  let best = valid[0]!;
  let bestDistance = 6;
  for (const candidate of valid) {
    const diff = Math.abs(candidate - normalized);
    const distance = Math.min(diff, 6 - diff);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
};

/** Следующий треугольник Региона среди допустимых при повороте на delta. */
export const stepRegionOrientation = (
  primary: Unit,
  orientation: number,
  delta: number,
  hexsonCenters?: Set<string>,
): number => {
  const valid = regionAttackOrientations(primary, hexsonCenters);
  const current = normalizeRegionOrientation(primary, orientation, hexsonCenters);
  const index = valid.indexOf(current);
  const step = Number.isFinite(delta) ? Math.round(delta) : 1;
  return valid[((index + step) % valid.length + valid.length) % valid.length]!;
};

export const regionAttackHexesForOrientation = (
  primary: Unit,
  orientation: number,
  hexsonCenters?: Set<string>,
): HexCoord[] => {
  const anchor = primary.position;
  const neighbors = hexNeighbors(anchor);
  const index = normalizeRegionOrientation(primary, orientation, hexsonCenters);
  return [
    anchor,
    neighbors[index]!,
    neighbors[(index + 1) % 6]!,
  ];
};

/** Индекс треугольника региона, уходящего дальше всего от атакующего. */
export const regionAttackOrientation = (
  primary: Unit,
  reference?: Unit | null,
  hexsonCenters?: Set<string>,
): number => {
  const anchor = primary.position;
  const neighbors = hexNeighbors(anchor);
  const target = reference?.position ?? anchor;
  const valid = regionAttackOrientations(primary, hexsonCenters);
  let bestIndex = valid[0] ?? 0;
  let bestScore = -1;
  for (const index of valid) {
    const score =
      hexDistance(neighbors[index]!, target) +
      hexDistance(neighbors[(index + 1) % neighbors.length]!, target);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestIndex;
};

export const regionAttackHexes = (
  primary: Unit,
  reference?: Unit | null,
  hexsonCenters?: Set<string>,
): HexCoord[] =>
  regionAttackHexesForOrientation(
    primary,
    regionAttackOrientation(primary, reference, hexsonCenters),
    hexsonCenters,
  );

/** Пересекается ли след Миниатюры с заданным набором Гексов. */
export const footprintTouchesHexes = (
  footprint: Footprint,
  hexes: HexCoord[],
): boolean => {
  const keys = new Set(hexes.map(hexKey));
  return footprint.hexes.some(hex => keys.has(hexKey(hex)));
};

/** Минимальная дистанция в Гексонах между следами. */
export const minHexsonDistanceBetween = (a: Footprint, b: Footprint): number => {
  let best = Number.POSITIVE_INFINITY;
  for (const sa of a.hexsons) {
    for (const sb of b.hexsons) {
      const distance = hexDistance(sa, sb) / 3;
      if (distance < best) best = distance;
    }
  }
  return best;
};

/** Минимальная дискретная дистанция в Гексонах между следами. */
export const minHexsonStepDistanceBetween = (
  a: Footprint,
  b: Footprint,
): number => {
  let best = Number.POSITIVE_INFINITY;
  for (const sa of a.hexsons) {
    for (const sb of b.hexsons) {
      const distance = hexsonStepDistance(sa, sb);
      if (distance < best) best = distance;
    }
  }
  return best;
};

/** Дистанция между Миниатюрами: Большие/Огромные измеряются в Гексонах. */
export const unitDistance = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
): number => {
  if (a.size === 'infantry' && b.size === 'infantry') return hexDistance(a.position, b.position);
  const fa = unitFootprint(a, hexsonCenters);
  const fb = unitFootprint(b, hexsonCenters);
  if (isHexsonMover(a.size) || isHexsonMover(b.size)) {
    return minHexsonDistanceBetween(fa, fb);
  }
  return minHexDistanceBetween(fa, fb);
};

/**
 * Правила 1.13: если эффект или способность содержит дистанцию в Гексах,
 * то для Большой Миниатюры каждые 3 Гекса считаются 1 Гексоном.
 */
export const hexDistanceForSize = (hexes: number, size: MiniSize): number =>
  size === 'big' ? Math.floor(hexes / 3) : hexes;

/**
 * Дистанция для проверки дальности Атаки.
 * Дистанционные Атаки всегда измеряются в Гексонах; Атаки Ближнего Боя —
 * по обычному правилу размера (Большие/Огромные — в Гексонах).
 */
export const attackDistance = (
  attacker: Unit,
  target: Unit,
  hexsonCenters: Set<string>,
  kind: 'melee' | 'ranged',
): number => {
  if (kind === 'ranged') {
    return minHexsonStepDistanceBetween(
      unitFootprint(attacker, hexsonCenters),
      unitFootprint(target, hexsonCenters),
    );
  }
  return unitDistance(attacker, target, hexsonCenters);
};

/** Смежные Миниатюры: их следы соприкасаются в Гексах (дистанция 1). */
export const unitsAdjacent = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
): boolean =>
  a.size === 'infantry' && b.size === 'infantry' ? hexDistance(a.position, b.position) <= 1 :
  minHexDistanceBetween(
    unitFootprint(a, hexsonCenters),
    unitFootprint(b, hexsonCenters),
  ) <= 1;

/** Все Гексы, занятые Миниатюрами (для поиска пересечений). */
export const occupiedHexKeys = (
  units: Unit[],
  hexsonCenters: Set<string>,
  excludeUnitId?: string,
): Set<string> => {
  const keys = new Set<string>();
  for (const unit of units) {
    if (unit.id === excludeUnitId || unit.dead || unit.hp <= 0) continue;
    for (const key of footprintHexKeys(unitFootprint(unit, hexsonCenters))) keys.add(key);
  }
  return keys;
};

export type MovementStep = 'hex' | 'hexson';

/** Достижимые якоря движения с учётом проходимости и запрета остановки. */
export const reachableAnchors = (
  start: HexCoord,
  range: number,
  step: MovementStep,
  isAnchor: (hex: HexCoord) => boolean,
  canPass: (hex: HexCoord) => boolean,
  canStop: (hex: HexCoord) => boolean,
): HexCoord[] => {
  const neighbors = (hex: HexCoord) =>
    step === 'hexson' ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const visited = new Set<string>([hexKey(start)]);
  const result: HexCoord[] = [];
  const queue: Array<{ hex: HexCoord; dist: number }> = [{ hex: start, dist: 0 }];

  while (queue.length > 0) {
    const { hex, dist } = queue.shift()!;
    if (dist >= range) continue;
    for (const next of neighbors(hex)) {
      const key = hexKey(next);
      if (visited.has(key) || !isAnchor(next)) continue;
      const stop = canStop(next);
      if (stop) result.push(next);
      // На занятый Гекс/Гексон можно встать с выталкиванием, но пройти
      // сквозь него нельзя.
      if (!canPass(next)) {
        visited.add(key);
        continue;
      }
      visited.add(key);
      queue.push({ hex: next, dist: dist + 1 });
    }
  }

  return result;
};

/** Кратчайший путь по якорям движения (Гексы или Гексоны). */
export const anchorPathBetween = (
  start: HexCoord,
  goal: HexCoord,
  step: MovementStep,
  isAnchor: (hex: HexCoord) => boolean,
  canPass: (hex: HexCoord) => boolean,
  avoid?: (hex: HexCoord) => boolean,
): HexCoord[] | null => {
  const neighbors = (hex: HexCoord) =>
    step === 'hexson' ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const startKey = hexKey(start);
  const goalKey = hexKey(goal);
  if (startKey === goalKey) return [start];

  const search = (respectAvoid: boolean): HexCoord[] | null => {
    const parents = new Map<string, HexCoord>();
    const visited = new Set<string>([startKey]);
    const queue: HexCoord[] = [start];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of neighbors(current)) {
        const key = hexKey(next);
        if (visited.has(key) || !isAnchor(next)) continue;
        if (key !== goalKey && !canPass(next)) continue;
        // Нежелательные промежуточные Гексы обходим, но сама цель
        // остаётся доступной: игрок может сознательно войти в Вихрь.
        if (
          key !== goalKey &&
          respectAvoid &&
          avoid?.(next)
        ) {
          continue;
        }
        visited.add(key);
        parents.set(key, current);
        if (key === goalKey) {
          const path: HexCoord[] = [next];
          let cursor = current;
          while (hexKey(cursor) !== startKey) {
            path.push(cursor);
            const parent = parents.get(hexKey(cursor));
            if (!parent) return null;
            cursor = parent;
          }
          path.push(start);
          return path.reverse();
        }
        queue.push(next);
      }
    }

    return null;
  };

  return search(true) ?? (avoid ? search(false) : null);
};
