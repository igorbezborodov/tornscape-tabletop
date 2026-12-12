import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors, hexesOfHexson, hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
const allyBase = base.units.filter(unit => unit.player === 'player1')[1]!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center)[0]!;
const targetHexson = hexsonOf(targetHex, base.hexsonCenters);
const secondaryHex = hexesOfHexson(targetHexson).find(
  hex =>
    base.grid.some(cell => cell.q === hex.q && cell.r === hex.r) &&
    !(hex.q === targetHex.q && hex.r === targetHex.r) &&
    !(hex.q === center.q && hex.r === center.r),
)!;
const allyHex = hexesOfHexson(targetHexson).find(
  hex =>
    base.grid.some(cell => cell.q === hex.q && cell.r === hex.r) &&
    !(hex.q === targetHex.q && hex.r === targetHex.r) &&
    !(hex.q === secondaryHex.q && hex.r === secondaryHex.r) &&
    !(hex.q === center.q && hex.r === center.r),
)!;

const areaTile: ActionTile = {
  id: 'area-shot',
  name: 'Залп по площади',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 1 },
  area: 'area',
};

const attacker: Unit = {
  ...attackerBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  attackTiles: [areaTile],
  timeMarkers: 2,
  equipment: [],
};
const target: Unit = {
  ...targetBase,
  position: targetHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
};
const secondary: Unit = {
  ...secondaryBase,
  position: secondaryHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
};
const ally: Unit = {
  ...allyBase,
  position: allyHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
};

store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    if (unit.id === ally.id) return ally;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  scenarioMarkers: [{
    id: 'captive', kind: 'prisoner', hp: 1, maxHp: 5, defense: 1,
    position: hexesOfHexson(targetHexson).find(hex =>
      ![center, targetHex, secondaryHex, allyHex].some(cell => cell.q === hex.q && cell.r === hex.r),
    )!,
    owner: 'player2', carrierUnitId: target.id,
  }],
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
    selectedActionId: areaTile.id,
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

Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const beforeAreaResolve = store.getState();
if (beforeAreaResolve.pendingAreaTargets.length === 0) {
  throw new Error('Второстепенные цели не получили окно броска защиты');
}
if (
  beforeAreaResolve.pendingAreaTargets[0]!.attackDice.length === 0
) {
  throw new Error('В окне второстепенной цели нет Кубиков Атаки');
}
for (
  let guard = 0;
  guard < 10 && store.getState().pendingAreaTargets.length > 0;
  guard += 1
) {
  store.getState().confirmAreaTarget();
}
const state = store.getState();
if (state.scenarioMarkers.length || state.stats.player1.prisonersKilled !== 1) {
  throw new Error('Гибель связанного Пленника не засчитана атакующему');
}
const targetAfter = state.units.find(unit => unit.id === target.id)!;
const secondaryAfter = state.units.find(unit => unit.id === secondary.id)!;
const allyAfter = state.units.find(unit => unit.id === ally.id)!;
console.log(
  'area result',
  targetAfter.hp,
  secondaryAfter.hp,
  allyAfter.hp,
  state.pendingAttack?.result.summary,
  state.logs.some(entry => entry.text.includes('Атака по Площади')),
);
if (targetAfter.hp >= 20) throw new Error('Основная цель не получила урон');
if (secondaryAfter.hp >= 20) {
  throw new Error('Вторичная цель не получила урон от Атаки по Площади');
}
if (allyAfter.hp >= 20) {
  throw new Error('Урон по площади должен задеть союзника в той же зоне');
}
if (!state.logs.some(entry => entry.text.includes('вторично') || entry.text.includes('Атака по Площади'))) {
  throw new Error('Нет записи об Атаке по Площади');
}
if (state.pendingAreaTargets.length > 0) {
  throw new Error('Очередь вторичных целей не закрылась');
}
if (state.pendingAttack) {
  throw new Error('Окно основной атаки не закрылось после вторичных целей');
}

console.log('OK area attack');
