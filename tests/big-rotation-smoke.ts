/** Крупная Пехота тратит 1 дистанции движения на поворот следа. */
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'big-rotation-melee', name: 'Удар', kind: 'meleeAttack', timeCost: 1,
  range: 1, damage: 2, damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const unit = (id: string): RosterUnitInput => ({
  id, slug: id, name: 'Крупный боец', factionSlug: 'test', size: 'largeInfantry',
  maxHp: 8, movement: 3, runMovement: 6, canStep: true, canRun: true,
  defensePool: { defense: 1, agility: 0 }, attackTiles: [melee], points: 50,
});
const store = useGameStore;
store.getState().startGameWithRosters([unit('p1')], [unit('p2')], {
  scenario: 'meetingEngagement', hazard: 'none',
});
const base = store.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;
const center = base.grid.find(hex => hexKey(hex) === '0,0')
  ?? base.grid[Math.floor(base.grid.length / 2)];
store.setState({
  setupStage: 'complete',
  phase: 'activation',
  activeUnitId: p1.id,
  currentPlayer: 'player1',
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: item.maxHp,
    position: item.id === p1.id ? center : p2.position,
    orientation: 0,
  })),
  activation: {
    unitId: p1.id, owner: 'player1', controller: 'player1',
    usage: {
      actionIds: ['step'], attackUsed: false, timeSpent: 1,
      movementRange: 3, movementDistance: 1, rotationCost: 0,
    },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
  },
});
store.getState().rotateUnit(p1.id);
let state = store.getState();
let current = state.units.find(item => item.id === p1.id)!;
if (current.orientation !== 1 || state.activation?.usage.rotationCost !== 1) {
  throw new Error('Поворот Крупной Пехоты не потратил 1 дистанции');
}
store.getState().rotateUnit(p1.id);
state = store.getState();
current = state.units.find(item => item.id === p1.id)!;
if (current.orientation !== 2 || state.activation?.usage.rotationCost !== 2) {
  throw new Error('Второй поворот Крупной Пехоты учтён неверно');
}
store.getState().rotateUnit(p1.id);
state = store.getState();
current = state.units.find(item => item.id === p1.id)!;
if (current.orientation !== 2 || state.activation?.usage.rotationCost !== 2) {
  throw new Error('Поворот сверх дистанции движения не должен применяться');
}
console.log('big-rotation-smoke: ok');
