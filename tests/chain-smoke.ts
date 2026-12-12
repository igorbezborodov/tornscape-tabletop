import assert from 'node:assert/strict';
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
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
const targetHex = base.grid.find(hex => hexNeighbors(hex).every(n =>
  base.grid.some(cell => cell.q === n.q && cell.r === n.r),
))!;
const [secondaryHex, captiveHex, , center] = hexNeighbors(targetHex);

const areaTile: ActionTile = {
  id: 'chain-shot',
  name: 'Цепной выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 3, agility: 0, mastery: 0 },
  chain: 'small',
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

store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  scenarioMarkers: [{
    id: 'captive', kind: 'prisoner', hp: 1, maxHp: 5, defense: 0,
    position: captiveHex,
    owner: 'player2', carrierUnitId: target.id,
  }],
  terrain: new Map(),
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

const before = store.getState();
const random = Math.random;
Math.random = () => 0.25;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const choice = store.getState().pendingAbilityChoice;
assert.equal(choice?.id, 'chainTarget');
assert.ok(choice?.options.some(option => option.id === secondary.id));
store.getState().resolveAbilityChoice(secondary.id);
const next = store.getState().pendingAbilityChoice;
assert.equal(next?.id, 'chainTarget');
assert.ok(next?.options.some(option => option.id === target.id));
store.getState().resolveAbilityChoice('marker-unit-captive');
const state = store.getState();
assert.equal(state.pendingAbilityChoice, null);
assert.equal(state.pendingGroupAttack, null);
assert.equal(state.units.find(u => u.id === target.id)?.hp, 14);
assert.equal(state.units.find(u => u.id === secondary.id)?.hp, 16);

if (state.scenarioMarkers.length || state.stats.player1.prisonersKilled !== 1) {
  throw new Error('Гибель связанного Пленника не засчитана атакующему');
}
const targetAfter = state.units.find(unit => unit.id === target.id)!;
const secondaryAfter = state.units.find(unit => unit.id === secondary.id)!;
console.log(
  'chain result',
  targetAfter.hp,
  secondaryAfter.hp,
  state.pendingAttack?.result.summary,
  state.logs.some(entry => entry.text.includes('Атака по Цели')),
);
if (targetAfter.hp >= 20) throw new Error('Основная цель не получила урон');
if (secondaryAfter.hp >= 20) {
  throw new Error('Вторичная цель не получила урон от Цепной атаки');
}
if (!state.logs.some(entry => entry.text.includes('Цепь (1)'))) {
  throw new Error('Нет записи о первой цели Цепной атаки');
}

// При восстановлении выбора из JSON первые два броска не повторяются.
store.setState({ ...before, pendingAbilityChoice: JSON.parse(JSON.stringify(next)) });
Math.random = () => 0.9;
store.getState().resolveAbilityChoice(target.id);
assert.equal(store.getState().pendingAbilityChoice, null);
assert.equal(store.getState().units.find(u => u.id === target.id)?.hp, 14);
assert.equal(store.getState().units.find(u => u.id === secondary.id)?.hp, 16);
Math.random = () => 0.25;

// Соседний союзник тоже может стать звеном. При полной защите цепь обрывается.
store.setState({ ...before, units: before.units.map(u =>
  u.id === secondary.id ? { ...u, player: 'player1', defensePool: { defense: 2, agility: 0 } } : u,
) });
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step++) {
  store.getState().continueAttack(true);
}
assert.ok(store.getState().pendingAbilityChoice?.options.some(option => option.id === secondary.id));
store.getState().resolveAbilityChoice(secondary.id);
assert.equal(store.getState().pendingAbilityChoice, null);
assert.equal(store.getState().units.find(u => u.id === secondary.id)?.hp, 20);
assert.equal(store.getState().scenarioMarkers[0]?.hp, 1);
assert.equal(store.getState().stats.player1.prisonersKilled, 0);
Math.random = random;
console.log('OK chain attack');
