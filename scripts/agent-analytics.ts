/**
 * Аналитика сохранённых журналов и построение приоров агента.
 *
 * Читает JSON из папки журналов, поддерживает формат версии 2 (`events`) и
 * старые журналы версии 1 без событий. Пустая или отсутствующая папка — не
 * ошибка: скрипт сообщает об отсутствии данных и завершается с кодом 0.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  confidenceFor,
  emptyAgentPriors,
  emptyBattleStats,
  emptyRatePrior,
  shrinkWinRate,
  type AgentPriors,
  type BattleStats,
  type MatchupPrior,
  type RatePrior,
  type UnitPrior,
} from '../src/lib/agentPriors';

type JournalUnit = {
  name?: string;
  factionSlug?: string;
};

type JournalActor = {
  id?: string;
  name?: string;
  player?: string;
};

type JournalEvent = {
  type?: string;
  actor?: JournalActor;
  target?: JournalActor;
  data?: Record<string, unknown>;
  amount?: number;
};

export type JournalLike = {
  version?: number;
  id?: string;
  scenario?: string;
  hazard?: string;
  players?: Record<
    string,
    {
      units?: JournalUnit[];
    }
  >;
  events?: JournalEvent[];
  score?: {
    player1: number;
    player2: number;
    winner: string;
  } | null;
  finishedAt?: number;
};

export type JournalReadResult = {
  journals: JournalLike[];
  skipped: number;
};

const isJournal = (value: unknown): value is JournalLike => {
  if (!value || typeof value !== 'object') return false;
  const journal = value as JournalLike;
  return (
    (journal.version === 1 || journal.version === 2) &&
    Boolean(journal.players) &&
    Boolean(journal.score)
  );
};

export const readJournals = async (folder: string): Promise<JournalReadResult> => {
  let files: string[];
  try {
    files = await fs.readdir(folder);
  } catch {
    return { journals: [], skipped: 0 };
  }
  const journals: JournalLike[] = [];
  let skipped = 0;
  for (const file of files.filter(name => name.endsWith('.json'))) {
    try {
      const raw = await fs.readFile(path.join(folder, file), 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (isJournal(parsed)) journals.push(parsed);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return { journals, skipped };
};

const factionForPlayer = (journal: JournalLike, player: string): string => {
  const units = journal.players?.[player]?.units ?? [];
  return (
    units.find(unit => Boolean(unit.factionSlug))?.factionSlug ??
    'unknown'
  );
};

const unitKey = (name: string, faction: string | undefined): string =>
  `${faction ?? 'unknown'}:${name}`;

const ensureUnit = (
  priors: AgentPriors,
  key: string,
): UnitPrior => {
  const existing = priors.units[key];
  if (existing) return existing;
  const created: UnitPrior = {
    ...emptyRatePrior(),
    damageDealt: 0,
    damageTaken: 0,
    kills: 0,
    deaths: 0,
    actions: 0,
    moves: 0,
  };
  priors.units[key] = created;
  return created;
};

const ensureFaction = (priors: AgentPriors, faction: string): RatePrior => {
  const existing = priors.factions[faction];
  if (existing) return existing;
  const created = emptyRatePrior();
  priors.factions[faction] = created;
  return created;
};

const ensureBattleStats = (
  record: Record<string, BattleStats>,
  key: string,
): BattleStats => {
  const existing = record[key];
  if (existing) return existing;
  const created = emptyBattleStats();
  record[key] = created;
  return created;
};

const finalizeRate = (prior: RatePrior): void => {
  prior.winRate = prior.battles > 0 ? prior.wins / prior.battles : 0;
  prior.shrunkWinRate = shrinkWinRate(prior.wins, prior.battles);
  prior.confidence = confidenceFor(prior.battles);
};

const processBattle = (priors: AgentPriors, journal: JournalLike): void => {
  const score = journal.score;
  if (!score) return;
  priors.source.battles += 1;
  priors.global.battles += 1;
  if (score.winner === 'player1') priors.global.player1Wins += 1;
  else if (score.winner === 'player2') priors.global.player2Wins += 1;
  else priors.global.draws += 1;

  const scenario = journal.scenario ?? 'unknown';
  const hazard = journal.hazard ?? 'unknown';
  const scenarioStats = ensureBattleStats(priors.scenarios, scenario);
  const hazardStats = ensureBattleStats(priors.hazards, hazard);
  for (const stats of [scenarioStats, hazardStats]) {
    stats.battles += 1;
    if (score.winner === 'player1') stats.player1Wins += 1;
    else if (score.winner === 'player2') stats.player2Wins += 1;
    else stats.draws += 1;
  }

  const faction1 = factionForPlayer(journal, 'player1');
  const faction2 = factionForPlayer(journal, 'player2');
  const factionStats = [
    [faction1, score.winner === 'player1'],
    [faction2, score.winner === 'player2'],
  ] as const;
  for (const [faction, won] of factionStats) {
    const prior = ensureFaction(priors, faction);
    prior.battles += 1;
    if (won) prior.wins += 1;
  }

  const matchupKey = `${faction1} vs ${faction2}`;
  const matchup: MatchupPrior =
    priors.matchups[matchupKey] ?? {
      ...emptyBattleStats(),
      faction1,
      faction2,
    };
  matchup.battles += 1;
  if (score.winner === 'player1') matchup.player1Wins += 1;
  else if (score.winner === 'player2') matchup.player2Wins += 1;
  else matchup.draws += 1;
  priors.matchups[matchupKey] = matchup;

  const events = journal.events ?? [];
  const attackerEvent = events.find(
    event =>
      event.type === 'setup' &&
      event.data?.stage === 'attacker' &&
      typeof event.data?.attacker === 'string',
  );
  const attacker =
    typeof attackerEvent?.data?.attacker === 'string'
      ? attackerEvent.data.attacker
      : null;
  if (attacker === 'player1' || attacker === 'player2') {
    priors.firstPlayer.knownBattles += 1;
    if (score.winner === attacker) priors.firstPlayer.attackerWins += 1;
    else if (score.winner === 'draw') priors.firstPlayer.draws += 1;
    else priors.firstPlayer.defenderWins += 1;
  }

  const rosterUnits = new Map<
    string,
    { player: string; faction: string | undefined }
  >();
  const rosterByName = new Map<
    string,
    { player: string; faction: string | undefined }
  >();
  for (const player of ['player1', 'player2'] as const) {
    for (const unit of journal.players?.[player]?.units ?? []) {
      if (!unit.name) continue;
      const key = unitKey(unit.name, unit.factionSlug);
      if (!rosterUnits.has(key)) {
        rosterUnits.set(key, {
          player,
          faction: unit.factionSlug,
        });
      }
      rosterByName.set(`${player}:${unit.name}`, {
        player,
        faction: unit.factionSlug,
      });
    }
  }

  const eventUnits = new Map<
    string,
    { player: string; faction: string | undefined }
  >();
  const registerActor = (actor: JournalActor | undefined): string | null => {
    if (!actor?.name || !actor.player) return null;
    const info = rosterByName.get(`${actor.player}:${actor.name}`);
    const key = unitKey(actor.name, info?.faction);
    if (!eventUnits.has(key)) {
      eventUnits.set(key, {
        player: actor.player,
        faction: info?.faction,
      });
    }
    return key;
  };

  for (const event of events) {
    if (event.type) {
      priors.eventCounts[event.type] =
        (priors.eventCounts[event.type] ?? 0) + 1;
    }
    const actorKey = registerActor(event.actor);
    const targetKey = registerActor(event.target);
    if (event.type === 'attack') {
      const damage =
        typeof event.data?.damage === 'number' ? event.data.damage : 0;
      if (actorKey) ensureUnit(priors, actorKey).damageDealt += damage;
      if (targetKey) ensureUnit(priors, targetKey).damageTaken += damage;
    } else if (event.type === 'death') {
      if (actorKey) ensureUnit(priors, actorKey).kills += 1;
      if (targetKey) ensureUnit(priors, targetKey).deaths += 1;
    } else if (event.type === 'action') {
      if (actorKey) ensureUnit(priors, actorKey).actions += 1;
    } else if (event.type === 'move') {
      if (actorKey) ensureUnit(priors, actorKey).moves += 1;
    }
  }

  const participating = new Map(rosterUnits);
  for (const [key, value] of eventUnits) {
    if (!participating.has(key)) participating.set(key, value);
  }
  for (const [key, value] of participating) {
    const unit = ensureUnit(priors, key);
    unit.battles += 1;
    if (score.winner === value.player) unit.wins += 1;
  }
};

export const analyzeJournals = (
  journals: JournalLike[],
  folder = '',
): AgentPriors => {
  const priors = emptyAgentPriors();
  priors.generatedAt = new Date().toISOString();
  priors.source.folder = folder;
  for (const journal of journals) {
    processBattle(priors, journal);
  }
  priors.source.legacy = journals.filter(
    journal => !Array.isArray(journal.events) || journal.events.length === 0,
  ).length;
  for (const prior of Object.values(priors.factions)) finalizeRate(prior);
  for (const prior of Object.values(priors.units)) finalizeRate(prior);
  const globalBattles = priors.global.battles;
  priors.global.winRatePlayer1 =
    globalBattles > 0 ? priors.global.player1Wins / globalBattles : 0;
  priors.global.winRatePlayer2 =
    globalBattles > 0 ? priors.global.player2Wins / globalBattles : 0;
  const first = priors.firstPlayer;
  first.attackerWinRate =
    first.knownBattles > 0 ? first.attackerWins / first.knownBattles : 0;
  first.shrunkAttackerWinRate = shrinkWinRate(
    first.attackerWins,
    first.knownBattles,
  );
  return priors;
};

const readArg = (name: string, fallback: string): string => {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  return args[index + 1] ?? fallback;
};

const main = async (): Promise<void> => {
  const folder = path.resolve(readArg('logs', 'logs/battle-journal'));
  const out = path.resolve(readArg('out', 'data/agent-priors.json'));
  const { journals, skipped } = await readJournals(folder);
  if (journals.length === 0) {
    console.log(
      `Журналов не найдено в ${folder}. Аналитика пропущена, ошибки нет.`,
    );
    return;
  }
  const priors = analyzeJournals(journals, folder);
  priors.source.skipped = skipped;
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, `${JSON.stringify(priors, null, 2)}\n`, 'utf8');
  console.log(
    `Проанализировано ${journals.length} журналов (старых без событий: ${priors.source.legacy}, пропущено файлов: ${skipped}).`,
  );
  console.log(`Приоры записаны: ${out}`);
  console.log(
    `Партий: ${priors.global.battles}; Игрок 1 — ${priors.global.player1Wins}, Игрок 2 — ${priors.global.player2Wins}, ничьих — ${priors.global.draws}.`,
  );
};

const isMain = Boolean(
  process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url),
);
if (isMain) {
  void main().catch(error => {
    console.error(
      'Ошибка аналитики:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  });
}
