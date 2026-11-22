/**
 * Self-play-бенчмарк автоподбора: обе стороны собираются autoBuildRoster,
 * затем играют эвристические боты. Проверяет не только валидность ростера,
 * но и то, что он доводит партию до конца и даёт осмысленный результат.
 *
 * Запуск (нужен API на localhost:3001):
 *   npm run roster:bench -- --games 10 --seed 1
 *   npm run roster:bench -- --games 6 --vary --points 300
 */
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import { promptFor } from '../src/agent/prompts';
import type { ControllerConfig } from '../src/agent/types';
import {
  autoBuildRoster,
  type AutoRosterCatalog,
} from '../src/lib/autoRoster';
import { expandUnitsForBattle } from '../src/lib/rosterRules';
import type { RosterSelection } from '../src/lib/rosterRules';
import { SCENARIO_LIST, type ScenarioId } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';
import { useGameStore } from '../src/store/gameStore';
import type { DomainSlug, GodCardInput } from '../src/types/game';
import type {
  DomainDto,
  FactionDto,
  HeroDetailDto,
  HeroSummaryDto,
} from '../src/lib/api';

const args = process.argv.slice(2);
const readStringArg = (name: string, fallback: string): string => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? (args[index + 1] ?? fallback) : fallback;
};
const readArg = (name: string, fallback: number): number => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};
const games = Math.max(1, readArg('games', 10));
const baseSeed = readArg('seed', 1);
const formatPoints = Math.max(50, readArg('points', 300));
const maxSteps = Math.max(200, readArg('max-steps', 6000));
const scenarioOverride = readStringArg('scenario', '');
const hazardOverride = readStringArg('hazard', '');
const vary = args.includes('--vary');
const hard = args.includes('--hard');
const difficulty = hard ? 'hard' : 'normal';
const apiBase = process.env.API_URL ?? 'http://localhost:3001';
const hazardOptions: HazardTerrainChoice[] = [
  'none',
  'flame',
  'swamp',
  'quicksand',
];

const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(apiBase + path);
  if (!response.ok) {
    throw new Error(`${path}: ${response.status}`);
  }
  return response.json() as Promise<T>;
};

const cache = new Map<string, Promise<unknown>>();
const cached = <T>(key: string, load: () => Promise<T>): Promise<T> => {
  const existing = cache.get(key);
  if (existing) return existing as Promise<T>;
  const request = load();
  cache.set(key, request);
  return request;
};

const catalog: AutoRosterCatalog = {
  listDomains: () =>
    cached('domains', () => get<DomainDto[]>('/api/domains')),
  listFactions: domainSlug =>
    cached(`factions:${domainSlug ?? ''}`, () =>
      get<FactionDto[]>(
        `/api/factions${domainSlug ? `?domainSlug=${encodeURIComponent(domainSlug)}` : ''}`,
      ),
    ),
  listHeroes: factionSlug =>
    cached(`heroes:${factionSlug ?? ''}`, () =>
      get<HeroSummaryDto[]>(
        `/api/heroes${factionSlug ? `?factionSlug=${encodeURIComponent(factionSlug)}` : ''}`,
      ),
    ),
  loadHero: slug =>
    cached(`hero:${slug}`, () =>
      get<HeroDetailDto>(`/api/heroes/${encodeURIComponent(slug)}`),
    ),
};

const toGodCards = (selection: RosterSelection): GodCardInput[] =>
  selection.spells.map(spell => ({
    slug: spell.slug,
    name: spell.name,
    faithCost: (spell.faithCost ?? null) as GodCardInput['faithCost'],
    domains: spell.domainSlug
      ? [spell.domainSlug as DomainSlug]
      : [],
    tags: spell.tags ?? [],
    rarity: spell.rarity ?? undefined,
    limit: spell.limit,
    conditionText: spell.conditionText ?? null,
    effectText: spell.effectText ?? null,
    imageUrl: spell.imageUrl ?? null,
  }));

const controller = (seed: number): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty,
  seed,
});

const faithSupply = {
  player1: { torgvar: 8, otraaks: 8, rouna: 8, noktiis: 8 },
  player2: { torgvar: 8, otraaks: 8, rouna: 8, noktiis: 8 },
};

type BenchResult = {
  games: number;
  finished: number;
  failures: number;
  buildFailures: number;
  wins: { player1: number; player2: number; draw: number };
  steps: number;
};

const run = async (): Promise<void> => {
  try {
    await catalog.listDomains();
  } catch (error) {
    console.error(
      `Не удалось загрузить каталог с ${apiBase}. Запустите npm run dev:back.`,
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
    return;
  }

  const result: BenchResult = {
    games,
    finished: 0,
    failures: 0,
    buildFailures: 0,
    wins: { player1: 0, player2: 0, draw: 0 },
    steps: 0,
  };
  const scenarioIds = new Set<string>();

  for (let index = 0; index < games; index += 1) {
    const seed = baseSeed + index * 1009;
    const scenario: ScenarioId = scenarioOverride
      ? (scenarioOverride as ScenarioId)
      : vary
        ? SCENARIO_LIST[index % SCENARIO_LIST.length]!.id
        : 'meetingEngagement';
    const hazard: HazardTerrainChoice =
      (hazardOverride as HazardTerrainChoice) ||
      (vary ? hazardOptions[index % hazardOptions.length]! : 'none');
    const originalRandom = Math.random;
    Math.random = createSeededRandom(seed);
    try {
      const [p1, p2] = await Promise.all([
        autoBuildRoster({
          mode: 'auto',
          formatPoints,
          catalog,
          scenario,
          hazard,
          seed: seed + 1,
        }),
        autoBuildRoster({
          mode: 'auto',
          formatPoints,
          catalog,
          scenario,
          hazard,
          seed: seed + 2,
        }),
      ]);
      if (p1.problems.length > 0 || p2.problems.length > 0) {
        result.buildFailures += 1;
        console.log(
          `Партия ${index + 1}/${games}: автоподбор невалиден — ` +
            `${p1.problems.join(' | ') || p2.problems.join(' | ')}`,
        );
        continue;
      }
      scenarioIds.add(scenario);
      useGameStore
        .getState()
        .startGameWithRosters(
          expandUnitsForBattle(p1.selection),
          expandUnitsForBattle(p2.selection),
          {
            scenario,
            hazard,
            godCards: {
              player1: toGodCards(p1.selection),
              player2: toGodCards(p2.selection),
            },
          },
        );
      useGameStore.setState({
        faithByDomain: faithSupply,
        faithMarkers: { player1: 32, player2: 32 },
        crystals: { player1: 6, player2: 6 },
      });
      const runner = new AgentRunner({
        controllers: {
          player1: controller(seed + 1),
          player2: controller(seed + 2),
        },
        intervalMs: 0,
        reactions: true,
      });
      const outcome = runner.run(maxSteps);
      const state = useGameStore.getState();
      result.steps += outcome.steps;
      if (state.score) result.wins[state.score.winner] += 1;
      const ok =
        outcome.reason === 'finished' &&
        state.matchFinished &&
        Boolean(state.score);
      if (ok) result.finished += 1;
      else result.failures += 1;
      console.log(
        `Партия ${index + 1}/${games}: ${outcome.reason}, шагов ${outcome.steps}, ` +
          `${p1.selection.heroName} vs ${p2.selection.heroName}, ` +
          `${scenario}/${hazard}, счёт ${state.score?.player1 ?? '—'}:${state.score?.player2 ?? '—'}` +
          (ok ? '' : `, prompt ${outcome.lastPromptId ?? '—'}`),
      );
      if (!ok) {
        console.log('Prompt:', JSON.stringify(promptFor(state)));
        console.log('Activation:', JSON.stringify(state.activation));
        console.log(
          'Units:',
          state.units
            .filter(unit => unit.deployed)
            .map(
              unit =>
                `${unit.id}/${unit.name}: hp=${unit.hp} dead=${unit.dead} act=${unit.activated} tm=${unit.timeMarkers}`,
            )
            .join(' | '),
        );
        console.log(
          'Logs:',
          state.logs
            .slice(0, 10)
            .map(entry => entry.text)
            .join(' | '),
        );
      }
    } catch (error) {
      result.failures += 1;
      console.log(
        `Партия ${index + 1}/${games}: ошибка — ${
          error instanceof Error ? error.message : error
        }`,
      );
    } finally {
      Math.random = originalRandom;
    }
  }

  console.log(
    `\nБенчмарк: ${result.finished}/${result.games} партий завершены, ` +
      `ошибок ${result.failures}, невалидных автоподборов ${result.buildFailures}.`,
  );
  console.log(
    `Победы: Игрок 1 — ${result.wins.player1}, Игрок 2 — ${result.wins.player2}, ничьи — ${result.wins.draw}.`,
  );
  console.log(
    `Среднее шагов на партию: ${
      result.games > 0 ? Math.round(result.steps / result.games) : 0
    }; сценариев: ${scenarioIds.size}.`,
  );
  if (result.finished < result.games) process.exitCode = 1;
};

void run().catch(error => {
  console.error(
    'Ошибка бенчмарка:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
