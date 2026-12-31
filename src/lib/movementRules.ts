import type {
  ActionTile,
  DeploymentZone,
  HexCoord,
  PoisonCloud,
  ScenarioMarker,
  TerrainData,
  Unit,
  Whirlwind,
} from '../types/game';
import { isHazardTerrain } from '../types/game';
import {
  hexDistance,
  hexKey,
  hexNeighbors,
  hexesOfHexson,
  hexsonNeighbors,
  hexsonOf,
} from './hex';
import {
  footprintAt,
  footprintsOverlap,
  isHexsonMover,
  occupiedHexKeys,
  unitFootprint,
  unitsAdjacent,
} from './footprint';
import { flightLevel, hasAbility, hasToughStance } from './abilities';
import { effectiveMovement } from './stateMarkers';
import { isInWhirlwind } from './whirlwinds';
import { deployedUnits } from './unitFactory';
import { inBounds, isCoverCell, terrainAt } from './boardHelpers';
import type { ScenarioId } from './scenarios';

/** Поля состояния, нужные правилам движения, толчка и паники. */
export type MovementState = {
  scenario?: ScenarioId;
  hexsonCenters: Set<string>;
  units: Unit[];
  terrain: Map<string, TerrainData>;
  scenarioMarkers: ScenarioMarker[];
  whirlwinds: Whirlwind[];
  poisonClouds: PoisonCloud[];
  deploymentZones: DeploymentZone[];
};

export const movementProfile = (
  state: MovementState,
  unit: Unit,
  ignoreBlocking = false,
): {
  step: 'hex' | 'hexson';
  isAnchor: (hex: HexCoord) => boolean;
  canPass: (hex: HexCoord) => boolean;
  canStop: (hex: HexCoord) => boolean;
} => {
  const step: 'hex' | 'hexson' = isHexsonMover(unit.size) ? 'hexson' : 'hex';
  const isAnchor = (hex: HexCoord) =>
    step === 'hexson' ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);

  const footprintAtAnchor = (anchor: HexCoord) =>
    footprintAt(unit, anchor, state.hexsonCenters);

  const overlapsAt = (footprint: ReturnType<typeof footprintAtAnchor>) =>
    deployedUnits(state.units)
      .filter(item => item.id !== unit.id)
      .filter(item =>
        footprintsOverlap(footprint, unitFootprint(item, state.hexsonCenters)),
      );

  const coverAt = (footprint: ReturnType<typeof footprintAtAnchor>) =>
    footprint.hexes.some(hex => isCoverCell(state.terrain, hex));
  const wellAt = (footprint: ReturnType<typeof footprintAtAnchor>) =>
    state.scenario === 'etherWells' &&
    footprint.hexes.some(hex =>
      state.scenarioMarkers.some(
        marker => marker.isWell && hexKey(marker.position) === hexKey(hex),
      ),
    );

  const canPass = (anchor: HexCoord): boolean => {
    const footprint = footprintAtAnchor(anchor);
    if (!footprint.hexes.every(inBounds)) return false;
    if (ignoreBlocking) return true;
    if (wellAt(footprint)) return false;
    // Полёт-Уровень 2: перелёт через ландшафт и любые миниатюры.
    if (flightLevel(unit) >= 2) return true;
    if (coverAt(footprint) && unit.size !== 'huge' && flightLevel(unit) === 0) return false;

    const ruinous = hasAbility(unit, 'РАЗРУШИТЕЛЬНАЯ СУЩНОСТЬ');
    for (const other of overlapsAt(footprint)) {
      // «Разрушительная Сущность» проходит сквозь врагов, нанося им урон.
      if (other.player !== unit.player) {
        if (ruinous) continue;
        return false;
      }

      if (unit.size === 'infantry') continue;
      if (unit.size === 'largeInfantry') {
        if (other.size !== 'infantry') return false;
        continue;
      }
      if (unit.size === 'big') {
        if (other.size === 'big' || other.size === 'huge') return false;
        continue;
      }
      // Огромная проходит только через союзную Пехоту и Крупную Пехоту.
      if (other.size !== 'infantry' && other.size !== 'largeInfantry') return false;
    }
    return true;
  };

  const canStop = (anchor: HexCoord): boolean => {
    const footprint = footprintAtAnchor(anchor);
    if (!footprint.hexes.every(inBounds)) return false;
    if (wellAt(footprint)) return false;
    // Полёт позволяет пролетать над ландшафтом, но не заканчивать на нём
    // движение. Огромная миниатюра может завершить движение на Объёмном
    // Ландшафте, разрушив его.
    if (coverAt(footprint) && unit.size !== 'huge') {
      return false;
    }

    // Связанный Маркер может вытолкнуть только Миниатюра, способная
    // выталкивать Пехоту; Пехотная Миниатюра на него встать не может.
    if (
      footprint.hexes.some(hex =>
        state.scenarioMarkers.some(
          marker =>
            marker.carrierUnitId === null &&
            marker.kind === 'bound' &&
            hexKey(marker.position) === hexKey(hex) &&
            unit.size === 'infantry',
        ),
      )
    ) {
      return false;
    }

    // Эфирная Нежить — не маркер-предмет, а враждебная миниатюра: её нельзя
    // вытолкнуть или разделить с ней Гекс.
    if (
      footprint.hexes.some(hex =>
        state.scenarioMarkers.some(
          marker =>
            marker.kind === 'undead' &&
            hexKey(marker.position) === hexKey(hex),
        ),
      )
    ) {
      return false;
    }

    for (const other of overlapsAt(footprint)) {
      if (other.player !== unit.player && hasToughStance(other, state.units, state.hexsonCenters, unit)) return false;
      const pushable =
        unit.size === 'largeInfantry'
          ? other.size === 'infantry'
          : unit.size === 'big'
            ? other.size === 'infantry' || other.size === 'largeInfantry'
            : unit.size === 'huge'
              ? other.size !== 'huge'
              : false;
      const abilitiesPushBig =
        other.size === 'big' && hasAbility(unit, 'ВЫТАЛКИВАНИЕ');
      // «Выталкивание» позволяет смещать Миниатюры своего размера,
      // в том числе Пехотной Миниатюре — Пехотную.
      const sameSizePush =
        hasAbility(unit, 'ВЫТАЛКИВАНИЕ') && other.size === unit.size;
      if (!pushable && !abilitiesPushBig && !sameSizePush) return false;
    }
    return true;
  };

  return { step, isAnchor, canPass, canStop };
};

/**
 * Проверяет ручной маршрут движения: непрерывность, проходимость,
 * допустимость остановки в конце и общую длину.
 */
export const validateMovePath = (
  unit: Unit,
  tile: ActionTile,
  profile: ReturnType<typeof movementProfile>,
  path: HexCoord[],
  to: HexCoord,
): string | null => {
  if (path.length < 2) return 'Маршрут должен содержать хотя бы один шаг.';
  if (hexKey(path[0]!) !== hexKey(unit.position)) {
    return 'Маршрут должен начинаться с текущего Гекса.';
  }
  if (hexKey(path[path.length - 1]!) !== hexKey(to)) {
    return 'Конец маршрута не совпадает с выбранным Гексом.';
  }
  if (path.length - 1 > Math.max(0, tile.range)) {
    return `Маршрут длиннее дальности действия (${tile.range}).`;
  }
  const seen = new Set<string>();
  for (let index = 0; index < path.length; index += 1) {
    const cell = path[index]!;
    const key = hexKey(cell);
    if (seen.has(key)) {
      return 'Маршрут не может проходить через один и тот же Гекс дважды.';
    }
    seen.add(key);
    if (!profile.isAnchor(cell)) {
      return 'Маршрут выходит за пределы поля.';
    }
    if (index === 0) continue;
    const previous = path[index - 1]!;
    const neighbors =
      profile.step === 'hexson'
        ? hexsonNeighbors(previous)
        : hexNeighbors(previous);
    if (!neighbors.some(neighbor => hexKey(neighbor) === key)) {
      return 'Шаги маршрута должны быть смежными.';
    }
    if (index < path.length - 1) {
      if (!profile.canPass(cell)) {
        return 'Маршрут проходит через непроходимый Гекс.';
      }
    } else if (!profile.canStop(cell)) {
      return 'Нельзя завершить движение в этом Гексе.';
    }
  }
  return null;
};

/** Находится ли след миниатюры в Гексоне Вихря. */
export const footprintInWhirlwind = (
  state: MovementState,
  unit: Unit,
  anchor: HexCoord,
  whirlwind: Whirlwind,
): boolean =>
  footprintAt(unit, anchor, state.hexsonCenters).hexsons.some(
    center => hexKey(center) === hexKey(whirlwind.position),
  );

/** Находится ли какая-либо часть следа миниатюры в Вихре. */
export const unitInWhirlwind = (state: MovementState, unit: Unit): boolean =>
  state.whirlwinds.some(whirlwind =>
    footprintInWhirlwind(state, unit, unit.position, whirlwind),
  );

/** Облако под указанным якорем следа. */
export const poisonCloudUnderFootprint = (
  state: MovementState,
  unit: Unit,
  anchor: HexCoord,
): PoisonCloud | undefined => {
  const hexsons = footprintAt(unit, anchor, state.hexsonCenters).hexsons;
  return state.poisonClouds.find(cloud =>
    hexsons.some(center => hexKey(center) === hexKey(cloud.position)),
  );
};

/** Выполняются ли для следа условия срабатывания Глубокой Воды. */
export const deepWaterAppliesToFootprint = (
  state: MovementState,
  unit: Unit,
  anchor: HexCoord,
): boolean => {
  const footprint = footprintAt(unit, anchor, state.hexsonCenters);
  const isDeep = (hex: HexCoord) =>
    terrainAt(state.terrain, hex)?.type === 'deepWater';
  if (unit.size === 'infantry') return footprint.hexes.some(isDeep);
  if (unit.size === 'largeInfantry') {
    return footprint.hexes.filter(isDeep).length >= 2;
  }
  if (unit.size === 'big') {
    return footprint.hexes.every(isDeep);
  }
  return footprint.hexsons.every(center =>
    hexesOfHexson(center).every(isDeep),
  );
};

/**
 * Все опасные клетки под следом миниатюры. Для Глубокой Воды проверяются
 * условия по размеру: Пехотная — свой Гекс, Крупная — 2 из 3, Большая —
 * целый Гексон, Огромная — все занимаемые Гексоны.
 */
export const footprintHazardContacts = (
  state: MovementState,
  unit: Unit,
  anchor: HexCoord,
): Array<{ terrain: TerrainData; hex: HexCoord }> => {
  const footprint = footprintAt(unit, anchor, state.hexsonCenters);
  const deepWaterApplies = deepWaterAppliesToFootprint(state, unit, anchor);
  const contacts: Array<{ terrain: TerrainData; hex: HexCoord }> = [];
  for (const hex of footprint.hexes) {
    const terrain = terrainAt(state.terrain, hex);
    if (!terrain || !isHazardTerrain(terrain.type)) continue;
    if (terrain.type === 'deepWater' && !deepWaterApplies) continue;
    contacts.push({ terrain, hex });
  }
  return contacts;
};

/**
 * Ищет ближайший свободный якорь для выталкиваемой Миниатюры.
 * Учитывает её собственный след, Объёмный Ландшафт, Маркеры и след,
 * который займёт выталкивающая Миниатюра.
 */
export const findPushAnchor = (
  state: MovementState,
  units: Unit[],
  unit: Unit,
  avoid: ReturnType<typeof footprintAt>,
): HexCoord | null => {
  const hexsonMover = isHexsonMover(unit.size);
  const neighbors = (hex: HexCoord) =>
    hexsonMover ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const isAnchor = (hex: HexCoord) =>
    hexsonMover ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);

  const isFree = (anchor: HexCoord): boolean => {
    const footprint = footprintAt(unit, anchor, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (footprintsOverlap(footprint, avoid)) return false;
    if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return false;
    if (
      state.scenarioMarkers.some(
        marker =>
          marker.carrierUnitId === null &&
          footprint.hexes.some(hex => hexKey(hex) === hexKey(marker.position)),
      )
    ) {
      return false;
    }
    return !units.some(other => {
      if (other.id === unit.id || other.dead || other.hp <= 0 || !other.deployed) return false;
      return footprintsOverlap(footprint, unitFootprint(other, state.hexsonCenters));
    });
  };

  const visited = new Set<string>([hexKey(unit.position)]);
  const queue: Array<{ hex: HexCoord; dist: number }> = [{ hex: unit.position, dist: 0 }];
  while (queue.length > 0) {
    const { hex, dist } = queue.shift()!;
    if (dist >= 5) continue;
    for (const next of neighbors(hex)) {
      const key = hexKey(next);
      if (visited.has(key) || !isAnchor(next)) continue;
      visited.add(key);
      if (isFree(next)) return next;
      queue.push({ hex: next, dist: dist + 1 });
    }
  }
  return null;
};

/**
 * Выталкивание при завершении движения. Союзные Миниатюры смещаются первыми,
 * затем вражеские. Если места нет, движение невозможно.
 */
export const pushOverlappingUnits = (
  state: MovementState,
  units: Unit[],
  mover: Unit,
  destination: HexCoord,
): { units: Unit[]; logs: string[]; ok: boolean } => {
  const finalFootprint = footprintAt(mover, destination, state.hexsonCenters);
  const overlapped = deployedUnits(units)
    .filter(
      item =>
        item.id !== mover.id &&
        footprintsOverlap(finalFootprint, unitFootprint(item, state.hexsonCenters)),
    )
    .sort((a, b) => {
      const allyA = a.player === mover.player ? 0 : 1;
      const allyB = b.player === mover.player ? 0 : 1;
      return allyA - allyB;
    });

  let current = units;
  const logs: string[] = [];
  for (const target of overlapped) {
    const anchor = findPushAnchor(state, current, target, finalFootprint);
    if (!anchor) {
      logs.push(`«${target.name}» некуда вытолкнуть — движение отменено.`);
      return { units, logs, ok: false };
    }
    current = current.map(item =>
      item.id === target.id ? { ...item, position: anchor } : item,
    );
    logs.push(
      `«${target.name}» вытолкнута на ${isHexsonMover(target.size) ? 'Гексон' : 'Гекс'} ${hexKey(anchor)}.`,
    );
  }

  return { units: current, logs, ok: true };
};

/**
 * Свободные Гексы, ближайшие к Маркеру, вне следа Миниатюры.
 * Возвращает все варианты на минимальной дистанции — игрок выбирает один.
 */
export const markerPushCandidates = (
  state: MovementState,
  units: Unit[],
  footprint: ReturnType<typeof footprintAt>,
  marker: ScenarioMarker,
): HexCoord[] => {
  const footprintKeys = new Set(footprint.hexes.map(hexKey));
  const occupied = occupiedHexKeys(units, state.hexsonCenters);
  const visited = new Set<string>([hexKey(marker.position)]);
  const queue: HexCoord[] = [marker.position];

  for (let depth = 0; queue.length > 0 && depth < 4; depth += 1) {
    const layer = queue.splice(0, queue.length);
    const found: HexCoord[] = [];
    for (const current of layer) {
      for (const next of hexNeighbors(current)) {
        const key = hexKey(next);
        if (visited.has(key) || !inBounds(next)) continue;
        visited.add(key);
        if (
          !footprintKeys.has(key) &&
          !occupied.has(key) &&
          !isCoverCell(state.terrain, next) &&
          !state.scenarioMarkers.some(
            item => item.carrierUnitId === null && hexKey(item.position) === key,
          )
        ) {
          found.push(next);
        }
        queue.push(next);
      }
    }
    if (found.length > 0) return found;
  }
  return [];
};

/** Выталкивает Переносимые Маркеры из итогового следа Миниатюры. */
export const pushMarkersFromFootprint = (
  state: MovementState,
  units: Unit[],
  footprint: ReturnType<typeof footprintAt>,
): { markers: ScenarioMarker[]; logs: string[]; ok: boolean } => {
  const footprintKeys = new Set(footprint.hexes.map(hexKey));
  const onFootprint = state.scenarioMarkers.filter(
    marker =>
      marker.carrierUnitId === null &&
      marker.kind !== 'common' &&
      marker.kind !== 'undead' &&
      marker.kind !== 'lindwurmTail' &&
      footprintKeys.has(hexKey(marker.position)),
  );
  if (onFootprint.length === 0) {
    return { markers: state.scenarioMarkers, logs: [], ok: true };
  }

  let markers = state.scenarioMarkers;
  const logs: string[] = [];

  for (const marker of onFootprint) {
    if (marker.kind === 'bound' && footprint.size === 'infantry') {
      logs.push(`Связанный Маркер нельзя вытолкнуть Пехотной Миниатюрой.`);
      return { markers: state.scenarioMarkers, logs, ok: false };
    }

    const freeHex = markerPushCandidates(state, units, footprint, marker)[0];

    if (!freeHex) {
      logs.push(`Маркер некуда вытолкнуть — движение отменено.`);
      return { markers: state.scenarioMarkers, logs, ok: false };
    }

    markers = markers.map(item =>
      item.id === marker.id ? { ...item, position: freeHex } : item,
    );
    state = { ...state, scenarioMarkers: markers };
    logs.push(`Маркер сценария вытолкнут на ${hexKey(freeHex)}.`);
  }

  return { markers, logs, ok: true };
};

/**
 * Толчок: цель смещается на N гексов от источника; может пройти проверку
 * Уклонения. Большая/Огромная миниатюра при успешном Уклонении остаётся.
 * Перед смещением цель-враг может совершить Свободную Атаку по толкающему.
 */

/** «Притянуть»: после урона цель смещается к атакующему. */
export const resolvePull = (
  state: MovementState,
  targetId: string,
  puller: Unit,
  reason: string,
): { units: Unit[]; logs: string[] } => {
  const target = state.units.find(item => item.id === targetId);
  if (
    !target ||
    target.hp <= 0 ||
    target.dead ||
    (target.size !== 'infantry' && target.size !== 'big')
  ) {
    return { units: state.units, logs: [] };
  }
  if (target.player !== puller.player && hasToughStance(target, state.units, state.hexsonCenters, puller)) {
    return { units: state.units, logs: ['«Твёрдая Стойка»: цель не притягивается.'] };
  }
  const hexsonMover = target.size === 'big';
  const distance = hexsonMover ? 1 : 3;
  const anchorStep = (hex: HexCoord) =>
    hexsonMover ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const isAnchor = (hex: HexCoord) =>
    hexsonMover ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);
  let units = state.units;
  let current = target.position;
  const logs: string[] = [];

  for (let step = 0; step < distance; step += 1) {
    const candidates = anchorStep(current)
      .filter(hex => isAnchor(hex))
      .map(anchor => ({ anchor, footprint: footprintAt(target, anchor, state.hexsonCenters) }))
      .filter(({ footprint }) => {
        if (!footprint.hexes.every(inBounds)) return false;
        if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return false;
        if (
          footprint.hexes.some(hex =>
            state.scenarioMarkers.some(
              marker =>
                marker.carrierUnitId === null &&
                marker.kind !== 'portable' &&
                hexKey(marker.position) === hexKey(hex),
            ),
          )
        ) {
          return false;
        }
        return !deployedUnits(units).some(
          other =>
            other.id !== target.id &&
            footprintsOverlap(
              footprint,
              unitFootprint(other, state.hexsonCenters),
            ),
        );
      })
      .sort(
        (a, b) =>
          hexDistance(a.anchor, puller.position) -
            hexDistance(b.anchor, puller.position) ||
          hexKey(a.anchor).localeCompare(hexKey(b.anchor)),
      )
      .filter(
        ({ anchor }) =>
          hexDistance(anchor, puller.position) <
          hexDistance(current, puller.position),
      );
    const next = candidates[0]?.anchor;
    if (!next) break;
    current = next;
  }

  if (hexKey(current) !== hexKey(target.position)) {
    units = units.map(item =>
      item.id === target.id ? { ...item, position: current } : item,
    );
    logs.push(
      `«${reason}»: «${target.name}» притянута к «${puller.name}» в ${hexKey(current)}.`,
    );
  } else {
    logs.push(`«${reason}»: «${target.name}» не удалось притянуть — путь занят.`);
  }
  return { units, logs };
};

/**
 * Перемещение по Маркеру «Паника»: кратчайший путь к краю своей Зоны
 * Расстановки на дистанцию Шага. Путь обходит Опасный Ландшафт, Укрытия,
 * занятые Гексы, Эфирные Вихри и Гексы, смежные с врагами (Свободные Атаки).
 * Если безопасного пути на всю дистанцию нет, выбирается путь с наименьшим
 * числом угроз и максимальным продвижением.
 */
export const panicMovePath = (state: MovementState, unit: Unit): HexCoord[] => {
  const zone = state.deploymentZones.find(item => item.player === unit.player);
  if (!zone || zone.hexsons.length === 0) return [];

  const zoneHexes = zone.hexsons
    .flatMap(center => hexesOfHexson(center))
    .filter(hex => inBounds(hex));
  const edgeHexes = zoneHexes.filter(hex =>
    hexNeighbors(hex).some(next => !inBounds(next)),
  );
  const goals = edgeHexes.length > 0 ? edgeHexes : zoneHexes;
  if (goals.length === 0) return [];
  const goal = goals.reduce((best, hex) =>
    hexDistance(hex, unit.position) < hexDistance(best, unit.position) ? hex : best,
  );
  const hexsonMover = isHexsonMover(unit.size);
  const target = hexsonMover
    ? hexsonOf(goal, state.hexsonCenters)
    : goal;
  if (
    hexKey(unit.position) === hexKey(goal) ||
    (hexsonMover &&
      hexKey(hexsonOf(unit.position, state.hexsonCenters)) === hexKey(target))
  ) {
    return [];
  }
  const step = effectiveMovement(unit, terrainAt(state.terrain, unit.position));
  const neighbors = hexsonMover ? hexsonNeighbors : hexNeighbors;

  type Node = {
    hex: HexCoord;
    path: HexCoord[];
    danger: number;
    distance: number;
  };
  const passable = (hex: HexCoord): boolean => {
    if (!inBounds(hex)) return false;
    if (hexsonMover && !state.hexsonCenters.has(hexKey(hex))) return false;
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (
      unit.size !== 'huge' &&
      footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
    ) {
      return false;
    }
    if (
      footprint.hexes.some(cell => {
        const terrain = terrainAt(state.terrain, cell);
        return Boolean(terrain && isHazardTerrain(terrain.type));
      })
    ) {
      return false;
    }
    return !deployedUnits(state.units).some(
      item =>
        item.id !== unit.id &&
        footprintsOverlap(
          footprint,
          unitFootprint(item, state.hexsonCenters),
        ),
    );
  };
  const dangerAt = (hex: HexCoord): number => {
    const hypothetical = { ...unit, position: hex };
    const enemies = deployedUnits(state.units).filter(
      item => item.player !== unit.player,
    );
    const freeAttack = enemies.filter(enemy =>
      unitsAdjacent(hypothetical, enemy, state.hexsonCenters),
    ).length;
    const whirlwind = state.whirlwinds.some(item =>
      isInWhirlwind(item, hex),
    )
      ? 1
      : 0;
    return freeAttack + whirlwind;
  };

  let frontier: Node[] = [
    {
      hex: unit.position,
      path: [],
      danger: 0,
      distance: hexDistance(unit.position, target),
    },
  ];
  const bestNodes: Node[] = [];
  for (let depth = 0; depth < step; depth += 1) {
    const next: Node[] = [];
    for (const node of frontier) {
      for (const candidate of neighbors(node.hex)) {
        if (!passable(candidate)) continue;
        const nextNode: Node = {
          hex: candidate,
          path: [...node.path, candidate],
          danger: node.danger + dangerAt(candidate),
          distance: hexDistance(candidate, target),
        };
        next.push(nextNode);
        bestNodes.push(nextNode);
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }

  if (bestNodes.length === 0) return [];
  bestNodes.sort(
    (a, b) =>
      a.danger - b.danger ||
      a.distance - b.distance ||
      b.path.length - a.path.length,
  );
  return bestNodes[0]!.path;
};
