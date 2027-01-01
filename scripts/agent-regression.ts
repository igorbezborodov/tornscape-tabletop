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
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SCENARIOS, scoreMatch, type ScenarioId } from '../src/lib/scenarios';
import type { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import type {
  AgentDifficulty,
  AgentProfile,
  ControllerConfig,
} from '../src/agent/types';
import { beginSimulation } from './simulationState';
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
// --tournament --pairs 10 --seed 1 --report results.jsonl
// --baseline путь к policy/heuristic.ts из сравниваемой версии (один движок).
// --tournament --factions engeln,krigmark --points 200 --pairs 1
// --factions all проводит круговой турнир всех фракций.
const tournament = args.includes('--tournament');
const factionArg = readStringArg('factions', '');
const points = readArg('points', 200);
if (args.includes('--factions') && (!tournament || !factionArg)) throw new Error('Укажите --tournament --factions all');
const report = readStringArg('report', '');
const baselinePath = readStringArg('baseline', '');
// --mirror меняет армии местами, --reference запускает обе стороны на базовой политике.
const mirror = args.includes('--mirror');
const reference = args.includes('--reference');
if (mirror && (!factionArg || !tournament)) throw Error('--mirror требует турнир фракций');
if (reference && !baselinePath) throw Error('--reference требует --baseline');
const games = tournament ? 2 * Math.max(1, Math.floor(readArg('pairs', 5))) :
  Math.max(1, readArg('games', 20));
const baseSeed = readArg('seed', 1);
const matchupFilter = readStringArg('matchup', '').toLowerCase();
const rosterFilter = readStringArg('roster', '').toLowerCase();
const scenarioFilter = readStringArg('scenario', '') as ScenarioId | '';
if (scenarioFilter && !Object.hasOwn(SCENARIOS, scenarioFilter)) throw new Error('Неизвестный сценарий ' + scenarioFilter);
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
  factions?: [string, string];
  shooters?: number;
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

const real = factionArg ? await import('./tournament-rosters') : undefined;
const run = async (matchup: Matchup, baseline?: typeof createHeuristicPolicy): Promise<MatchupResult> => {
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
    const seed = baseSeed + (tournament ? Math.floor(index / 2) : index) * 1013;
    const restore = beginSimulation(createSeededRandom(seed));
    try {
      const buildRoster = matchup.shooters !== undefined
        ? (tag: string) => tacticalRoster(tag).map((u, i) => i === 0 ? u :
          unit(u.id, u.name, false, i <= matchup.shooters! ? 'ranged' : 'melee')) :
        matchup.roster === 'huge'
          ? hugeRoster
          : matchup.roster === 'big'
            ? bigRoster
            : matchup.roster === 'tactical'
              ? tacticalRoster
              : roster;
      // В паре одинаковы обе армии, карта и стартовый seed. Меняются только политики.
      const armies = real && matchup.factions ? await Promise.all(matchup.factions.map((slug, side) =>
        real.factionRoster(slug, points, seed + side + 1,
          scenarioFilter || 'meetingEngagement',
          (hazardFilter || 'none') as HazardTerrainChoice))) : null;
      if (mirror && index % 2) armies?.reverse();
      Math.random = createSeededRandom(seed);
      useGameStore
        .getState()
        .startGameWithRosters(armies?.[0].roster ?? buildRoster('p1'), armies?.[1].roster ?? buildRoster('p2'), {
          godCards: armies ? { player1: armies[0]!.godCards, player2: armies[1]!.godCards } : undefined,
          scenario: scenarioFilter || 'meetingEngagement',
          hazard:
            (hazardFilter as HazardTerrainChoice) ||
            (matchup.hazard ?? 'none'),
        });
      const aFirst = index % 2 === 0;
      const trace: string[] | null = index === traceGame ? [] : null;
      const bSide = aFirst ? 'player2' : 'player1';
      const leaders = useGameStore.getState().units.filter(u => u.isLeader);
      const initial = useGameStore.getState();
      const performanceByUnit = new Map(initial.units.map(u => [u.id, {
        id: u.id, side: u.player, points: u.points, hp: u.hp, activations: 0,
        damageTaken: 0, enemyDamageDuringActivation: 0, lostAt: 0, lastActor: '', lastAction: '',
        actions: {} as Record<string, number>,
      }]));
      const recent: unknown[] = [];
      const history: { turn: number; vp: number; material: number; recent: unknown[]; casualties: string[] }[] = [];
      const record = (board: ReturnType<typeof useGameStore.getState>) => {
        if (!report) return;
        const score = scoreMatch(board.scenario, board.stats);
        const vp = (score.player1 - score.player2) * (aFirst ? 1 : -1);
        const material = board.units.reduce((sum, u) => u.dead || u.isItem ? sum :
          sum + (u.player === bSide ? -1 : 1) * u.points * u.hp / Math.max(1, u.maxHp), 0);
        const last = history.at(-1);
        if (!last || last.vp !== vp || last.material !== material || last.turn !== board.turn) {
          const casualties = board.units.filter(u => u.dead && !u.isItem).map(u => u.id);
          history.push({ turn: board.turn, vp, material, recent: [...recent], casualties });
        }
      };
      record(useGameStore.getState());
      const start = performance.now();
      const runner = new AgentRunner({
        policies: baseline ? {
          ...(reference ? { [aFirst ? 'player1' : 'player2']: baseline(seed, undefined, 'hard', 'balanced') } : {}),
          [bSide]: baseline(seed, undefined, 'hard', 'balanced') } : undefined,
        controllers: {
          player1: aFirst
            ? controller(matchup.a.difficulty, matchup.a.profile, seed)
            : controller(matchup.b.difficulty, matchup.b.profile, seed),
          player2: aFirst
            ? controller(matchup.b.difficulty, matchup.b.profile, seed)
            : controller(matchup.a.difficulty, matchup.a.profile, seed),
        },
        maxSteps: 5000,
        onDecision: trace || report
          ? (decision, before) => {
              if (report) {
                const after = useGameStore.getState();
                const id = before.activation?.unitId ?? after.activation?.unitId;
                const actor = id ? performanceByUnit.get(id) : undefined;
                if (actor && !before.activation && after.activation) actor.activations++;
                if (actor && decision.command.type === 'selectAction') {
                  const key = decision.command.actionId;
                  actor.actions[key] = (actor.actions[key] ?? 0) + 1;
                }
                if (before.units !== after.units) for (const u of after.units) {
                  const row = performanceByUnit.get(u.id);
                  if (!row) continue;
                  const loss = Math.max(0, row.hp - Math.max(0, u.hp));
                  if (actor && actor.side !== row.side) actor.enemyDamageDuringActivation += loss;
                  row.damageTaken += loss;
                  row.hp = u.hp;
                  if (!row.lostAt && (u.dead || u.hp <= 0)) {
                    row.lostAt = before.turn;
                    row.lastActor = before.pendingAttackStage?.attackerId ?? id ?? '';
                    row.lastAction = before.pendingAttackStage?.ctx.action.name ??
                      before.activation?.selectedActionId ?? decision.command.type;
                  }
                }
                recent.push({ actor: before.activation?.unitId, command: decision.command });
                if (recent.length > 6) recent.shift();
                record(useGameStore.getState());
              }
              if (!trace) return;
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
      if (report) {
        record(state);
        const winner = state.score?.winner;
        const result = !state.matchFinished || !winner ? 'failed' :
          winner === 'draw' ? 'draw' : winner === bSide ? 'loss' : 'win';
        // Наибольшая просадка по ПО, при равенстве — по стоимости оставшихся жизней.
        const swings = history.slice(1).map((point, i) => ({
          ...point, vpDelta: point.vp - history[i]!.vp,
          materialDelta: point.material - history[i]!.material,
        })).filter(p => p.vpDelta < 0 || p.materialDelta < 0)
          .sort((a, b) => a.vpDelta - b.vpDelta || a.materialDelta - b.materialDelta);
        appendFileSync(report, JSON.stringify({
          matchup: matchup.name, scenario: state.scenario, baseline: baselinePath || matchup.b.difficulty,
          armies: armies?.map(a => a.summary), reference, mirror,
          terrain: [...initial.terrain], units: [...performanceByUnit.values()],
          hazard: hazardFilter || matchup.hazard || 'none',
          leaders: leaders.map(u => ({ id: u.id, side: u.player, name: u.name,
            lost: !state.units.some(v => v.id === u.id && v.hp > 0 && !v.dead) })),
          seed, aFirst, result, score: state.score, steps: outcome.steps,
          ms: Math.round(performance.now() - start), reason: outcome.reason,
          ...(result === 'loss' ? { worstSwing: swings[0] ?? null, history } : {}),
        }) + '\n');
      }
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
      if (report) appendFileSync(report, JSON.stringify({
        matchup: matchup.name, seed, aFirst: index % 2 === 0, result: 'failed', error: String(error),
      }) + '\n');
      console.warn(
        `Исключение ${matchup.name} #${index + 1}: seed=${seed}, ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      restore();
    }
  }
  return result;
};

const field: Matchup[] = tournament ? [1, 2, 3].map(shooters => ({
  name: ['assault', 'mixed', 'ranged'][shooters - 1]!, roster: 'tactical', shooters,
  a: { kind: 'bot', difficulty: 'hard', profile: 'balanced' },
  b: { kind: 'bot', difficulty: baselinePath ? 'hard' : 'normal', profile: 'balanced' },
})) : matchups;
if (real) {
  const ids = factionArg === 'all' ? real.factionIds : [...new Set(factionArg.split(',').map(s => s.trim()))];
  if (ids.length < 2 || ids.some(id => !real.factionIds.includes(id))) {
    throw new Error('Выберите минимум две фракции из ' + real.factionIds.join(', '));
  }
  const { a, b } = field[0]!;
  field.length = 0;
  ids.forEach((left, i) => {
    for (const right of ids.slice(i + 1)) {
      field.push({ name: left + ' vs ' + right, a, b, factions: [left, right] });
    }
  });
}
const selected = (
  matchupFilter
    ? field.filter(matchup =>
        matchup.name.toLowerCase().includes(matchupFilter),
      )
    : field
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

if (baselinePath && !tournament) throw new Error('--baseline требует --tournament');
const baseline = baselinePath ? (await import(pathToFileURL(baselinePath).href)).createHeuristicPolicy : undefined;
if (baselinePath && typeof baseline !== 'function') throw new Error('В модуле нет createHeuristicPolicy');
const results: MatchupResult[] = [];
for (const match of selected) {
  const result = await run(match, baseline);
  results.push(result);
  console.log(
    `${result.name}: ${result.aWins} : ${result.bWins} (ничьих ${result.draws}, сбоев ${result.failures}, шагов ${result.steps})`,
  );
}
const failed = results.some(result => result.failures > 0);
if (failed) process.exit(1);

console.log('OK: self-play-регрессия уровней сложности');
