/**
 * «Атака по Региону»: зона — три попарно смежных Гекса (Гекс первичной
 * цели и два соседних), а не всё в радиусе двух Гексонов.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { regionAttackHexes } from '../src/lib/footprint';
import { secondaryTargetCandidates, useGameStore } from '../src/store/gameStore';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок', 'Гвардеец'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const secondaryBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const farBase = base.units.filter(unit => unit.player === 'player2')[2]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const same = (a: HexCoord, b: HexCoord) => hexKey(a) === hexKey(b);
const onGrid = (hex: HexCoord) =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex));
const free = (hex: HexCoord) =>
  !same(hex, center) && !same(hex, targetHex) && onGrid(hex);

const bare = (unit: Unit, position: HexCoord): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
  orientation: 0,
});

const attacker = bare(attackerBase, center);
const region = regionAttackHexes({ ...attacker, position: targetHex }, attacker);
if (region.length !== 3) {
  throw new Error(`Зона региона должна состоять из 3 Гексов, получено ${region.length}`);
}
if (!region.some(hex => same(hex, targetHex))) {
  throw new Error('Зона региона не включает Гекс первичной цели');
}
for (const hex of region) {
  const adjacent = hexNeighbors(targetHex).some(neighbor => same(neighbor, hex));
  if (!same(hex, targetHex) && !adjacent) {
    throw new Error(`Гекс ${hexKey(hex)} не смежен с целью`);
  }
}
for (let first = 0; first < region.length; first += 1) {
  for (let second = first + 1; second < region.length; second += 1) {
    if (hexDistance(region[first]!, region[second]!) !== 1) {
      throw new Error('Три Гекса региона должны быть попарно смежны');
    }
  }
}

const regionKeys = new Set(region.map(hexKey));
const secondaryHex = region.find(hex => free(hex))!;
if (!secondaryHex) {
  throw new Error('На поле нет свободного Гекса зоны для вторичной цели');
}
const farHex = base.grid.find(hex => {
  if (!free(hex)) return false;
  if (regionKeys.has(hexKey(hex))) return false;
  return (
    hexDistance(hex, targetHex) <= 2 &&
    hexDistance(hex, center) <= 3
  );
})!;
if (!farHex) {
  throw new Error('На поле нет цели рядом с зоной, но вне её');
}

const regionTile: ActionTile = {
  id: 'region-shot',
  name: 'Залп по региону',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 1 },
  area: 'region',
};

const target = bare(targetBase, targetHex);
const secondary = bare(secondaryBase, secondaryHex);
const far = bare(farBase, farHex);
attacker.attackTiles = [regionTile];

store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    if (unit.id === far.id) return far;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: regionTile.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  defenseChoice: 'defend',
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
});

// Предпросмотр и бот используют тот же расчёт зоны.
const candidates = secondaryTargetCandidates(
  store.getState(),
  attacker,
  target,
  regionTile,
).area;
const candidateIds = candidates.map(unit => unit.id);
if (!candidateIds.includes(secondary.id)) {
  throw new Error('Вторичная цель в зоне региона не попала в кандидаты');
}
if (candidateIds.includes(far.id)) {
  throw new Error('Цель за пределами трёх Гексов попала в зону региона');
}

Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const areaWindow = store.getState().pendingAreaTargets;
const windowIds = areaWindow.map(item => item.targetId);
if (!windowIds.includes(secondary.id)) {
  throw new Error('Вторичная цель в зоне региона не получила окно защиты');
}
if (windowIds.includes(far.id)) {
  throw new Error('Цель за пределами трёх Гексов получила окно защиты');
}
for (
  let guard = 0;
  guard < 10 && store.getState().pendingAreaTargets.length > 0;
  guard += 1
) {
  store.getState().confirmAreaTarget();
}
const state = store.getState();
const targetAfter = state.units.find(unit => unit.id === target.id)!;
const secondaryAfter = state.units.find(unit => unit.id === secondary.id)!;
const farAfter = state.units.find(unit => unit.id === far.id)!;
if (targetAfter.hp >= 20) throw new Error('Первичная цель не получила урон');
if (secondaryAfter.hp >= 20) {
  throw new Error('Цель в зоне региона не получила урон');
}
if (farAfter.hp !== 20) {
  throw new Error('Цель вне зоны региона получила урон');
}
if (!state.logs.some(entry => entry.text.includes('Атака по Региону'))) {
  throw new Error('Нет записи об Атаке по Региону');
}

console.log('OK region attack: 3 hexes');
