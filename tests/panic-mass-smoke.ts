/** «Месса Разрушения»: Тест на Панику врагам и снятие Паники/Оглушения союзникам. */
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

const mass: ActionTile = {
  id: 'test-mass-panic', name: 'МЕССА РАЗРУШЕНИЯ', kind: 'special',
  timeCost: 1, range: 1, pool: { attack: 0, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id, slug: id, name, factionSlug: 'test', size: 'infantry', maxHp: 10,
  movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 1 },
  attackTiles: [], points: 30,
});
const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-caster', 'Проповедник'), unit('p1-ally', 'Союзник')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const caster = base.units.find(item => item.name === 'Проповедник')!;
const ally = base.units.find(item => item.name === 'Союзник')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const allyHex = hexNeighbors(center)[0]!;
const enemyHex = hexNeighbors(center)[1]!;
const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit, position, deployed: true, reserve: false, flankReady: false,
  hp: 10, maxHp: 10, timeMarkers: 2, activated: false, stateMarkers: [],
  statuses: [], keywords: [], abilities: [], faithDomains: [], equipment: [],
});
store.setState({
  ...base,
  units: base.units.map(item => {
    if (item.id === caster.id) {
      return { ...clean(item, center), attackTiles: [mass] };
    }
    if (item.id === ally.id) {
      return { ...clean(item, allyHex), stateMarkers: ['panic', 'stunned'] };
    }
    return { ...clean(item, enemyHex), defensePool: { defense: 0, agility: 0 } };
  }),
  terrain: new Map(), whirlwinds: [], setupStage: 'complete', phase: 'activation',
  currentPlayer: 'player1', activeUnitId: caster.id,
  activation: {
    unitId: caster.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [],
    hazardsTriggered: [], selectedTargetId: null,
    counterOptions: [], pendingCounters: [], startPosition: center,
  },
  pendingAbilityChoice: null, selectionStack: [], reachable: [], logs: [],
  matchFinished: false,
});
const originalRandom = Math.random;
Math.random = () => 0.9;
try {
  store.getState().selectAction(mass.id);
} finally {
  Math.random = originalRandom;
}
const state = store.getState();
const enemyAfter = state.units.find(item => item.id === enemy.id)!;
const allyAfter = state.units.find(item => item.id === ally.id)!;
if (!enemyAfter.stateMarkers.includes('panic')) {
  throw new Error('«Месса Разрушения» не наложила Панику на врага');
}
if (allyAfter.stateMarkers.includes('panic') || allyAfter.stateMarkers.includes('stunned')) {
  throw new Error('«Месса Разрушения» не сняла Панику и Оглушение с союзника');
}
if (!state.logs.some(entry => entry.text.includes('Месса Разрушения') || entry.text.includes('Панику'))) {
  throw new Error('Нет записи журнала о Мессе Разрушения');
}

console.log('panic-mass-smoke: ok');
