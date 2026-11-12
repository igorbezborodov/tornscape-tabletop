/**
 * «Взлететь в небо»: нельзя при Маркерах Состояний; при взлёте Маркеры
 * Сценария и Походное Снаряжение остаются на поле.
 */
import { useGameStore } from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';
import type { ActionTile, RosterUnitInput, ScenarioMarker } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});
const flight: ActionTile = {
  id: 'test-flight',
  name: 'Взлететь в небо',
  kind: 'special',
  timeCost: 1,
  range: 0,
  pool: { attack: 0, mastery: 0, agility: 0 },
};

useGameStore.getState().startGameWithRosters(
  [unit('flyer', 'player1')],
  [unit('enemy', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const flyer = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const start = base.grid[Math.floor(base.grid.length / 2)]!;
const marker: ScenarioMarker = {
  id: 'test-portable',
  kind: 'portable',
  position: start,
  owner: 'player1',
  carrierUnitId: flyer.id,
};
const item = {
  ...flyer,
  id: 'test-campaign-equipment',
  name: 'Походное снаряжение',
  isItem: true,
  boundToUnitId: flyer.id,
  deployed: true,
  position: start,
  attackTiles: [],
};
useGameStore.setState({
  ...base,
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [marker],
  units: [
    {
      ...flyer,
      deployed: true,
      reserve: false,
      position: start,
      hp: 5,
      maxHp: 5,
      stateMarkers: ['poisoned'],
      statuses: [],
      attackTiles: [flight],
      timeMarkers: 2,
    },
    {
      ...enemy,
      deployed: true,
      reserve: false,
      position: base.grid[0]!,
    },
    item,
  ],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: flyer.id,
  activation: {
    unitId: flyer.id,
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
  selectionStack: [],
  pendingAbilityChoice: null,
  logs: [],
  matchFinished: false,
} as never);

useGameStore.getState().selectAction(flight.id);
let after = useGameStore.getState();
if (after.units.find(unit => unit.id === flyer.id)!.airborne) {
  throw new Error('«Взлететь в небо» сработало при Маркере Состояния');
}

useGameStore.setState(current => ({
  units: current.units.map(unit =>
    unit.id === flyer.id ? { ...unit, stateMarkers: [] } : unit,
  ),
  logs: [],
}));
useGameStore.getState().selectAction(flight.id);
after = useGameStore.getState();
const flyerAfter = after.units.find(unit => unit.id === flyer.id)!;
if (!flyerAfter.airborne) {
  throw new Error('«Взлететь в небо» не сработало без Маркеров Состояния');
}
const markerAfter = after.scenarioMarkers.find(item => item.id === marker.id)!;
if (markerAfter.carrierUnitId !== null || hexKey(markerAfter.position) !== hexKey(start)) {
  throw new Error('Маркер Сценария улетел вместе с миниатюрой');
}
const itemAfter = after.units.find(unit => unit.id === item.id)!;
if (itemAfter.boundToUnitId !== null || !itemAfter.deployed) {
  throw new Error('Походное снаряжение не осталось на поле');
}

console.log('OK: взлёт запрещён с Маркерами Состояний, маркеры и снаряжение остаются на поле');
