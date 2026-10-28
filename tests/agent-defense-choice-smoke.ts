import { AgentRunner } from '../src/agent/runner';
import type { ControllerConfig } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'defense-melee',
  name: 'Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  name,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: id === 'defender' ? 2 : 0 },
  attackTiles: [melee],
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
    [unit('attacker', 'Атакующий')],
    [unit('defender', 'Защищающийся')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );

const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;
const positions = base.grid.filter(hex =>
  base.grid.some(
    other =>
      other.q !== hex.q &&
      other.r !== hex.r &&
      Math.abs(other.q - hex.q) + Math.abs(other.r - hex.r) <= 2,
  ),
);
const attackerPosition = positions[0]!;
const defenderPosition =
  positions.find(
    hex =>
      Math.abs(hex.q - attackerPosition.q) +
        Math.abs(hex.r - attackerPosition.r) <=
      2,
  ) ?? positions[1]!;

useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  units: base.units.map(item =>
    item.id === attacker.id
      ? { ...item, deployed: true, reserve: false, position: attackerPosition }
      : item.id === defender.id
        ? {
            ...item,
            deployed: true,
            reserve: false,
            position: defenderPosition,
            hp: 3,
          }
        : item,
  ),
  terrain: new Map(),
  whirlwinds: [],
  selectionStack: [],
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  defenseChoice: 'defend',
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: melee.id,
    reachable: [],
    targetIds: [defender.id],
    selectedTargetId: defender.id,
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
const decision = runner.step();
if (
  decision?.command.type !== 'setDefenseChoice' ||
  decision.command.choice !== 'evasion'
) {
  throw new Error(
    `Бот-защитник не выбрал Уклонение: ${JSON.stringify(decision?.command)}`,
  );
}
const state = useGameStore.getState();
if (state.defenseChoice !== 'evasion') {
  throw new Error('Способ Защиты бота не применился');
}
if (
  !state.battleJournal.events.some(
    event =>
      event.type === 'agent_decision' &&
      event.data?.promptKind === 'defenseChoice',
  )
) {
  throw new Error('Решение о способе Защиты не попало в журнал');
}

console.log('OK: бот сам выбирает способ Защиты');
