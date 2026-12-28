/** Машиночитаемые приоры агента, построенные по сохранённым журналам. */
export type BattleStats = {
  battles: number;
  player1Wins: number;
  player2Wins: number;
  draws: number;
};

export type RatePrior = {
  battles: number;
  wins: number;
  /** Сырой винрейт; при малой выборке лучше использовать shrunkWinRate. */
  winRate: number;
  /** Винрейт, сжатый к 0.5; защищает от случайных всплесков. */
  shrunkWinRate: number;
  /** 0…1: насколько выборке можно доверять. */
  confidence: number;
};

export type UnitPrior = RatePrior & {
  name: string;
  factionSlug: string | null;
  slug?: string;
  unitId?: string;
  /** Средняя цена юнита в сыгранных партиях. */
  points: number;
  pointsSamples: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  deaths: number;
  actions: number;
  moves: number;
};

export type MatchupPrior = BattleStats & {
  faction1: string;
  faction2: string;
};

/** Приор лидера, Карты Богов или снаряжения: участие и победы. */
export type RosterEntryPrior = RatePrior & {
  name: string;
  factionSlug?: string | null;
  slug?: string;
};

export type AgentPriors = {
  version: 2;
  generatedAt: string;
  source: {
    folder: string;
    battles: number;
    legacy: number;
    skipped: number;
  };
  global: BattleStats & {
    winRatePlayer1: number;
    winRatePlayer2: number;
  };
  scenarios: Record<string, BattleStats>;
  hazards: Record<string, BattleStats>;
  factions: Record<string, RatePrior>;
  units: Record<string, UnitPrior>;
  unitPairs?: Record<string, RatePrior>;
  /** Если связки взяты из отдельного турнира, сравниваем с фракцией из того же турнира. */
  unitPairSource?: { battles: number; description: string; baseline: Record<string, number> };
  /** Лидеры, Карты Богов и снаряжение; в старых файлах могут отсутствовать. */
  heroes?: Record<string, RosterEntryPrior>;
  spells?: Record<string, RosterEntryPrior>;
  equipment?: Record<string, RosterEntryPrior>;
  matchups: Record<string, MatchupPrior>;
  firstPlayer: {
    knownBattles: number;
    attackerWins: number;
    defenderWins: number;
    draws: number;
    attackerWinRate: number;
    shrunkAttackerWinRate: number;
  };
  eventCounts: Record<string, number>;
  catalog: {
    /** Хеш цен из журналов, по которым построены приоры. */
    fingerprint: string | null;
    capturedAt: string | null;
    /** Сервер выставляет true, если текущие цены каталога отличаются. */
    stale?: boolean;
    currentFingerprint?: string | null;
  };
};

export const emptyBattleStats = (): BattleStats => ({
  battles: 0,
  player1Wins: 0,
  player2Wins: 0,
  draws: 0,
});

export const emptyRatePrior = (): RatePrior => ({
  battles: 0,
  wins: 0,
  winRate: 0,
  shrunkWinRate: 0.5,
  confidence: 0,
});

export const emptyAgentPriors = (): AgentPriors => ({
  version: 2,
  generatedAt: new Date(0).toISOString(),
  source: { folder: '', battles: 0, legacy: 0, skipped: 0 },
  global: {
    ...emptyBattleStats(),
    winRatePlayer1: 0,
    winRatePlayer2: 0,
  },
  scenarios: {},
  hazards: {},
  factions: {},
  units: {},
  unitPairs: {},
  heroes: {},
  spells: {},
  equipment: {},
  matchups: {},
  firstPlayer: {
    knownBattles: 0,
    attackerWins: 0,
    defenderWins: 0,
    draws: 0,
    attackerWinRate: 0,
    shrunkAttackerWinRate: 0.5,
  },
  eventCounts: {},
  catalog: { fingerprint: null, capturedAt: null },
});

export const priceFingerprint = (entries: string[]): string => {
  let hash = 0x811c9dc5;
  for (const char of entries.join('|')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/** Сжатие винрейта к 0.5: 4 «виртуальные» партии со средним результатом. */
export const shrinkWinRate = (wins: number, battles: number): number =>
  (wins + 2) / (battles + 4);

export const confidenceFor = (battles: number): number =>
  Math.min(1, battles / 20);

/**
 * Приор юнита по стабильному slug/unitId или имени. Ключи в файле —
 * `фракция:идентификатор`, но поиск по имени остаётся запасным вариантом.
 */
export const unitPriorFor = (
  priors: AgentPriors | null | undefined,
  name: string,
  factionSlug?: string | null,
  slug?: string | null,
  unitId?: string | null,
): UnitPrior | null => {
  if (!priors) return null;
  const identifiers = [slug, unitId, name].filter(
    (value): value is string => Boolean(value),
  );
  for (const identifier of identifiers) {
    if (factionSlug) {
      const scoped = priors.units[`${factionSlug}:${identifier}`];
      if (scoped) return scoped;
    }
    const direct = priors.units[identifier];
    if (direct) return direct;
    const suffix = Object.entries(priors.units).find(([key]) =>
      key.endsWith(`:${identifier}`),
    )?.[1];
    if (suffix) return suffix;
  }
  return null;
};

export const factionPriorFor = (
  priors: AgentPriors | null | undefined,
  factionSlug: string | null | undefined,
): RatePrior | null => {
  if (!priors || !factionSlug) return null;
  return priors.factions[factionSlug] ?? null;
};

const rosterEntryPriorFor = (
  record: Record<string, RosterEntryPrior> | undefined,
  identifiers: Array<string | null | undefined>,
  factionSlug?: string | null,
): RosterEntryPrior | null => {
  if (!record) return null;
  const values = identifiers.filter(
    (value): value is string => Boolean(value),
  );
  for (const identifier of values) {
    if (factionSlug) {
      const scoped = record[`${factionSlug}:${identifier}`];
      if (scoped) return scoped;
    }
    const direct = record[identifier];
    if (direct) return direct;
    const suffix = Object.entries(record).find(([key]) =>
      key.endsWith(`:${identifier}`),
    )?.[1];
    if (suffix) return suffix;
  }
  return null;
};

export const heroPriorFor = (
  priors: AgentPriors | null | undefined,
  name: string,
  factionSlug?: string | null,
  slug?: string | null,
): RosterEntryPrior | null =>
  rosterEntryPriorFor(priors?.heroes, [slug, name], factionSlug);

export const spellPriorFor = (
  priors: AgentPriors | null | undefined,
  name: string,
  slug?: string | null,
): RosterEntryPrior | null =>
  rosterEntryPriorFor(priors?.spells, [slug, name]);

export const equipmentPriorFor = (
  priors: AgentPriors | null | undefined,
  name: string,
): RosterEntryPrior | null =>
  rosterEntryPriorFor(priors?.equipment, [name]);

/** Бонус к оценке по винрейту записи ростера (лидер, карта, снаряжение). */
export const ratePriorBonus = (
  prior: RatePrior | null,
  weight = 10,
): number =>
  prior
    ? (prior.shrunkWinRate - 0.5) * weight * prior.confidence
    : 0;

export const unitPriorBonus = (
  prior: UnitPrior | null,
  weight = 10,
): number => ratePriorBonus(prior, weight);

/**
 * Бонус с поправкой на ребаланс: если юнит подорожал относительно средней
 * цены из журналов, его старый винрейт даёт меньший бонус.
 */
export const priceAdjustedUnitPriorBonus = (
  prior: UnitPrior | null,
  currentPoints: number,
  weight = 10,
): number => {
  const base = unitPriorBonus(prior, weight);
  if (!prior || base === 0) return base;
  if (prior.points <= 0 || currentPoints <= 0) return base;
  const ratio = prior.points / currentPoints;
  const factor = Math.max(0.5, Math.min(1.5, ratio));
  const stable = ratio >= 0.75 && ratio <= 1.33 ? 1 : 0.5;
  return base * factor * stable;
};

/** Порядок карт в ростере не меняет статистику связки. */
export const pairKey = (faction: string, a: string, b: string) =>
  a < b ? `${faction}:${a}|${b}` : `${faction}:${b}|${a}`;
