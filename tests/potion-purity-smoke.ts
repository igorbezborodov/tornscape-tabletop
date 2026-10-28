import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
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
const unitBase = base.units.find(unit => unit.player === 'player1')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;

const setPotionState = (
  markers: Unit['stateMarkers'],
  actionIds: string[],
): Unit => {
  const unit: Unit = {
    ...unitBase,
    position: center,
    size: 'infantry',
    deployed: true,
    reserve: false,
    hp: 15,
    maxHp: 15,
    timeMarkers: 2,
    activated: false,
    stateMarkers: markers,
    statuses: [],
    keywords: [],
    abilities: [],
    attackTiles: [],
    equipment: [
      {
        slug: 'potion_of_purity',
        name: 'Зелье Чистоты',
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
      usage: { actionIds, attackUsed: false, timeSpent: 0 },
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
    pendingFaithAction: null,
    pendingFaithChoices: [],
    pendingSealFaith: null,
    pendingAttack: null,
    pendingAttackStage: null,
    pendingStep11: null,
    pendingSurface: null,
    pendingWhirlwindDomain: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  return unit;
};

let unit = setPotionState(['bleeding', 'poisoned'], []);
store.getState().discardEquipment(unit.id, 'potion_of_purity');
let state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
console.log(
  'purity pending',
  state.pendingPotion?.markers,
  unit.stateMarkers,
  unit.equipment?.[0]?.discarded,
);
if (!state.pendingPotion || state.pendingPotion.markers.length !== 2) {
  throw new Error('Зелье Чистоты не запросило выбор Маркера');
}
if (!unit.stateMarkers.includes('bleeding') || unit.equipment?.[0]?.discarded) {
  throw new Error('Зелье Чистоты применилось до подтверждения');
}
store.getState().confirmPotionUse('bleeding');
state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
console.log('purity result', unit.stateMarkers, unit.equipment?.[0]?.discarded);
if (!unit.stateMarkers.includes('poisoned') || unit.stateMarkers.includes('bleeding')) {
  throw new Error('Зелье Чистоты сняло не выбранный Маркер');
}
if (!unit.equipment?.[0]?.discarded) {
  throw new Error('Зелье Чистоты не сброшено после подтверждения');
}

unit = setPotionState(['burning'], []);
store.getState().discardEquipment(unit.id, 'potion_of_purity');
if (!store.getState().pendingPotion) {
  throw new Error('Зелье Чистоты не открыло подтверждение');
}
store.getState().cancelPotionUse();
state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
if (!unit.stateMarkers.includes('burning') || unit.equipment?.[0]?.discarded) {
  throw new Error('Отмена Зелья Чистоты сбросила эффект или снаряжение');
}

unit = setPotionState(['bleeding'], ['step']);
store.getState().discardEquipment(unit.id, 'potion_of_purity');
state = store.getState();
if (!state.pendingPotion) {
  throw new Error('Зелье Чистоты не открыло подтверждение после первого Действия');
}
store.getState().confirmPotionUse('bleeding');
state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
console.log('purity after action', unit.stateMarkers, unit.equipment?.[0]?.discarded);
if (unit.stateMarkers.includes('bleeding') || !unit.equipment?.[0]?.discarded) {
  throw new Error('Зелье Чистоты не применилось после первого Действия');
}

unit = setPotionState([], []);
store.getState().discardEquipment(unit.id, 'potion_of_purity');
state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
if (unit.equipment?.[0]?.discarded) {
  throw new Error('Зелье Чистоты сброшено без Маркера');
}

// Остальные зелья тоже требуют подтверждения, но не выбора Маркера.
unit = setPotionState(['poisoned'], []);
unit = {
  ...unit,
  equipment: [
    {
      slug: 'antidote',
      name: 'Противоядие',
      points: 2,
      discarded: false,
    },
  ],
};
store.setState({
  units: store.getState().units.map(item =>
    item.id === unit.id ? unit : item,
  ),
});
store.getState().discardEquipment(unit.id, 'antidote');
state = store.getState();
if (!state.pendingPotion || state.pendingPotion.slug !== 'antidote') {
  throw new Error('Противоядие не открыло подтверждение');
}
if (state.pendingPotion.markers.length === 0) {
  throw new Error('Противоядие не показало Маркеры для подтверждения');
}
store.getState().confirmPotionUse();
state = store.getState();
unit = state.units.find(item => item.id === unit.id)!;
console.log('antidote', unit.stateMarkers, unit.equipment?.[0]?.discarded);
if (unit.stateMarkers.includes('poisoned') || !unit.equipment?.[0]?.discarded) {
  throw new Error('Противоядие не применилось после подтверждения');
}

console.log('OK potion use');
