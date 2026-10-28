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

export type AgentPriors = {
  version: 1;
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
  version: 1,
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
});

/** Сжатие винрейта к 0.5: 4 «виртуальные» партии со средним результатом. */
export const shrinkWinRate = (wins: number, battles: number): number =>
  (wins + 2) / (battles + 4);

export const confidenceFor = (battles: number): number =>
  Math.min(1, battles / 20);

/**
 * Приор юнита по имени. Ключи в файле — `фракция:имя`, но поиск по имени
 * остаётся запасным вариантом для журналов без фракции.
 */
export const unitPriorFor = (
  priors: AgentPriors | null | undefined,
  name: string,
  factionSlug?: string | null,
): UnitPrior | null => {
  if (!priors) return null;
  if (factionSlug) {
    const scoped = priors.units[`${factionSlug}:${name}`];
    if (scoped) return scoped;
  }
  return (
    priors.units[name] ??
    Object.entries(priors.units).find(([key]) =>
      key.endsWith(`:${name}`),
    )?.[1] ??
    null
  );
};

export const factionPriorFor = (
  priors: AgentPriors | null | undefined,
  factionSlug: string | null | undefined,
): RatePrior | null => {
  if (!priors || !factionSlug) return null;
  return priors.factions[factionSlug] ?? null;
};

export const unitPriorBonus = (
  prior: UnitPrior | null,
  weight = 10,
): number =>
  prior
    ? (prior.shrunkWinRate - 0.5) * weight * prior.confidence
    : 0;
