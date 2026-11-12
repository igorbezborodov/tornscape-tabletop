/**
 * Сценарий 20 «Порталы»: проход через пару Порталов Торгвара за 1 Веру.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, ScenarioMarker, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Ходок ${tag}`,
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
  { scenario: 'portals', hazard: 'none' },
);
const base = store.getState();
const walkerBase = base.units.find(unit => unit.player === 'player1')!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const exit = base.grid.find(
  hex =>
    hexDistance(hex, center) >= 3 &&
    !base.terrain.get(hexKey(hex)),
)!;
const entry = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const portal = (id: string, position: { q: number; r: number }): ScenarioMarker => ({
  id,
  kind: 'common',
  position,
  owner: null,
  homeOwner: null,
  carrierUnitId: null,
  revealed: true,
  isPortal: true,
  portalPairId: 'torgvar',
});
const step: ActionTile = {
  id: 'test-step',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 3,
  damage: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const walker: Unit = {
  ...walkerBase,
  position: entry,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  attackTiles: [step],
  equipment: [],
};
const enemy: Unit = {
  ...enemyBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
};
store.setState({
  units: base.units.map(unit =>
    unit.id === walker.id ? walker : unit.id === enemy.id ? enemy : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [portal('portal-a', entry), portal('portal-b', exit)],
  faithByDomain: {
    ...base.faithByDomain,
    player1: { ...base.faithByDomain.player1, torgvar: 1 },
  },
  faithMarkers: { ...base.faithMarkers, player1: 1 },
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: walker.id,
  activation: {
    unitId: walker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: step.id,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
  matchFinished: false,
});
const moved = store.getState().activateTorgvarPortal();
const after = store.getState();
const walkerAfter = after.units.find(unit => unit.id === walker.id)!;
if (!moved) throw new Error('Портал не сработал');
if (hexKey(walkerAfter.position) !== hexKey(exit)) {
  throw new Error(`Миниатюра не вышла из парного Портала: ${hexKey(walkerAfter.position)}`);
}
if (after.faithByDomain.player1.torgvar !== 0 || after.faithMarkers.player1 !== 0) {
  throw new Error('Проход через Портал не потратил 1 Маркер Веры');
}
if (!after.logs.some(entry => entry.text.includes('Порталы'))) {
  throw new Error('Нет записи о проходе через Портал');
}
console.log('OK portals');
