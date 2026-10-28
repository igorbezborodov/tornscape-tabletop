import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexesOfHexson, hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Брумгар ${tag}-${index}`,
      points: 100, limit: 2, weight: 0, uniqKey: null, imageUrl: null,
      cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
      optionId: `o-${tag}-${index}`, health: 8, defenseDice: 1, moveStep: 3,
      moveRun: 6, size: 'infantry', keywords: ['Брумгар', 'Живой'],
    });
  }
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
const allies = base.units.filter(unit => unit.player === 'player1');
const enemy = base.units.find(unit => unit.player === 'player2')!;
if (allies.length < 2) throw new Error('Нужны две союзные миниатюры');
const centerCell = base.grid.find(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
)!;
const center = hexsonOf(centerCell, base.hexsonCenters);
const cells = hexesOfHexson(center).filter(
  hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)) &&
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (cells.length < 2) throw new Error('Недостаточно гексов в выбранном Гексоне');
const enemyCell = base.grid.find(
  hex =>
    hexKey(hex) !== hexKey(cells[0]) &&
    hexKey(hex) !== hexKey(cells[1]) &&
    hexDistance(hex, cells[0]) > 1 &&
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
)!;
const belly = {
  slug: 'belly_emptying',
  name: 'Опустошение Брюха',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Все союзники [Брумгар] в выбранном Гексоне получают статус Голод и могут совершить движение на 1 Гекс.',
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: allies[0].id,
  activation: {
    unitId: allies[0].id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: cells[0],
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    position:
      unit.id === allies[0].id
        ? cells[0]
        : unit.id === allies[1].id
          ? cells[1]
          : enemyCell,
    hp: 8,
    maxHp: 8,
    statuses: [],
    stateMarkers: [],
  })),
  godHand: { player1: [belly], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
  },
  faithMarkers: { player1: 5, player2: 5 },
  pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
  pendingBellyEmptying: null, selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('belly_emptying');
if (!store.getState().pendingGodCard) throw new Error('Опустошение Брюха не подготовлено');
store.getState().playGodCard();
const request = store.getState().selectionStack[store.getState().selectionStack.length - 1];
if (!request || request.payload?.purpose !== 'godHex') {
  throw new Error('Опустошение Брюха не открыло выбор Гексона');
}
store.getState().chooseGodHex(center);
let state = store.getState();
console.log('belly pending', state.pendingBellyEmptying);
if (!state.pendingBellyEmptying) {
  throw new Error('Опустошение Брюха не открыло необязательное движение');
}
const firstUnitId = state.pendingBellyEmptying.unitId;
const destination = state.pendingBellyEmptying.options[0];
if (!destination) throw new Error('Нет доступного Гекса для движения');
store.getState().resolveBellyEmptying(destination);
state = store.getState();
const moved = state.units.find(unit => unit.id === firstUnitId)!;
console.log('after belly move', moved.position, destination, state.logs.slice(0, 4).map(entry => entry.text), state.pendingBellyEmptying);
if (hexKey(moved.position) !== hexKey(destination)) {
  throw new Error('Миниатюра не переместилась по Опустошению Брюха');
}
if (!moved.statuses.includes('hunger')) {
  throw new Error('Опустошение Брюха не выдало Голод');
}
if (state.pendingBellyEmptying) {
  const second = state.pendingBellyEmptying;
  store.getState().resolveBellyEmptying(null);
  state = store.getState();
  if (state.pendingBellyEmptying) {
    throw new Error('Опустошение Брюха не завершилось после отказа');
  }
  const secondUnit = state.units.find(unit => unit.id === second.unitId)!;
  if (!secondUnit.statuses.includes('hunger')) {
    throw new Error('Второй Брумгар не получил Голод');
  }
}
console.log('OK belly emptying');
