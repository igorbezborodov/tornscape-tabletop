/**
 * Ответ на Встречную Атаку (Защита/Уклонение) выбирает владелец
 * атакующей миниатюры. Игрок, объявивший контратаку, не может менять
 * решение бота-атакующего.
 */
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';
import { AgentRunner } from '../src/agent/runner';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 1 },
  attackTiles: [],
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-reactor', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const reactor = base.units.find(item => item.player === 'player2')!;

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'test-attack',
    reachable: [],
    targetIds: [reactor.id],
    hazardsTriggered: [],
    selectedTargetId: reactor.id,
    counterOptions: [],
    pendingCounters: [{ unitId: reactor.id, tileId: 'test-counter' }],
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  godReactionWindow: null,
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);

// Человек-атакующий меняет свой ответ свободно.
useGameStore.getState().setCounterDefenseChoice('evasion');
if (useGameStore.getState().activation?.counterDefenseChoice !== 'evasion') {
  throw new Error('Человек-атакующий не смог выбрать Уклонение');
}

// Атакующий — бот: контратакующий не должен менять его решение.
useAgentConfigStore.setState({
  controllers: {
    player1: {
      kind: 'bot',
      profile: 'balanced',
      difficulty: 'normal',
      seed: 1,
    },
    player2: { kind: 'human' },
  },
});
useGameStore.getState().setCounterDefenseChoice('defend');
const after = useGameStore.getState();
if (after.activation?.counterDefenseChoice !== 'evasion') {
  throw new Error('Ответ бота-атакующего изменился из чужого интерфейса');
}
if (
  !after.logs.some(entry =>
    /решает владелец атакующей миниатюры/.test(entry.text),
  )
) {
  throw new Error('Нет сообщения о том, кому принадлежит выбор ответа');
}

// Бот-атакующий сам выбирает Уклонение при малом запасе Жизней.
useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === attacker.id
      ? {
          ...item,
          deployed: true,
          reserve: false,
          hp: 3,
          maxHp: 10,
          defensePool: { defense: 1, agility: 1 },
          timeMarkers: 2,
        }
      : { ...item, deployed: true, reserve: false, hp: 10, maxHp: 10 },
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'test-attack',
    reachable: [],
    targetIds: [reactor.id],
    hazardsTriggered: [],
    selectedTargetId: reactor.id,
    counterOptions: [],
    pendingCounters: [{ unitId: reactor.id, tileId: 'test-counter' }],
    counterDefenseChoice: undefined,
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  godReactionWindow: null,
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);
const runner = new AgentRunner({
  controllers: {
    player1: {
      kind: 'bot',
      profile: 'balanced',
      difficulty: 'normal',
      seed: 1,
    },
    player2: { kind: 'human' },
  },
  maxSteps: 20,
  reactions: false,
});
const decision = runner.step();
const afterRunner = useGameStore.getState();
if (
  afterRunner.activation?.counterDefenseChoice !== 'evasion' ||
  !decision
) {
  throw new Error(
    `Бот-атакующий не выбрал Уклонение: ${afterRunner.activation?.counterDefenseChoice}`,
  );
}

useAgentConfigStore.setState({
  controllers: { player1: { kind: 'human' }, player2: { kind: 'human' } },
});

console.log('OK: ответ на Встречную Атаку выбирает атакующий');

