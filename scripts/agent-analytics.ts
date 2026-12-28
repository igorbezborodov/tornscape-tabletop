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
  priceFingerprint,
  pairKey,
  shrinkWinRate,
  type AgentPriors,
  type BattleStats,
  type MatchupPrior,
  type RatePrior,
  type RosterEntryPrior,
  type UnitPrior,
} from '../src/lib/agentPriors';

type JournalUnit = {
  id?: string;
  slug?: string;
  name?: string;
  factionSlug?: string;
  points?: number;
  isLeader?: boolean;
  equipment?: string[];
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
      godCards?: Array<{ slug?: string; name?: string }>;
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

type UnitMeta = {
  name: string;
  faction?: string;
  slug?: string;
  unitId?: string;
};

const ensureUnit = (
  priors: AgentPriors,
  key: string,
  meta?: UnitMeta,
): UnitPrior => {
  const existing = priors.units[key];
  if (existing) {
    if (meta) {
      existing.name = meta.name || existing.name;
      existing.factionSlug = meta.faction ?? existing.factionSlug;
      existing.slug = meta.slug ?? existing.slug;
      existing.unitId = meta.unitId ?? existing.unitId;
    }
    return existing;
  }
  const created: UnitPrior = {
    ...emptyRatePrior(),
    name: meta?.name ?? key,
    factionSlug: meta?.faction ?? null,
    slug: meta?.slug,
    unitId: meta?.unitId,
    points: 0,
    pointsSamples: 0,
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

const ensureRosterEntry = (
  record: Record<string, RosterEntryPrior>,
  key: string,
  meta: { name: string; factionSlug?: string | null; slug?: string },
): RosterEntryPrior => {
  const existing = record[key];
  if (existing) {
    existing.name = meta.name || existing.name;
    existing.factionSlug = meta.factionSlug ?? existing.factionSlug;
    existing.slug = meta.slug ?? existing.slug;
    return existing;
  }
  const created: RosterEntryPrior = {
    ...emptyRatePrior(),
    name: meta.name,
    factionSlug: meta.factionSlug ?? null,
    slug: meta.slug,
  };
  record[key] = created;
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

  // Лидер, Карты Богов и снаряжение: участие и результат партии.
  for (const player of ['player1', 'player2'] as const) {
    const roster = journal.players?.[player];
    if (!roster) continue;
    const won = score.winner === player;
    // Одинаковые бойцы учитываются один раз на армию, в том числе в старых журналах.
    const faction = player === 'player1' ? faction1 : faction2;
    const slugs = [...new Set((roster.units ?? []).flatMap(u =>
      !u.isLeader && u.slug && !u.slug.endsWith('_tail') ? [u.slug] : []))];
    const pairs = priors.unitPairs ??= {};
    for (let i = 0; i < slugs.length; i++) {
      for (let j = 0; j < i; j++) {
        const pair = pairs[pairKey(faction, slugs[i]!, slugs[j]!)] ??= emptyRatePrior();
        pair.battles++;
        if (won) pair.wins++;
      }
    }
    const leader = roster.units?.find(unit => unit.isLeader);
    if (leader?.name) {
      const heroes = (priors.heroes ??= {});
      const key = unitKey(leader.slug ?? leader.name, leader.factionSlug);
      const prior = ensureRosterEntry(heroes, key, {
        name: leader.name,
        factionSlug: leader.factionSlug,
        slug: leader.slug,
      });
      prior.battles += 1;
      if (won) prior.wins += 1;
    }
    const equipment = (priors.equipment ??= {});
    const equipmentSeen = new Set<string>();
    for (const unit of roster.units ?? []) {
      for (const rawName of unit.equipment ?? []) {
        const name = rawName.trim();
        if (!name || equipmentSeen.has(name)) continue;
        equipmentSeen.add(name);
        const prior = ensureRosterEntry(equipment, name, { name });
        prior.battles += 1;
        if (won) prior.wins += 1;
      }
    }
    const spells = (priors.spells ??= {});
    const spellSeen = new Set<string>();
    for (const card of roster.godCards ?? []) {
      const identifier = card.slug ?? card.name;
      if (!identifier || spellSeen.has(identifier)) continue;
      spellSeen.add(identifier);
      const prior = ensureRosterEntry(spells, identifier, {
        name: card.name ?? identifier,
        slug: card.slug,
      });
      prior.battles += 1;
      if (won) prior.wins += 1;
    }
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

  type UnitBattleInfo = {
    player: string;
    faction: string | undefined;
    key: string;
    meta: UnitMeta;
    points?: number;
  };
  const rosterUnits = new Map<string, UnitBattleInfo>();
  const rosterByName = new Map<string, UnitBattleInfo>();
  for (const player of ['player1', 'player2'] as const) {
    for (const unit of journal.players?.[player]?.units ?? []) {
      if (!unit.name) continue;
      const stable = unit.slug ?? unit.id ?? unit.name;
      const key = unitKey(stable, unit.factionSlug);
      const info: UnitBattleInfo = {
        player,
        faction: unit.factionSlug,
        key,
        meta: {
          name: unit.name,
          faction: unit.factionSlug,
          slug: unit.slug,
          unitId: unit.id,
        },
        points:
          typeof unit.points === 'number' ? unit.points : undefined,
      };
      if (!rosterUnits.has(key)) rosterUnits.set(key, info);
      rosterByName.set(`${player}:${unit.name}`, info);
    }
  }

  const eventUnits = new Map<string, UnitBattleInfo>();
  const registerActor = (actor: JournalActor | undefined): string | null => {
    if (!actor?.name || !actor.player) return null;
    const known = rosterByName.get(`${actor.player}:${actor.name}`);
    const key = known?.key ?? unitKey(actor.name, undefined);
    if (!eventUnits.has(key)) {
      eventUnits.set(
        key,
        known ?? {
          player: actor.player,
          faction: undefined,
          key,
          meta: { name: actor.name },
        },
      );
    }
    return key;
  };

  const killTargets = new Set<string>();
  for (const event of events) {
    if (event.type) {
      priors.eventCounts[event.type] =
        (priors.eventCounts[event.type] ?? 0) + 1;
    }
    const actorKey = registerActor(event.actor);
    const targetKey = registerActor(event.target);
    const actorInfo = actorKey ? eventUnits.get(actorKey) : undefined;
    const targetInfo = targetKey ? eventUnits.get(targetKey) : undefined;
    if (event.type === 'attack') {
      const damage =
        typeof event.data?.damage === 'number' ? event.data.damage : 0;
      if (actorKey) {
        ensureUnit(priors, actorKey, actorInfo?.meta).damageDealt += damage;
      }
      if (targetKey) {
        ensureUnit(priors, targetKey, targetInfo?.meta).damageTaken += damage;
      }
      const hpBefore = event.data?.targetHpBefore;
      if (
        actorKey &&
        targetKey &&
        typeof hpBefore === 'number' &&
        damage >= hpBefore &&
        !killTargets.has(targetKey)
      ) {
        ensureUnit(priors, actorKey, actorInfo?.meta).kills += 1;
        ensureUnit(priors, targetKey, targetInfo?.meta).deaths += 1;
        killTargets.add(targetKey);
      }
    } else if (event.type === 'death') {
      if (actorKey && targetKey && !killTargets.has(targetKey)) {
        ensureUnit(priors, actorKey, actorInfo?.meta).kills += 1;
        ensureUnit(priors, targetKey, targetInfo?.meta).deaths += 1;
        killTargets.add(targetKey);
      }
    } else if (event.type === 'action') {
      if (actorKey) ensureUnit(priors, actorKey, actorInfo?.meta).actions += 1;
    } else if (event.type === 'move') {
      if (actorKey) ensureUnit(priors, actorKey, actorInfo?.meta).moves += 1;
    }
  }

  const participating = new Map(rosterUnits);
  for (const [key, value] of eventUnits) {
    if (!participating.has(key)) participating.set(key, value);
  }
  for (const [key, value] of participating) {
    const unit = ensureUnit(priors, key, value.meta);
    unit.battles += 1;
    if (score.winner === value.player) unit.wins += 1;
    if (typeof value.points === 'number' && value.points > 0) {
      unit.points += value.points;
      unit.pointsSamples += 1;
    }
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
  for (const prior of Object.values(priors.unitPairs ?? {})) finalizeRate(prior);
  for (const prior of Object.values(priors.factions)) finalizeRate(prior);
  for (const prior of Object.values(priors.units)) {
    if (prior.pointsSamples > 0) {
      prior.points = prior.points / prior.pointsSamples;
    }
    finalizeRate(prior);
  }
  for (const prior of Object.values(priors.heroes ?? {})) {
    finalizeRate(prior);
  }
  for (const prior of Object.values(priors.spells ?? {})) {
    finalizeRate(prior);
  }
  for (const prior of Object.values(priors.equipment ?? {})) {
    finalizeRate(prior);
  }
  const priceEntries = Object.entries(priors.units)
    .filter(([, prior]) => prior.pointsSamples > 0)
    .map(([key, prior]) => `${key}=${prior.points.toFixed(2)}`)
    .sort();
  priors.catalog = {
    fingerprint:
      priceEntries.length > 0 ? priceFingerprint(priceEntries) : null,
    capturedAt: new Date().toISOString(),
  };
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
