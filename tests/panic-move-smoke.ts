import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const store = useGameStore;
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'panic-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 30,
});

store.getState().startGameWithRosters(
  [unit('p1-panicker', 'Паникующий')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const panicker = base.units.find(item => item.name === 'Паникующий')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const ownZone = zones.find(zone => zone.player === 'player1')!;
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    !ownZone.hexsons.some(zoneHex => hexKey(zoneHex) === hexKey(hex)),
  )!;
const enemyHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;

store.setState({
  units: base.units.map(item =>
    item.id === panicker.id
      ? {
          ...panicker,
          position: center,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          stateMarkers: ['panic'],
          statuses: [],
          timeMarkers: 0,
          activated: false,
        }
      : {
          ...enemy,
          position: enemyHex,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
        },
  ),
  deploymentZones: zones,
  terrain: new Map(),
  whirlwinds: [],
  smokeCharges: [],
  poisonClouds: [],
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingSmokeCharge: null,
  pendingDeathConduit: null,
  selectionStack: [],
  matchFinished: false,
  logs: [],
});

store.getState().beginActivation(panicker.id);
const after = store.getState();
const moved = after.units.find(item => item.id === panicker.id)!;
if (hexKey(moved.position) === hexKey(center)) {
  throw new Error('Паника не сдвинула миниатюру');
}
if (moved.stateMarkers.includes('panic')) {
  throw new Error('Маркер «Паника» не снят');
}
if (moved.timeMarkers !== 1) {
  throw new Error(`Ожидался 1 Маркер Времени после Паники, получено ${moved.timeMarkers}`);
}
if (!after.logs.some(entry => entry.text.includes('Паника'))) {
  throw new Error('Нет записи о перемещении при Панике');
}
const startDistance = Math.min(
  ...ownZone.hexsons.map(zoneHex => hexDistance(center, zoneHex)),
);
const endDistance = Math.min(
  ...ownZone.hexsons.map(zoneHex => hexDistance(moved.position, zoneHex)),
);
if (endDistance >= startDistance) {
  throw new Error('Паника не приблизила миниатюру к своей Зоне Расстановки');
}

console.log('OK: Паника строит путь и двигает миниатюру к своей Зоне');
