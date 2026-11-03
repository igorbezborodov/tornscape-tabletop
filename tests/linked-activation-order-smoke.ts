/**
 * В связанной Активации помощник может начать окно раньше Лидера;
 * после его Активации Лидер продолжает ту же группу без передачи хода.
 */
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  name,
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
  [unit('link-leader', 'Лидер связки'), unit('link-member', 'Помощник связки')],
  [unit('link-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1Units = base.units.filter(entry => entry.player === 'player1');
const leader = p1Units[0]!;
const member = p1Units[1]!;
const enemy = base.units.find(entry => entry.player === 'player2')!;
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(entry =>
    entry.id === leader.id
      ? {
          ...entry,
          deployed: true,
          position: { q: 0, r: 0 },
          linkGroupId: 'link:test',
          linkRole: 'leader' as const,
        }
      : entry.id === member.id
        ? {
            ...entry,
            deployed: true,
            position: { q: 1, r: 0 },
            linkGroupId: 'link:test',
            linkRole: 'member' as const,
          }
        : entry.id === enemy.id
          ? { ...entry, deployed: true, position: { q: 5, r: 0 } }
          : entry,
  ),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

useGameStore.getState().beginActivation(member.id);
let state = useGameStore.getState();
if (state.activation?.unitId !== member.id) {
  throw new Error('Помощник не смог начать связанную Активацию раньше Лидера');
}
useGameStore.getState().finishActivation();
state = useGameStore.getState();
if (!state.pendingActivationGroupId) {
  throw new Error('После помощника не сохранилось окно связанной группы');
}
useGameStore.getState().beginActivation(leader.id);
state = useGameStore.getState();
if (state.activation?.unitId !== leader.id) {
  throw new Error('Лидер не смог активироваться после помощника в той же группе');
}
console.log('linked-activation-order-smoke: ok');
