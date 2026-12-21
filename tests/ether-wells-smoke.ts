/**
 * Сценарий 19 «Эфирные колодцы»: перенос и сдача Кристаллов Эфира
 * действием «Взять предмет».
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore, takeItemCandidates } from '../src/store/gameStore';
import type { ScenarioMarker, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Носильщик ${tag}`,
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'etherWells', hazard: 'none' },
);
const base = store.getState();
const carrierBase = base.units.find(unit => unit.player === 'player1')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const wellHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const well: ScenarioMarker = {
  id: 'well-test',
  kind: 'common',
  position: wellHex,
  owner: null,
  homeOwner: null,
  carrierUnitId: null,
  revealed: true,
  isWell: true,
  wellCrystals: 0,
};
const carrier: Unit = {
  ...carrierBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  carriedCrystals: 1,
  equipment: [],
};
store.setState({
  units: base.units.map(unit =>
    unit.id === carrier.id
      ? carrier
      : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [well],
  crystals: { ...base.crystals, player1: 2 },
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: carrier.id,
  activation: {
    unitId: carrier.id,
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
  },
  pendingTakeItem: null,
  matchFinished: false,
});
const empty = { ...store.getState(), crystals: { ...base.crystals, player1: 0 } };
if (takeItemCandidates(empty, carrier).some(c => c.kind === 'well')) {
  throw new Error('Бот может сдать ноль Кристаллов и зациклиться');
}
store.getState().selectAction('takeItem');
let state = store.getState();
const wellCandidate = state.pendingTakeItem?.candidates.find(
  candidate => candidate.kind === 'well',
);
if (!wellCandidate) throw new Error('Эфирный Колодец не попал в кандидаты');
store.getState().selectTakeItemTarget(wellCandidate.id);
store.getState().resolveTakeItem();
state = store.getState();
const carrierAfter = state.units.find(unit => unit.id === carrier.id)!;
const markerAfter = state.scenarioMarkers.find(marker => marker.id === well.id)!;
if (state.stats.player1.wellCrystalsDeposited !== 1) {
  throw new Error('Сдача Кристаллов не засчитана в ПО');
}
if (carrierAfter.carriedCrystals !== 0) {
  throw new Error('Кристалл не списан с носителя');
}
if (state.crystals.player1 !== 1) {
  throw new Error('Кристалл не списан из пула игрока');
}
if (markerAfter.wellCrystals !== 1) {
  throw new Error('Колодец не учёл сданный Кристалл');
}
if (carrierAfter.timeMarkers !== 1) {
  throw new Error('Сдача Кристаллов не потратила Маркер Времени');
}
console.log('OK ether wells');
