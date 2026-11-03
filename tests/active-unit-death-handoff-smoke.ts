/**
 * Смерть активной миниатюры должна завершать её Активацию и передавать
 * очередь следующему доступному игроку.
 */
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [unit('death-active'), unit('death-other')],
  [unit('death-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const active = base.units.find(entry => entry.player === 'player1')!;
const other = base.units.filter(entry => entry.player === 'player1')[1]!;
const enemy = base.units.find(entry => entry.player === 'player2')!;
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: {
    unitId: active.id,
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
  units: base.units.map(entry =>
    entry.id === active.id
      ? { ...entry, deployed: true, hp: 0, dead: false }
      : entry.id === other.id
        ? { ...entry, deployed: true, hp: 10 }
      : entry.id === enemy.id
        ? { ...entry, deployed: true, hp: 10 }
        : entry,
  ),
  pendingStep11: {
    attackerId: enemy.id,
    targetId: active.id,
    kind: 'melee',
    damageType: 'physical',
    dyingIds: [active.id],
  },
  selectionStack: [],
  matchFinished: false,
});

useGameStore.getState().finishStep11();
const after = useGameStore.getState();
if (after.activation || after.activeUnitId) {
  throw new Error('Активация погибшей миниатюры не завершилась');
}
if (after.currentPlayer !== 'player2') {
  throw new Error(
    `Очередь не передана оппоненту: ${after.currentPlayer}`,
  );
}
const dead = after.units.find(entry => entry.id === active.id)!;
if (!dead.dead) throw new Error('Активная миниатюра не погибла');
console.log('active-unit-death-handoff-smoke: ok');
