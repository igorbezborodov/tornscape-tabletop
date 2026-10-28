import { AgentRunner } from '../src/agent/runner';
import type { ControllerConfig } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, hp: number): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [
    {
      slug: 'healing_potion',
      name: 'Лечебное зелье',
      points: 10,
      effectText: 'Восстановить 3 Жизни.',
    },
  ],
});

const controller = (seed: number): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty: 'normal',
  seed,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1', 4)],
    [unit('p2', 10)],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: p1.id,
  units: base.units.map(item =>
    item.id === p1.id
      ? {
          ...item,
          deployed: true,
          reserve: false,
          hp: 4,
          position: base.grid[0]!,
        }
      : item.id === p2.id
        ? {
            ...item,
            deployed: true,
            reserve: false,
            position: base.grid[base.grid.length - 1]!,
          }
        : item,
  ),
  terrain: new Map(),
  whirlwinds: [],
  selectionStack: [],
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  activation: {
    unitId: p1.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    selectedTargetId: null,
    targetConfirmed: false,
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  matchFinished: false,
});

const runner = new AgentRunner({
  controllers: {
    player1: controller(1),
    player2: controller(2),
  },
  reactions: false,
});
const usePotion = runner.step();
if (
  !usePotion ||
  usePotion.command.type !== 'discardEquipment' ||
  usePotion.command.slug !== 'healing_potion'
) {
  throw new Error(
    `Бот не применил лечебное зелье: ${JSON.stringify(usePotion?.command)}`,
  );
}
let state = useGameStore.getState();
if (state.pendingPotion?.slug !== 'healing_potion') {
  throw new Error('Применение зелья не открыло окно подтверждения');
}
const confirm = runner.step();
if (confirm?.command.type !== 'promptOption') {
  throw new Error('Бот не подтвердил применение зелья');
}
state = useGameStore.getState();
const healed = state.units.find(item => item.id === p1.id)!;
if (state.pendingPotion || healed.hp <= 4) {
  throw new Error('Зелье не восстановило Жизни');
}
if (!healed.equipment.some(item => item.slug === 'healing_potion' && item.discarded)) {
  throw new Error('Использованное зелье не помечено сброшенным');
}

console.log('OK: бот применяет лечебное зелье');
