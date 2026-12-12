import assert from 'node:assert/strict';
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-fighter`, slug: `${tag}-fighter`, name: `Боец ${tag}`,
    points: 100, limit: 1, weight: 0, uniqKey: null, imageUrl: null,
    cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
    optionId: `o-${tag}`, health: 10, defenseDice: 0, moveStep: 3, moveRun: 6,
    size: 'infantry',
    abilities: [
      { name: 'ГЕНЕРАТОР МОЛНИЙ', text: 'Может быть выбран целью способностей с Генератором Молний.' },
    ],
  });
  selection.units.push({
    unitId: `${tag}-condenser`, slug: 'condesator_of_lightning',
    name: 'Конденсатор Молний', points: 3, limit: 1, weight: 1,
    uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null,
    requires: [], quantity: 1, optionId: `o-${tag}-condenser`,
    health: 3, defenseDice: 2, moveStep: null, moveRun: null,
    size: 'infantry', keywords: ['Предмет', 'Ангельн'],
    abilities: [
      { name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' },
      { name: 'ЗАРЯЖЕННОЕ ОРУЖИЕ', text: 'Атакует после атаки союзника.' },
    ],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const attacker = base.units.find(unit => unit.player === 'player1' && !unit.isItem)!;
const condenser = base.units.find(unit => unit.isItem)!;
const target = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const attackerHex = plainHexes[0];
const targetHex = hexNeighbors(attackerHex).find(hex =>
  plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const condenserHex = hexNeighbors(attackerHex).find(
  hex => hexKey(hex) !== hexKey(targetHex) &&
    plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
if (!targetHex || !condenserHex) throw new Error('Не найдены гексы');
const strike: ActionTile = {
  id: 'charged-test-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: strike.id, reachable: [], targetIds: [target.id],
    hazardsTriggered: [], selectedTargetId: target.id,
    counterOptions: [], pendingCounters: [], startPosition: attackerHex,
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    position:
      unit.id === attacker.id
        ? attackerHex
        : unit.id === target.id
          ? targetHex
          : condenserHex,
    hp: unit.id === target.id ? 10 : unit.hp,
    maxHp: unit.id === target.id ? 10 : unit.maxHp,
    defensePool:
      unit.id === target.id ? { defense: 0, agility: 0 } : unit.defensePool,
    boundToUnitId: unit.id === condenser.id ? attacker.id : null,
    attackTiles: unit.id === attacker.id ? [strike] : unit.attackTiles,
    statuses: [],
    stateMarkers: [],
  })),
  pendingStep11: {
    attackerId: attacker.id,
    targetId: target.id,
    kind: 'melee',
    damageType: 'physical',
    dyingIds: [],
  },
  pendingAttack: null,
  pendingAttackStage: null,
  pendingRampageCancel: null,
  selectionStack: [], logs: [], matchFinished: false,
});
const beforeCharge = store.getState();
const random = Math.random;
Math.random = () => 0.1;
try {
  store.getState().finishStep11();
} finally {
  Math.random = random;
}
const state = store.getState();
const targetAfter = state.units.find(unit => unit.id === target.id)!;
console.log('players', attacker.player, condenser.player, target.player);
console.log('charged target', targetAfter.hp, state.logs.slice(0, 4).map(entry => entry.text));
if (!state.logs.some(entry => entry.text.includes('Заряженное оружие'))) {
  throw new Error('Заряженное оружие не сработало после атаки союзника');
}
if (targetAfter.hp >= 10) {
  throw new Error('Заряженное оружие не нанесло урон');
}
// Пленник и союзник рядом с основной целью. Выбор сохраняет первый бросок.
store.setState({
  ...beforeCharge,
  scenario: 'rescue',
  scenarioMarkers: [{
    id: 'charge', kind: 'prisoner', position: attackerHex,
    carrierUnitId: attacker.id, owner: 'player1', hp: 1, maxHp: 1, defense: 0,
  }],
});
try {
  Math.random = () => 0.25;
  store.getState().finishStep11();
  const choice = store.getState().pendingAbilityChoice;
  assert.equal(choice?.id, 'chainTarget');
  assert.equal(choice.player, attacker.player);
  assert.ok(choice.options.some(o => o.id === attacker.id));
  assert.ok(choice.options.some(o => o.id === 'marker-unit-charge'));
  assert.equal(store.getState().pendingStep11, null);
  store.getState().finishStep11();
  store.setState({ pendingAbilityChoice: JSON.parse(JSON.stringify(choice)) });
  Math.random = () => 0.9;
  store.getState().resolveAbilityChoice('marker-unit-charge');
  const missed = store.getState();
  assert.equal(missed.units.find(u => u.id === target.id)?.hp, 6);
  assert.equal(missed.scenarioMarkers[0].hp, 1);
  assert.equal(missed.activation?.usage.timeSpent, 1);

  store.setState({ ...beforeCharge, scenario: 'rescue', scenarioMarkers: missed.scenarioMarkers });
  Math.random = () => 0.25;
  store.getState().finishStep11();
  store.getState().resolveAbilityChoice('marker-unit-charge');
  const hit = store.getState();
  assert.equal(hit.pendingAbilityChoice, null);
  assert.equal(hit.pendingStep11, null);
  assert.equal(hit.scenarioMarkers.length, 0);
  assert.equal(hit.stats.player1.prisonersKilled, 1);
  assert.equal(hit.units.find(u => u.id === attacker.id)?.hp, attacker.hp);
  assert.equal(hit.activation?.usage.timeSpent, 1);
} finally {
  Math.random = random;
}
console.log('OK charged weapon');
