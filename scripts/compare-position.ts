import { cardAudit } from './cardAudit';
import type { AgentCommand } from '../src/agent/types';
import { turningPoints } from './battleTurningPoints';
/** node --import tsx scripts/compare-position.ts <fixture.json> [worker] [--paired] [--isolate] [--fail-on-regression]
 * A fixture lists games and references gzipped {roster, godCards, summary}
 * teams and an array of terrain entries per map. Results use one file per job.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { stableBattleOrder } from '../src/lib/battleOrder';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { AgentRunner } from '../src/agent/runner';
import { useGameStore as store } from '../src/store/gameStore';
import type { ScenarioId } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';
import type { PlayerId } from '../src/types/game';
import type { PositionOptions } from '../src/agent/positionPlan';

type Job = {
  id: string; k: number; n: number; seed: number; scenario: ScenarioId; hazard: HazardTerrainChoice;
  novel: PlayerId; west: PlayerId; attacker: PlayerId; first: PlayerId;
  off?: keyof PositionOptions; teams: string[];
};
const source = process.argv[2]!;
const root = dirname(source);
const inputs: Job[] = JSON.parse(readFileSync(source, 'utf8'));
const other = (p: PlayerId): PlayerId => p === 'player1' ? 'player2' : 'player1';
// Один исходный старт разворачивается в четыре партии. Смена зон
// не меняет атакующего и победителя инициативы второго хода.
const base = process.argv.includes('--paired') ? inputs.flatMap(j => [
  j, { ...j, novel: other(j.novel), id: j.id + '-other' },
  { ...j, west: other(j.west), id: j.id + '-mirror' },
  { ...j, west: other(j.west), novel: other(j.novel), id: j.id + '-both' },
]) : inputs;
const strict = process.argv.includes('--fail-on-regression');
const isolate = strict || process.argv.includes('--isolate');
if (!base.length || (isolate && base.some(j => j.off))) throw Error('Нужны базовые старты без отключённых оценок');
const variants: (keyof PositionOptions)[] = ['leaderGuard', 'support', 'tradeRisk', 'battery', 'fire', 'exchange'];
const jobs = isolate ? base.flatMap(job => [job, ...variants.map(off => ({
  ...job, off, id: off + job.id,
}))]) : base;
if (new Set(jobs.map(j => j.id)).size !== jobs.length) throw Error('Повтор идентификатора боя');
for (const job of jobs) {
  if (!/^[a-z0-9_-]+$/i.test(job.id) || !Number.isInteger(job.k) || job.teams.length !== 2 ||
      job.teams.some(file => !/^[a-z0-9_-]+\.gz$/i.test(file))) throw Error('Некорректная запись боя');
}
const ctrl = { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 42 } as const;

type Pivot = { step: number; turn: number; actor: string; choices: AgentCommand[]; rationale?: string; scores?: (number | undefined)[]; rejected?: string[] };
function fight(job: Job, change?: { pivot: Pivot; rank: number; branchSeed?: number }) {
  const { k, seed, scenario, hazard, novel, west, attacker, first } = job;
  const teams = job.teams.map(file => JSON.parse(gunzipSync(readFileSync(join(root, file))).toString()));
  const terrain = JSON.parse(readFileSync(join(root, 'm' + k + '.json'), 'utf8'));
  let rng = seed;
  Math.random = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296;
  store.getState().startGameWithRosters(stableBattleOrder(teams[0].roster), stableBattleOrder(teams[1].roster),
    { scenario, hazard, godCards: { player1: teams[0].godCards, player2: teams[1].godCards } });
  store.setState({ terrain: new Map(terrain) });
  const men = store.getState().units.filter(u => !u.isItem).map(u => ({
    id: u.id, p: u.player, name: u.name, L: !!u.isLeader, dead: 0,
  }));
  const trace = turningPoints();
  const audit = cardAudit();
  const recordCards = process.argv.includes('--cards') && !change;
  if (recordCards) audit.observe(store.getState());
  const unsubscribe = recordCards ? store.subscribe(audit.observe) : undefined;
  let step = 0, seen = 0, priority = 0;
  let last: Pivot | undefined, pivot: Pivot | undefined;
  let candidate: Pivot | undefined, previous: Pivot | undefined;
  let pending: AgentCommand | undefined, applied = false;
  const observe = (final = false) => {
    const events = trace(store.getState(), final);
    for (const e of events.slice(seen)) {
      if (e.player !== novel || !last || e.turn - last.turn > 1) continue;
      const weight = e.reasons.includes('leader') ? 3 : e.reasons.includes('lead') ? 2 : 1;
      if (weight >= priority) { priority = weight; pivot = last; }
    }
    seen = events.length;
    return events;
  };
  const player = (who: PlayerId): ReturnType<typeof createHeuristicPolicy> => {
    const options = who !== novel ? { legacy: true } :
      job.off ? { [job.off]: false } : {};
    const choose = createHeuristicPolicy(42, undefined, 'hard', 'balanced', options);
    return input => {
      observe();
      step++;
      candidate = undefined;
      const kind = input.prompt.kind;
      if (kind !== 'setupAttacker' && kind !== 'setupZone') {
        if (recordCards) audit.window(input.state, who, kind, input.commands.flatMap(c =>
          c.type === 'promptOption' && c.optionId.startsWith('card:') ? [c.optionId.slice(5)] : []));
        const decision = choose(input);
        if (!decision || who !== novel) return decision;
        const choices = [decision.command, ...(decision.alternatives ?? []).map(a => a.command)];
        if (change && change.pivot.step === step) {
          const command = choices[change.rank - 1];
          if (!command || change.pivot.actor !== (input.state.activation?.unitId ?? '') ||
              change.pivot.turn !== input.state.turn ||
              JSON.stringify(choices.slice(0, 3)) !== JSON.stringify(change.pivot.choices))
            throw Error('Несовпадение решения ' + job.id);
          // Броски до развилки идентичны исходной игре.
          if (change.branchSeed !== undefined) rng = change.branchSeed;
          previous = last;
          pending = command;
          return { ...decision, command };
        }
        if (choices.length >= 3 && (decision.command.type === 'move' ||
            input.prompt.payload?.purpose === 'moveDestination' || decision.command.type === 'selectAction')) {
          candidate = { step, turn: input.state.turn, actor: input.state.activation?.unitId ?? '', choices: choices.slice(0, 3),
            rationale: decision.rationale,
            scores: [decision.score, ...(decision.alternatives ?? []).slice(0, 2).map(a => a.score)],
            rejected: decision.alternatives?.slice(0, 2).map(a => a.reason ?? '') };
        }
        return decision;
      }
      const optionId = kind === 'setupAttacker' ? attacker : who === west ? 'west' : 'east';
      return { promptId: input.prompt.id, command: { type: 'promptOption', optionId }, score: 0, rationale: kind };
    };
  };
  let initial: PlayerId | null = null;
  let actualFirst: PlayerId | null = null;
  let opening: PlayerId | null = null;
  const rerolls: { player: PlayerId; unit: string; turn: number; option: string; spent: number }[] = [];
  const runner = new AgentRunner({
    policies: { player1: player('player1'), player2: player('player2') },
    controllers: { player1: ctrl, player2: ctrl }, reactions: true,
    onDecision: (decision, before) => {
      if (candidate && candidate.choices[0] === decision.command) last = candidate;
      candidate = undefined;
      if (pending) {
        applied = JSON.stringify(pending) === JSON.stringify(decision.command);
        pending = undefined;
      }
      const e = store.getState();
      if (before && decision.command.type === 'promptOption' &&
          /^(spendCrystal|actionReroll|areaRoll):/.test(decision.command.optionId)) {
        const option = decision.command.optionId;
        const stage = before.pendingAttackStage;
        const id = option.startsWith('areaRoll:') ? before.pendingAreaTargets[0]?.targetId :
          option.startsWith('actionReroll:') ? before.pendingActionRoll?.unitId :
          stage?.phase === 'attackerReroll' ? stage.attackerId : stage?.targetId;
        const unit = before.units.find(u => u.id === id);
        if (unit) rerolls.push({ player: unit.player, unit: unit.name, turn: before.turn,
          option, spent: before.crystals[unit.player] - e.crystals[unit.player] });
      }
      // По правилам первый ход открывает атакующий. Первая инициатива на втором ходу.
      if (e.turn === 1 && e.phase === 'activation' && !opening) opening = e.currentPlayer;
      if (e.turn === 2 && e.phase === 'initiative' && e.initiativeWinner && !initial) {
        initial = e.initiativeWinner;
        store.setState({ initiativeWinner: first });
      }
      if (e.turn === 2 && e.phase === 'activation' && !actualFirst) actualFirst = e.currentPlayer;
      for (const m of men) if (!m.dead && e.units.find(u => u.id === m.id)?.dead) m.dead = e.turn;
    },
  });
  const result = (() => {
    try { return runner.run(8000); } finally { unsubscribe?.(); }
  })();
  const end = store.getState();
  const critical = observe(true);
  return { ...job, rerolls, critical, pivot, previous, applied, cards: recordCards ? audit.events : undefined, initial, opening, actualFirst, actualAttacker: end.attacker,
    actualWest: end.deploymentZones.find(z => z.id === 'west')?.player,
    teams: teams.map(t => t.summary), men, reason: result.reason, steps: result.steps, turn: end.turn,
    score: result.finished ? end.score : null };
}

for (const job of jobs) {
  const dest = join(root, job.id + '.json');
  if (existsSync(dest)) continue;
  try { writeFileSync(dest + '.run', process.argv[3] ?? '0', { flag: 'wx' }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue; throw error; }
  const random = Math.random;
  try {
    const result = fight(job);
    if (!result.score || result.actualWest !== job.west || result.actualAttacker !== job.attacker ||
        result.opening !== job.attacker || (result.turn >= 2 && result.actualFirst !== job.first))
      throw Error('Нарушены условия боя ' + job.id);
    writeFileSync(dest, JSON.stringify(result), { flag: 'wx' });
    console.log(job.id, result.reason, result.actualWest, result.actualAttacker, result.actualFirst);
  } finally { Math.random = random; }
}

if (isolate && jobs.every(j => existsSync(join(root, j.id + '.json')))) {
  const points = (id: string) => {
    const g = JSON.parse(readFileSync(join(root, id + '.json'), 'utf8'));
    return g.score.winner === 'draw' ? 0.5 : Number(g.score.winner === g.novel);
  };
  for (const off of variants) {
    const deltas = base.map(j => points(j.id) - points(off + j.id));
    const pointsDelta = deltas.reduce((s, d) => s + d, 0);
    if (pointsDelta < 0 && strict) process.exitCode = 1;
    console.log(off, { better: deltas.filter(d => d > 0).length,
      same: deltas.filter(d => d === 0).length, worse: deltas.filter(d => d < 0).length,
      points: pointsDelta, losses: base.filter((_, i) => deltas[i]! < 0).map(j => j.id) });
  }
} else if (strict) {
  console.error('Сравнение не завершено. Проверьте незавершённые задания.');
  process.exitCode = 2;
}

// Запуск после базовой серии. Каждый повтор начинается с того же сида.
// При расхождении префикса или отказе движка результат не засчитывается.
// --retry-losses --samples=4 сравнивает все три команды при одинаковых
// продолжениях. Для каждого повтора сохраняется также исходная команда.
const samples = Number(process.argv.find(arg => arg.startsWith('--samples='))?.split('=')[1] ?? 1);
if (!Number.isInteger(samples) || samples < 1) throw Error('Неверное количество повторов');
if (process.argv.includes('--retry-losses')) {
  for (const job of base) {
    const file = join(root, job.id + '.json');
    if (!existsSync(file)) throw Error('Сначала завершите базовую серию');
    const original: ReturnType<typeof fight> = JSON.parse(readFileSync(file, 'utf8'));
    if (original.score?.winner !== other(job.novel) || !original.pivot) continue;
    for (let sample = 0; sample < samples; sample++) for (const rank of samples === 1 ? [2, 3] : [1, 2, 3]) {
      const branchSeed = sample === 0 ? undefined : (job.seed ^ Math.imul(sample, 0x9e3779b9)) >>> 0;
      if (!original.pivot.choices[rank - 1]) continue;
      const id = job.id + (samples > 1 ? '-sample' + sample : '') + '-rank' + rank;
      const dest = join(root, id + '.json');
      if (existsSync(dest)) continue;
      try { writeFileSync(dest + '.run', String(process.pid), { flag: 'wx' }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue; throw error; }
      const random = Math.random;
      try {
        // Движок может отвергнуть предложенное перемещение. В этом случае
        // проверяем предыдущую подтверждённую развилку, помечая замену.
        let changed = original.pivot;
        let result = fight({ ...job, id }, { pivot: changed, rank, branchSeed });
        if (samples === 1 && !result.applied && result.previous && result.previous.turn >= changed.turn - 1) {
          changed = result.previous;
          result = fight({ ...job, id }, { pivot: changed, rank, branchSeed });
        }
        if (!result.score || !result.applied || result.actualWest !== job.west ||
            result.actualAttacker !== job.attacker || result.opening !== job.attacker ||
            (result.turn >= 2 && result.actualFirst !== job.first)) throw Error('Не подтверждён повтор ' + id);
        writeFileSync(dest, JSON.stringify({ ...result, changed, rank, sample, branchSeed, originalScore: original.score,
          marginChange: (result.score[job.novel] - result.score[other(job.novel)]) -
            (original.score[job.novel] - original.score[other(job.novel)]),
          earlier: changed.step !== original.pivot.step }), { flag: 'wx' });
        console.log(id, original.score.winner, result.score.winner);
      } catch (error) {
        console.error(id, error);
        process.exitCode = 2;
      } finally { Math.random = random; }
    }
    if (samples > 1) {
      // Не смешиваем неполные серии разных работников.
      const ranks = original.pivot.choices.slice(0, 3).map((_, i) => i + 1);
      const paths = ranks.map(rank => Array.from({ length: samples }, (_, sample) =>
        join(root, job.id + '-sample' + sample + '-rank' + rank + '.json')));
      if (!paths.flat().every(file => existsSync(file))) continue;
      const margins = paths.map((row, i) => row.map((file, sample) => {
        const run = JSON.parse(readFileSync(file, 'utf8'));
        const expected = sample === 0 ? undefined : (job.seed ^ Math.imul(sample, 0x9e3779b9)) >>> 0;
        if (!run.applied || run.sample !== sample || run.rank !== i + 1 || run.branchSeed !== expected ||
            run.changed.step !== original.pivot!.step || run.novel !== job.novel ||
            JSON.stringify(run.changed.choices) !== JSON.stringify(original.pivot!.choices))
          throw Error('Несопоставимые повторы ' + file);
        return run.score[job.novel] - run.score[other(job.novel)];
      }));
      const mean = (v: number[]) => v.reduce((sum, n) => sum + n, 0) / v.length;
      const report = margins.map((row, i) => ({
        rank: i + 1, command: original.pivot!.choices[i], samples,
        meanMargin: mean(row), pairedGain: mean(row) - mean(margins[0]!),
        better: row.filter((v, j) => v > margins[0]![j]!).length,
        worse: row.filter((v, j) => v < margins[0]![j]!).length,
      }));
      writeFileSync(join(root, job.id + '-means-' + samples + '.json'), JSON.stringify(report));
    }
  }
}
