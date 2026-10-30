/**
 * Видимость, Укрытие и Слепые Зоны (глава «Бой → Видимость Миниатюр»).
 *
 * Правила задают «Слепую Зону» геометрически: от Гексона Миниатюры проводятся
 * две Линии Гексонов, касающиеся Укрывающего Ландшафта; всё, что попало внутрь
 * угла между ними, Миниатюру не видит.
 *
 * Реализация:
 *  - `blindZone` возвращает множество Гексонов «Слепой Зоны»;
 *  - `canSee` проверяет, не находится ли цель в Слепой Зоне цели/атакующего;
 *  - `defenseZoneBonus` реализует «Преимущество Больших Миниатюр» (+1 Кубик
 *    Защиты от атак из «Защитной Зоны»).
 */

import type { HexCoord, TerrainType, Unit } from '../types/game';
import {
  HEXSON_DIRS,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexesOfHexson,
  hexsonDirectionIndex,
  hexsonLine,
  hexsonNeighbors,
  hexsonOf,
} from './hex';
import { isCoverTerrain } from '../types/game';
import { unitFootprint } from './footprint';

/** Гексоны-Гексоны, занятые Укрывающим Ландшафтом. */
export const coverHexsons = (
  terrain: Map<string, { type: TerrainType }>,
  hexsonCenters: Set<string>,
): Set<string> => {
  const result = new Set<string>();
  for (const key of hexsonCenters) {
    const [q, r] = key.split(',').map(Number);
    const center = { q, r };
    // Гексон считается Укрывающим, если Укрытие занимает любой его Гекс.
    // Объёмный Ландшафт всегда занимает целый Гексон, поэтому опираться
    // только на центральный Гекс нельзя: центр может оказаться пустым.
    const hasCoverHex = hexesOfHexson(center).some(hex => {
      const data = terrain.get(hexKey(hex));
      return data ? isCoverTerrain(data.type) : false;
    });
    if (hasCoverHex) result.add(key);
  }
  return result;
};

/**
 * «Слепая Зона» для Пехотной / Крупной Миниатюры, укрывшейся за ландшафтом.
 *
 * Берутся два направления от миниатюры к укрытию и на один сектор в
 * стороны, и все Гексоны внутри угла между ними считаются Слепой Зоной.
 *
 * Возвращает множество ключей Гексонов. Пустое множество — миниатюра не
 * в Укрытии.
 */
export const blindZone = (
  unitCenter: HexCoord,
  coverCenter: HexCoord,
  limit = 8,
): Set<string> => {
  const towardCover = hexsonDirectionIndex(unitCenter, coverCenter);
  if (towardCover < 0) return new Set();

  // Линии идут от миниатюры в сторону укрытия, касаясь его краёв.
  const sideA = HEXSON_DIRS[(towardCover + 5) % 6];
  const sideB = HEXSON_DIRS[(towardCover + 1) % 6];

  const zone = new Set<string>();

  const trace = (dir: HexCoord) => {
    let current = unitCenter;
    for (let i = 0; i <= limit; i++) {
      current = { q: current.q + dir.q, r: current.r + dir.r };
      zone.add(hexKey(current));
    }
  };

  trace(sideA);
  trace(sideB);

  // Заполняем сектор между линиями: на каждом шаге удаления внутренние
  // Гексоны получаются смешением векторов sideA и sideB, взятых с весами
  // (step - offset) и offset. Крайние веса уже добавлены через trace().
  for (let step = 2; step <= limit; step++) {
    for (let offset = 1; offset < step; offset++) {
      const mixed: HexCoord = {
        q: unitCenter.q + sideA.q * (step - offset) + sideB.q * offset,
        r: unitCenter.r + sideA.r * (step - offset) + sideB.r * offset,
      };
      zone.add(hexKey(mixed));
    }
  }

  return zone;
};

/**
 * Находится ли Миниатюра в Укрытии относительно указанного направления.
 * Возвращает центр укрывающего Гексона или null.
 */
export const coverSourceFor = (
  unit: Unit,
  hexsonCenters: Set<string>,
  covers: Set<string>,
): HexCoord | null => {
  const centers = unitFootprint(unit, hexsonCenters).hexsons;
  if (centers.some(center => covers.has(hexKey(center)))) return null;

  const neighbours = centers.flatMap(center =>
    hexsonNeighbors(center).filter(next => covers.has(hexKey(next))),
  );
  if (neighbours.length === 0) return null;

  // Огромные миниатюры Укрытия не получают вовсе.
  if (unit.size === 'huge') return null;

  return neighbours[0];
};

export type VisibilityResult = {
  visible: boolean;
  /** Миниатюра сама укрыта за ландшафтом. */
  hidden: boolean;
  /** Цель в Слепой Зоне атакующего. */
  inBlindZone: boolean;
};

/**
 * Проверка видимости цели для атакующего.
 *
 * Правила по размерам:
 *  - Пехотная / Крупная: Слепая Зона — угол между двумя Линиями Гексонов;
 *  - Большая: Слепая Зона — одна Линия Гексонов (узкий сектор);
 *  - Огромная: Укрытия не получает, её видят все.
 */
const onSameHexsonLine = (a: HexCoord, b: HexCoord): boolean => {
  const delta = { q: a.q - b.q, r: a.r - b.r };
  return HEXSON_DIRS.some(
    direction =>
      delta.q * direction.r - delta.r * direction.q === 0 &&
      delta.q * direction.q + delta.r * direction.r > 0,
  );
};

/** Скрыт ли `other` от `observer` укрытием, за которым стоит сам observer. */
const blindedByOwnCover = (
  observer: Unit,
  other: Unit,
  covers: Set<string>,
  hexsonCenters: Set<string>,
  coverHexKeys: Set<string>,
): boolean => {
  if (observer.size === 'huge') return false;
  const observerCenter = hexsonOf(observer.position, hexsonCenters);
  const otherCenter = hexsonOf(other.position, hexsonCenters);
  if (
    hexKey(observerCenter) === hexKey(otherCenter) ||
    onSameHexsonLine(observerCenter, otherCenter)
  ) {
    return false;
  }
  const observerNeighbourHexes = new Set(
    unitFootprint(observer, hexsonCenters).hexes.flatMap(hex =>
      [hex, ...hexNeighbors(hex)].map(hexKey),
    ),
  );
  const observerCovers = [...covers].filter(coverKey => {
    const [q, r] = coverKey.split(',').map(Number);
    return hexesOfHexson({ q, r }).some(
      hex =>
        coverHexKeys.has(hexKey(hex)) &&
        observerNeighbourHexes.has(hexKey(hex)),
    );
  });
  if (observerCovers.length === 0) return false;

  if (observer.size === 'big') {
    return observerCovers.some(coverKey => {
      const [q, r] = coverKey.split(',').map(Number);
      const cover = { q, r };
      const line = hexsonLine(observerCenter, cover);
      const lineBeyond = line.concat(
        line.map((hex, index) => {
          const delta = { q: hex.q - cover.q, r: hex.r - cover.r };
          return { q: hex.q + delta.q * index, r: hex.r + delta.r * index };
        }),
      );
      return lineBeyond.some(
        hex => hexKey(hex) === hexKey(otherCenter),
      );
    });
  }

  return observerCovers.some(coverKey => {
    const [q, r] = coverKey.split(',').map(Number);
    return blindZone(observerCenter, { q, r }).has(hexKey(otherCenter));
  });
};

export const canSee = (
  attacker: Unit,
  target: Unit,
  terrain: Map<string, { type: TerrainType }>,
  hexsonCenters: Set<string>,
  extraCovers?: Set<string>,
): VisibilityResult => {
  const terrainCovers = coverHexsons(terrain, hexsonCenters);
  const covers = new Set(terrainCovers);
  if (extraCovers) {
    for (const cover of extraCovers) covers.add(cover);
  }
  const terrainCoverHexKeys = new Set<string>();
  for (const [key, data] of terrain.entries()) {
    if (isCoverTerrain(data.type)) terrainCoverHexKeys.add(key);
  }
  const coverHexKeys = new Set(terrainCoverHexKeys);
  for (const key of covers) {
    if (terrainCovers.has(key)) continue;
    const [q, r] = key.split(',').map(Number);
    for (const hex of hexesOfHexson({ q, r })) {
      coverHexKeys.add(hexKey(hex));
    }
  }
  const attackerCenter = hexsonOf(attacker.position, hexsonCenters);
  const targetCenter = hexsonOf(target.position, hexsonCenters);
  if (
    hexKey(attackerCenter) === hexKey(targetCenter) ||
    onSameHexsonLine(attackerCenter, targetCenter)
  ) {
    // В одном Гексоне или на одной Линии Гексонов укрытие не мешает.
    return { visible: true, hidden: false, inBlindZone: false };
  }

  // Видимость взаимна: Слепая Зона как цели, так и самого стрелка
  // может скрывать вторую миниатюру.
  const targetHidden = blindedByOwnCover(
    target,
    attacker,
    covers,
    hexsonCenters,
    coverHexKeys,
  );
  const attackerHidden = blindedByOwnCover(
    attacker,
    target,
    terrainCovers,
    hexsonCenters,
    terrainCoverHexKeys,
  );
  const inBlind = targetHidden || attackerHidden;
  return {
    visible: !inBlind,
    hidden: attackerHidden,
    inBlindZone: inBlind,
  };
};

/**
 * «Преимущество Больших Миниатюр»: Большая миниатюра получает +1 Кубик Защиты
 * от атак из своей «Защитной Зоны», а миниатюры в этой зоне получают +1 Кубик
 * Защиты от атак этой Большой миниатюры. Не более +1 суммарно.
 * Правило не ограничено только дистанционными атаками: в тексте правил это
 * «атаки любых Миниатюр» из Защитной Зоны.
 *
 * Защитная Зона — сектор укрытия: направления, совпадающие с направлением на
 * укрытие или соседние с ним (±1 сектор).
 */
export const bigMiniatureDefenseBonus = (
  defender: Unit,
  attacker: Unit,
  terrain: Map<string, { type: TerrainType }>,
  hexsonCenters: Set<string>,
  extraCovers?: Set<string>,
): number => {
  const covers = coverHexsons(terrain, hexsonCenters);
  if (extraCovers) {
    for (const cover of extraCovers) covers.add(cover);
  }

  const inDefensiveZone = (big: Unit, other: Unit): boolean => {
    if (big.size !== 'big') return false;
    const cover = coverSourceFor(big, hexsonCenters, covers);
    if (!cover) return false;

    const bigCenter = hexsonOf(big.position, hexsonCenters);
    const otherCenter = hexsonOf(other.position, hexsonCenters);
    const toCover = hexsonDirectionIndex(bigCenter, cover);
    const toOther = hexsonDirectionIndex(bigCenter, otherCenter);
    if (toCover < 0 || toOther < 0) return false;

    const diff = Math.abs(toCover - toOther);
    return Math.min(diff, 6 - diff) <= 1;
  };

  if (inDefensiveZone(defender, attacker)) return 1;
  if (inDefensiveZone(attacker, defender)) return 1;
  return 0;
};

/** Расстояние между миниатюрами в Гексонах (для дистанционных атак). */
export const hexsonDistanceBetween = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
): number =>
  hexDistance(
    hexsonOf(a.position, hexsonCenters),
    hexsonOf(b.position, hexsonCenters),
  ) / 3;

/** Миниатюры смежны (стоят в соседних гексах). */
export const isAdjacent = (a: Unit, b: Unit): boolean =>
  hexDistance(a.position, b.position) === 1;
