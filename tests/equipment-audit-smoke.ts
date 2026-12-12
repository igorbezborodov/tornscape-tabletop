import assert from 'node:assert/strict';
import cards from '../data/option-cards.json';
import {
  addEquipment,
  canEquipmentBearer,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterEquipmentOption,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const equipmentOption = (
  slug: string,
  name: string,
  points: number,
): RosterEquipmentOption => ({
  optionId: slug,
  equipmentId: slug,
  slug,
  name,
  points,
  limit: 1,
  weight: 1,
  imageUrl: null,
  tags: [],
  effectText: null,
});

const selection = createEmptySelection(300);
selection.units.push({
  unitId: 'test-unit-0',
  slug: 'test-unit-0',
  name: 'Тестовый воин',
  points: 60,
  limit: 1,
  weight: 0,
  uniqKey: null,
  imageUrl: null,
  cardImageUrl: null,
  cardBackImageUrl: null,
  requires: [],
  quantity: 1,
  optionId: 'unit-0',
});
selection.heroName = 'Тестовый воин';
const withAp = addEquipment(
  selection,
  equipmentOption('ap_shells', 'Бронебойные снаряды', 1),
);
const withSword = addEquipment(
  withAp,
  equipmentOption('sword_lightning', 'Молниеносец', 1),
);
const expanded = expandUnitsForBattle(withSword);
const equipped = expanded[0]!;
const apShells = equipped.attackTiles.find(tile => tile.id === 'equip:ap_shells');
const lightning = equipped.attackTiles.find(tile => tile.id === 'equip:sword_lightning');
console.log('equipment actions', apShells?.armorPiercing, lightning?.fastAttack);
if (apShells?.armorPiercing !== 1) {
  throw new Error('У «Бронебойных снарядов» не выставлена Бронебойность 1');
}
if (lightning?.fastAttack !== true) {
  throw new Error('У «Молниеносца» не выставлена Быстрая Атака');
}

const store = useGameStore;
store.getState().startGameWithRosters(expanded, expanded, {
  scenario: 'meetingEngagement',
});
const base = store.getState();
const unitBase = base.units.find(unit => unit.player === 'player1')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const unit: Unit = {
  ...unitBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  activated: false,
  hp: 15,
  maxHp: 15,
  movement: 3,
  runMovement: 6,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  attackTiles: [],
  equipment: [
    {
      slug: 'call_of_the_roots',
      name: 'Призыв Корней',
      points: 2,
      discarded: false,
    },
  ],
};
store.setState({
  units: base.units.map(item =>
    item.id === unit.id
      ? unit
      : { ...item, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: unit.id,
  activation: {
    unitId: unit.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  ethereal: emptyEtherealState(),
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  pendingFaithAction: null,
  pendingSurface: null,
  pendingFaithChoices: [],
  pendingGodCard: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
store.getState().discardEquipment(unit.id, 'call_of_the_roots');
let state = store.getState();
let current = state.units.find(item => item.id === unit.id)!;
console.log('roots after discard', current.movement, current.movementBonus);
if (current.movement !== 3 + 2 || current.movementBonus !== 2) {
  throw new Error('«Призыв Корней» не даёт временный бонус движения');
}
store.getState().finishActivation();
state = store.getState();
current = state.units.find(item => item.id === unit.id)!;
console.log('roots after activation', current.movement, current.movementBonus);
if (current.movement !== 3 || current.movementBonus !== 0) {
  throw new Error('Бонус «Призыва Корней» не снят после Активации');
}

// «Печать Истовой Веры»: домен выбирается игроком, а не берётся из армии.
const sealUnit: Unit = {
  ...unit,
  activated: false,
  timeMarkers: 2,
  movement: 3,
  runMovement: 6,
  equipment: [
    {
      slug: 'seal_faith',
      name: 'Печать Истовой Веры',
      points: 2,
      discarded: false,
    },
  ],
};
store.setState({
  units: base.units.map(item =>
    item.id === sealUnit.id
      ? sealUnit
      : { ...item, deployed: false, reserve: false, hp: 1 },
  ),
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: sealUnit.id,
  activation: {
    unitId: sealUnit.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 0 },
  pendingSealFaith: null,
  pendingFaithChoices: [],
  selectionStack: [],
  logs: [],
});
store.getState().discardEquipment(sealUnit.id, 'seal_faith');
state = store.getState();
current = state.units.find(item => item.id === sealUnit.id)!;
console.log('seal faith pending', current.timeMarkers, state.pendingSealFaith, state.faithMarkers.player1);
if (!state.pendingSealFaith || current.timeMarkers !== 1) {
  throw new Error('«Печать Истовой Веры» не открыла выбор домена');
}
if (state.faithMarkers.player1 !== 0) {
  throw new Error('Вера начислена до выбора домена');
}
store.getState().chooseSealFaithDomain('noktiis');
state = store.getState();
console.log('seal faith chosen', state.pendingSealFaith, state.faithByDomain.player1.noktiis);
if (state.pendingSealFaith || state.faithByDomain.player1.noktiis !== 1) {
  throw new Error('«Печать Истовой Веры» не начислила выбранный домен');
}

console.log('OK equipment audit');

const stone = cards.find(card => card.slug === 'portal_stone');
assert.ok(stone);
for (const rule of [stone, { tags: ['Абгорр или Чазз'] }]) {
  const bearer = { slug: 'unit', kind: 'unit' as const, keywords: ['Персонаж'] };
  for (const name of ['Абгорр', 'Чазз']) {
    assert.equal(canEquipmentBearer(rule, { ...bearer, name }), true);
  }
  assert.equal(canEquipmentBearer(rule, { ...bearer, name: 'Чаззар' }), false);
}
