/**
 * Self-play-регрессия уровней сложности.
 *
 * Запуск:
 *   npm run agent:regression -- --games 20 --seed 1
 *   npm run agent:regression -- --games 100 --matchup hard
 *
 * Сравнивает эвристические профили на одинаковых сидах. Стороны меняются
 * местами, чтобы первое преимущество не искажало результат.
 */
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import type {
  AgentDifficulty,
  AgentProfile,
  ControllerConfig,
} from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';
import type { HazardTerrainChoice } from '../src/lib/setup';

const args = process.argv.slice(2);
const readArg = (name: string, fallback: number): number => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};
const readStringArg = (name: string, fallback: string): string => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? (args[index + 1] ?? fallback) : fallback;
};
const games = Math.max(1, readArg('games', 20));
const baseSeed = readArg('seed', 1);
const matchupFilter = readStringArg('matchup', '').toLowerCase();
const rosterFilter = readStringArg('roster', '').toLowerCase();
const scenarioFilter = readStringArg('scenario', '');
const hazardFilter = readStringArg('hazard', '');
const traceGame = readArg('trace-game', -1);
const drawDetails = args.includes('--draw-details');

const melee: ActionTile = {
  id: 'regression-melee',
  name: 'Атака ближнего боя',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const ranged: ActionTile = {
  id: 'regression-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  name: string,
  isLeader: boolean,
  kind: 'melee' | 'ranged' = 'melee',
): RosterUnitInput => ({
  id,
  name,
  factionSlug: id.startsWith('p1') ? 'regression-p1' : 'regression-p2',
  size: 'infantry',
  maxHp: kind === 'ranged' ? 8 : 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [kind === 'ranged' ? ranged : melee],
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

/** Ростер с дальней атакой: на нём сложнее уровень проверяется внятнее. */
const tacticalRoster = (tag: string): RosterUnitInput[] => [
  unit(`${tag}-leader`, `Лидер ${tag}`, true),
  unit(`${tag}-soldier-1`, `Боец 1 ${tag}`, false),
  unit(`${tag}-soldier-2`, `Боец 2 ${tag}`, false),
  unit(`${tag}-archer`, `Стрелок ${tag}`, false, 'ranged'),
];

const machineMelee: ActionTile = {
  ...melee,
  id: 'regression-machine-melee',
  name: 'Таран',
  damage: 3,
  pool: { attack: 3, agility: 0, mastery: 0 },
};

/** Большая Миниатюра с Техникой: проверяет след и арки Защиты в игре. */
const machine = (tag: string): RosterUnitInput => ({
  id: `${tag}-machine`,
  name: `Машина ${tag}`,
  factionSlug: `regression-${tag}`,
  size: 'big',
  maxHp: 14,
  movement: 2,
  runMovement: 4,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  technique: true,
  defenseArcs: { front: 3, left: 2, right: 2, rear: 0 },
  attackTiles: [machineMelee],
  points: 150,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
});

const bigRoster = (tag: string): RosterUnitInput[] => [
  machine(tag),
  unit(`${tag}-soldier`, `Боец ${tag}`, false),
];

const hugeMelee: ActionTile = {
  ...machineMelee,
  id: 'regression-huge-melee',
  name: 'Дробилка',
  damage: 3,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

/** Огромная миниатюра и Крупная Пехота: следы на несколько Гексонов. */
const hugeRoster = (tag: string): RosterUnitInput[] => [
  {
    id: `${tag}-colossus`,
    name: `Колосс ${tag}`,
    factionSlug: `regression-${tag}`,
    size: 'huge',
    maxHp: 18,
    movement: 2,
    runMovement: 4,
    canStep: true,
    canRun: true,
    defensePool: { defense: 2, agility: 0 },
    attackTiles: [hugeMelee],
    points: 200,
    isLeader: true,
    keywords: [],
    abilities: [],
    equipment: [],
  },
  {
    ...unit(`${tag}-large`, `Крупный ${tag}`, false),
    size: 'largeInfantry',
    maxHp: 12,
    points: 100,
  },
];

const controller = (
  difficulty: AgentDifficulty,
  profile: AgentProfile,
  seed: number,
): ControllerConfig => ({
  kind: 'bot',
  difficulty,
  profile,
  seed,
});

type BotControllerBase = Omit<
  Extract<ControllerConfig, { kind: 'bot' }>,
  'seed'
>;

type Matchup = {
  name: string;
  a: BotControllerBase;
  b: BotControllerBase;
  roster?: 'duel' | 'tactical' | 'big' | 'huge';
  hazard?: HazardTerrainChoice;
};

type MatchupResult = {
  name: string;
  aWins: number;
  bWins: number;
  draws: number;
  failures: number;
  steps: number;
};

const matchups: Matchup[] = [
  {
    name: 'normal vs easy',
    a: { kind: 'bot', difficulty: 'normal', profile: 'balanced' },
    b: { kind: 'bot', difficulty: 'easy', profile: 'balanced' },
  },
  {
    name: 'hard vs normal',
    a: { kind: 'bot', difficulty: 'hard', profile: 'balanced' },
    b: { kind: 'bot', difficulty: 'normal', profile: 'balanced' },
  },
  {
    name: 'hard vs normal (tactical)',
    roster: 'tactical',
    a: { kind: 'bot', difficulty: 'hard', profile: 'balanced' },
    b: { kind: 'bot', difficulty: 'normal', profile: 'balanced' },
  },
  {
    name: 'hard vs normal (big)',
    roster: 'big',
    a: { kind: 'bot', difficulty: 'hard', profile: 'balanced' },
    b: { kind: 'bot', difficulty: 'normal', profile: 'balanced' },
  },
  {
    name: 'hard vs normal (huge)',
    roster: 'huge',
    hazard: 'swamp',
    a: { kind: 'bot', difficulty: 'hard', profile: 'balanced' },
    b: { kind: 'bot', difficulty: 'normal', profile: 'balanced' },
  },
  {
    name: 'aggressive vs defensive',
    a: { kind: 'bot', difficulty: 'normal', profile: 'aggressive' },
    b: { kind: 'bot', difficulty: 'normal', profile: 'defensive' },
  },
];

const run = (matchup: Matchup): MatchupResult => {
  const result: MatchupResult = {
    name:
      scenarioFilter || hazardFilter
        ? `${matchup.name} [${scenarioFilter || 'meetingEngagement'}${hazardFilter ? `, ${hazardFilter}` : ''}]`
        : matchup.name,
    aWins: 0,
    bWins: 0,
    draws: 0,
    failures: 0,
    steps: 0,
  };
  for (let index = 0; index < games; index += 1) {
    const seed = baseSeed + index * 1013;
    const originalRandom = Math.random;
    Math.random = createSeededRandom(seed);
    try {
      const buildRoster =
        matchup.roster === 'huge'
          ? hugeRoster
          : matchup.roster === 'big'
            ? bigRoster
            : matchup.roster === 'tactical'
              ? tacticalRoster
              : roster;
      useGameStore
        .getState()
        .startGameWithRosters(buildRoster('p1'), buildRoster('p2'), {
          scenario: scenarioFilter || 'meetingEngagement',
          hazard:
            (hazardFilter as HazardTerrainChoice) ||
            (matchup.hazard ?? 'none'),
        });
      const aFirst = index % 2 === 0;
      const trace: string[] | null = index === traceGame ? [] : null;
      const runner = new AgentRunner({
        controllers: {
          player1: aFirst
            ? controller(matchup.a.difficulty, matchup.a.profile, seed)
            : controller(matchup.b.difficulty, matchup.b.profile, seed),
          player2: aFirst
            ? controller(matchup.b.difficulty, matchup.b.profile, seed)
            : controller(matchup.a.difficulty, matchup.a.profile, seed),
        },
        maxSteps: 5000,
        onDecision: trace
          ? (decision, before) => {
              const active = before.activation
                ? before.units.find(
                    unit => unit.id === before.activation?.unitId,
                  )
                : undefined;
              trace.push(
                `${decision.promptId} ${JSON.stringify(decision.command)} | ` +
                  `act=${before.activation?.selectedActionId ?? '-'}/${before.activation?.targetIds.length ?? '-'} ` +
                  `tm=${active?.timeMarkers ?? '-'} actv=${active?.activated ?? '-'}/${active?.reactivations ?? '-'} ` +
                  `sel=${before.selectionStack.length} ` +
                  `stage=${before.pendingAttackStage?.phase ?? '-'} window=${before.godReactionWindow?.title ?? '-'} ` +
                  `ethReact=${before.pendingEtherealReactivation ?? '-'} qReact=${before.pendingReactivation?.unitId ?? '-'}`,
              );
              if (trace.length > 200) trace.shift();
            }
          : undefined,
      });
      const outcome = runner.run(5000);
      result.steps += outcome.steps;
      const state = useGameStore.getState();
      if (trace) {
        console.log(`--- трассировка ${matchup.name} #${index + 1} ---`);
        for (const line of trace.slice(-40)) console.log(line);
        console.log(
          'Состояние:',
          JSON.stringify({
            phase: state.phase,
            turn: state.turn,
            player: state.currentPlayer,
            activation: state.activation
              ? {
                  unitId: state.activation.unitId,
                  actionId: state.activation.selectedActionId,
                  targetIds: state.activation.targetIds,
                  selectedTargetId: state.activation.selectedTargetId,
                  targetConfirmed: state.activation.targetConfirmed,
                }
              : null,
            selectionStack: state.selectionStack.map(request => ({
              kind: request.kind,
              purpose: request.payload?.purpose,
              selectedId: request.selectedId,
              options: request.options.length,
            })),
            pendingAttackStage: state.pendingAttackStage?.phase ?? null,
            pendingAbilityChoice: state.pendingAbilityChoice?.id ?? null,
            godReactionWindow: state.godReactionWindow?.title ?? null,
            godStack: state.godStack.length,
            pendingEtherealReactivation:
              state.pendingEtherealReactivation ?? null,
            pendingReactivation: state.pendingReactivation?.unitId ?? null,
            units: state.units.map(unit => ({
              id: unit.id,
              hp: unit.hp,
              dead: unit.dead,
              activated: unit.activated,
              reactivations: unit.reactivations,
              timeMarkers: unit.timeMarkers,
              position: unit.position,
              statuses: unit.statuses,
            })),
          }),
        );
        console.log(
          'Логи:',
          state.logs
            .slice(0, 12)
            .map(entry => entry.text)
            .join(' | '),
        );
      }
      if (!state.matchFinished || !state.score) {
        result.failures += 1;
        console.warn(
          `Сбой ${matchup.name} #${index + 1}: seed=${seed}, reason=${outcome.reason}, prompt=${outcome.lastPromptId ?? '—'}`,
        );
        continue;
      }
      const aPlayer = aFirst ? 'player1' : 'player2';
      if (state.score.winner === 'draw') {
        result.draws += 1;
        if (drawDetails) {
          console.log(
            `Ничья #${index + 1}: ${state.score.player1}:${state.score.player2}, ` +
              `turn=${state.turn}, portals=${state.stats.player1.portalOccupants}/${state.stats.player2.portalOccupants}, ` +
              `lost=${state.stats.player1.portalMarkersLost}/${state.stats.player2.portalMarkersLost}, ` +
              `crystals=${state.crystals.player1}/${state.crystals.player2}, ` +
              `prisoners=${state.stats.player1.capturedPrisoners}/${state.stats.player2.capturedPrisoners}, ` +
              `alive=${state.units.filter(u=>u.player==='player1'&&u.hp>0&&!u.dead&&u.deployed).length}/${state.units.filter(u=>u.player==='player2'&&u.hp>0&&!u.dead&&u.deployed).length}`,
          );
        }
      }
      else if (state.score.winner === aPlayer) result.aWins += 1;
      else result.bWins += 1;
    } catch (error) {
      result.failures += 1;
      console.warn(
        `Исключение ${matchup.name} #${index + 1}: seed=${seed}, ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      Math.random = originalRandom;
    }
  }
  return result;
};

const selected = (
  matchupFilter
    ? matchups.filter(matchup =>
        matchup.name.toLowerCase().includes(matchupFilter),
      )
    : matchups
).filter(
  matchup =>
    !rosterFilter || (matchup.roster ?? 'duel') === rosterFilter,
);
if (selected.length === 0) {
  console.error(
    'Нет матчапов по фильтру:',
    [matchupFilter, rosterFilter].filter(Boolean).join(' / '),
  );
  process.exit(1);
}

const results = selected.map(run);
for (const result of results) {
  console.log(
    `${result.name}: ${result.aWins} : ${result.bWins} (ничьих ${result.draws}, сбоев ${result.failures}, шагов ${result.steps})`,
  );
}
const failed = results.some(result => result.failures > 0);
if (failed) process.exit(1);

console.log('OK: self-play-регрессия уровней сложности');
