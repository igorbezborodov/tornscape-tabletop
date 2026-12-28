/** node --import tsx scripts/compare-position.ts <fixture.json> [worker] [--isolate]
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
const base: Job[] = JSON.parse(readFileSync(source, 'utf8'));
const isolate = process.argv.includes('--isolate');
const variants: (keyof PositionOptions)[] = ['replies', 'retreat', 'sand'];
const jobs = isolate ? base.flatMap(job => [job, ...variants.map(off => ({
  ...job, off, id: off + job.id,
}))]) : base;
if (new Set(jobs.map(j => j.id)).size !== jobs.length) throw Error('Повтор идентификатора боя');
for (const job of jobs) {
  if (!/^[a-z0-9_-]+$/i.test(job.id) || !Number.isInteger(job.k) || job.teams.length !== 2 ||
      job.teams.some(file => !/^[a-z0-9_-]+\.gz$/i.test(file))) throw Error('Некорректная запись боя');
}
const ctrl = { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 42 } as const;

function fight(job: Job) {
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
  const player = (who: PlayerId): ReturnType<typeof createHeuristicPolicy> => {
    const options = who !== novel ? { replies: false, retreat: false, sand: false } :
      job.off ? { [job.off]: false } : {};
    const choose = createHeuristicPolicy(42, undefined, 'hard', 'balanced', options);
    return input => {
      const kind = input.prompt.kind;
      if (kind !== 'setupAttacker' && kind !== 'setupZone') return choose(input);
      const optionId = kind === 'setupAttacker' ? attacker : who === west ? 'west' : 'east';
      return { promptId: input.prompt.id, command: { type: 'promptOption', optionId }, score: 0, rationale: kind };
    };
  };
  let initial: PlayerId | null = null;
  let actualFirst: PlayerId | null = null;
  let opening: PlayerId | null = null;
  const runner = new AgentRunner({
    policies: { player1: player('player1'), player2: player('player2') },
    controllers: { player1: ctrl, player2: ctrl }, reactions: true,
    onDecision: () => {
      const e = store.getState();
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
  const result = runner.run(8000);
  const end = store.getState();
  return { ...job, initial, opening, actualFirst, actualAttacker: end.attacker,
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
    console.log(off, { better: deltas.filter(d => d > 0).length,
      same: deltas.filter(d => d === 0).length, worse: deltas.filter(d => d < 0).length,
      points: deltas.reduce((s, d) => s + d, 0) });
  }
}
