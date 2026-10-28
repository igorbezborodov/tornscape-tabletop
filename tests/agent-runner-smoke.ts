import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import type { ControllerConfig } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'runner-melee',
  name: 'Атака ближнего боя',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  name: string,
  isLeader: boolean,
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
  attackTiles: [melee],
  points: isLeader ? 120 : 80,
  isLeader,
  keywords: [],
  abilities: [],
  equipment: [],
});

const roster = (tag: string): RosterUnitInput[] => [
  unit(`${tag}-leader`, `Лидер ${tag}`, true),
  unit(`${tag}-soldier`, `Боец ${tag}`, false),
];

const controller = (seed: number): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty: 'normal',
  seed,
});

const runGame = (seed: number) => {
  const originalRandom = Math.random;
  Math.random = createSeededRandom(seed);
  try {
    useGameStore
      .getState()
      .startGameWithRosters(roster('p1'), roster('p2'), {
        scenario: 'meetingEngagement',
        hazard: 'none',
      });
    const runner = new AgentRunner({
      controllers: {
        player1: controller(seed + 1),
        player2: controller(seed + 2),
      },
      intervalMs: 0,
    });
    const result = runner.run(3000);
    return { result, state: useGameStore.getState() };
  } finally {
    Math.random = originalRandom;
  }
};

const first = runGame(7);
if (first.result.reason !== 'finished' || !first.state.matchFinished) {
  throw new Error(
    `Бот-против-бота не завершил партию: ${first.result.reason}, ${first.result.lastPromptId ?? '—'}`,
  );
}
if (!first.state.score) {
  throw new Error('После партии ботов нет итогового счёта');
}
const decisions = first.state.battleJournal.events.filter(
  event => event.type === 'agent_decision',
);
if (decisions.length === 0) {
  throw new Error('Решения агента не попали в журнал');
}
if (
  !decisions.every(
    event =>
      typeof event.data?.promptId === 'string' &&
      typeof event.data?.commandType === 'string',
  )
) {
  throw new Error('События решений агента без promptId или команды');
}

const second = runGame(7);
if (
  first.result.steps !== second.result.steps ||
  first.state.score?.player1 !== second.state.score?.player1 ||
  first.state.score?.player2 !== second.state.score?.player2
) {
  throw new Error('Одинаковый сид дал разные результаты партии');
}

console.log(
  `OK: бот-против-бота, ${first.result.steps} шагов, счёт ${first.state.score?.player1}:${first.state.score?.player2}`,
);
