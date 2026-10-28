/**
 * Headless-прогон партий «бот против бота».
 *
 * Запуск:
 *   npm run agent:selfplay -- --games 10 --seed 1
 *
 * Проверяет, что раннер проходит все окна ввода, партия доходит до подсчёта ПО,
 * а в журнале появляются решения агента.
 */
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import type { AgentDecision, ControllerConfig } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import type { ActionTile, GodCardInput, RosterUnitInput } from '../src/types/game';

const args = process.argv.slice(2);
const readArg = (name: string, fallback: number): number => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};
const games = Math.max(1, readArg('games', 10));
const baseSeed = readArg('seed', 1);
const maxSteps = Math.max(100, readArg('max-steps', 4000));
const withGodCards = args.includes('--god-cards');
const easyMode = args.includes('--easy');
const p1Easy = args.includes('--p1-easy');
const p2Easy = args.includes('--p2-easy');
const verbose = args.includes('--verbose');
const noReactions = args.includes('--no-reactions');

const melee: ActionTile = {
  id: 'selfplay-melee',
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

const controller = (
  seed: number,
  difficulty: 'easy' | 'normal' = easyMode ? 'easy' : 'normal',
): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty,
  seed,
});

const testCard = (name: string): GodCardInput => ({
  slug: name,
  name,
  faithCost: 1,
  tags: [],
});

const failures: string[] = [];
let totalSteps = 0;
const wins = { player1: 0, player2: 0, draw: 0 };

for (let index = 0; index < games; index += 1) {
  const seed = baseSeed + index * 1009;
  const originalRandom = Math.random;
  Math.random = createSeededRandom(seed);
  try {
    useGameStore
      .getState()
      .startGameWithRosters(roster('p1'), roster('p2'), {
        scenario: 'meetingEngagement',
        hazard: 'none',
        ...(withGodCards
          ? {
              godCards: {
                player1: [testCard('test-god-p1')],
                player2: [testCard('test-god-p2')],
              },
            }
          : {}),
      });
    const decisionLog: AgentDecision[] = [];
    const runner = new AgentRunner({
      controllers: {
        player1: controller(seed + 1, p1Easy ? 'easy' : 'normal'),
        player2: controller(seed + 2, p2Easy ? 'easy' : 'normal'),
      },
      intervalMs: 0,
      reactions: !noReactions,
      onDecision: decision => {
        decisionLog.push(decision);
        if (verbose && decision.promptId.includes(':player1')) {
          console.log('  ', decision.rationale);
        }
      },
    });
    const result = runner.run(maxSteps);
    const state = useGameStore.getState();
    totalSteps += result.steps;
    const decisionCount = state.battleJournal.events.filter(
      event => event.type === 'agent_decision',
    ).length;
    if (state.score) wins[state.score.winner] += 1;
    const ok =
      result.reason === 'finished' &&
      state.matchFinished &&
      Boolean(state.score) &&
      decisionCount > 0;
    console.log(
      `Партия ${index + 1}/${games}: ${result.reason}, шагов ${result.steps}, ` +
        `решений ${decisionCount}, счёт ${state.score?.player1 ?? '—'}:${state.score?.player2 ?? '—'}` +
        (ok ? '' : `, prompt ${result.lastPromptId ?? '—'}`),
    );
    if (!ok) {
      failures.push(
        `партия ${index + 1}: ${result.reason}, prompt ${result.lastPromptId ?? '—'}`,
      );
      console.log('Prompt:', JSON.stringify(promptFor(useGameStore.getState())));
      console.log(
        'Логи:',
        useGameStore
          .getState()
          .logs.slice(0, 4)
          .map(entry => entry.text)
          .join(' | '),
      );
      console.log(
        'Миниатюры:',
        useGameStore
          .getState()
          .units.filter(unit => unit.player === 'player1')
          .map(
            unit =>
              `${unit.id}: hp=${unit.hp} dead=${unit.dead} deployed=${unit.deployed} act=${unit.activated}/${unit.reactivations}`,
          )
          .join(' | '),
      );
      console.log(
        'Последние решения:',
        decisionLog
          .slice(-8)
          .map(decision => JSON.stringify(decision.command))
          .join(' '),
      );
    }
  } catch (error) {
    failures.push(
      `партия ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    Math.random = originalRandom;
  }
}

console.log(
  `\nПрогон: ${games - failures.length}/${games} партий, всего шагов ${totalSteps}.`,
);
console.log(
  `Победы: Игрок 1 — ${wins.player1}, Игрок 2 — ${wins.player2}, ничьи — ${wins.draw}.`,
);
if (failures.length > 0) {
  console.error(`Ошибки:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('OK: боты завершили все партии без зависаний.');
