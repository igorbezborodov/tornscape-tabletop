import { AgentRunner } from '../src/agent/runner';
import type { ControllerConfig } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'reaction-melee',
  name: 'Атака ближнего боя',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const defend: ActionTile = {
  id: 'reaction-defend',
  name: 'Защита',
  kind: 'defend',
  timeCost: 0,
  range: 0,
  reaction: true,
  description: '+2 Кубика Защиты до конца Активации.',
  pool: { attack: 0, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  name: string,
  tiles: ActionTile[],
): RosterUnitInput => ({
  id,
  name,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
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
    [unit('p1', 'Атакующий', [melee])],
    [unit('p2', 'Защищающийся', [melee, defend])],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );

const base = useGameStore.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;
const positions = base.grid.filter(hex =>
  base.grid.some(
    other =>
      other.q !== hex.q &&
      other.r !== hex.r &&
      Math.abs(other.q - hex.q) + Math.abs(other.r - hex.r) <= 2,
  ),
);
const p1Position = positions[0]!;
const p2Position =
  positions.find(
    hex =>
      Math.abs(hex.q - p1Position.q) + Math.abs(hex.r - p1Position.r) <= 2,
  ) ?? positions[1]!;

useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: p1.id,
  units: base.units.map(item =>
    item.id === p1.id
      ? { ...item, deployed: true, reserve: false, position: p1Position }
      : item.id === p2.id
        ? { ...item, deployed: true, reserve: false, position: p2Position }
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
    selectedActionId: melee.id,
    reachable: [],
    targetIds: [p2.id],
    selectedTargetId: p2.id,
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
  reactions: true,
});
const decision = runner.step();
if (
  !decision ||
  decision.command.type !== 'declareReaction' ||
  decision.command.reaction !== 'defend' ||
  decision.command.unitId !== p2.id
) {
  throw new Error(
    `Бот-защитник не объявил Защиту: ${JSON.stringify(decision?.command)}`,
  );
}
const state = useGameStore.getState();
const defended = state.units.find(item => item.id === p2.id)!;
if (!defended.activated || defended.defenseBonus < 2) {
  throw new Error('Реакция Защиты не применилась к защищающемуся');
}
if (
  !state.battleJournal.events.some(
    event => event.type === 'agent_decision' && event.data?.promptKind === 'reaction',
  )
) {
  throw new Error('Решение о Реакции не попало в журнал');
}

console.log('OK: бот объявляет Реакцию Защиты перед атакой');
