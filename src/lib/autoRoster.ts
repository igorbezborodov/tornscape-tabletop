import {
  SPELLS_PER_ROSTER,
  addCompanion,
  addEquipment,
  addSpell,
  addUnit,
  assignEquipmentBearer,
  canAddCompanion,
  canAddEquipment,
  canAddSpell,
  canAddUnit,
  createEmptySelection,
  eligibleBearersFor,
  faithDomainsOf,
  selectionPoints,
  selectionProblems,
  selectionSpellCount,
  selectionUnitCount,
  type RosterCompanionOption,
  type RosterEquipmentOption,
  type RosterHeroCard,
  type RosterSelection,
  type RosterSpellOption,
  type RosterUnitOption,
} from './rosterRules';
import type {
  DomainDto,
  FactionDto,
  HeroDetailDto,
  HeroDetailHeroDto,
  HeroSummaryDto,
} from './api';
import type { ScenarioId } from './scenarios';
import { godCardTimingsFor } from './godCardWindowMatrix';
import type { HazardTerrainChoice } from './setup';
import {
  equipmentPriorFor,
  factionPriorFor,
  heroPriorFor,
  priceAdjustedUnitPriorBonus,
  ratePriorBonus,
  spellPriorFor,
  unitPriorFor,
  type AgentPriors,
} from './agentPriors';

export type AutoRosterMode = 'fill' | 'auto';

export type AutoRosterCatalog = {
  listDomains: () => Promise<DomainDto[]>;
  listFactions: (domainSlug?: string) => Promise<FactionDto[]>;
  listHeroes: (factionSlug?: string) => Promise<HeroSummaryDto[]>;
  loadHero: (heroSlug: string) => Promise<HeroDetailDto>;
};

export type AutoRosterOptions = {
  mode: AutoRosterMode;
  formatPoints: number;
  catalog: AutoRosterCatalog;
  /** Текущий ростер: в fill-режиме его лидер, юниты и Карты Богов — замки. */
  base?: RosterSelection;
  /** Ограничить выбор домена/фракции/лидера, если они уже выбраны. */
  domainSlug?: string | null;
  factionSlug?: string | null;
  heroSlug?: string | null;
  scenario?: ScenarioId;
  hazard?: HazardTerrainChoice;
  /** Приоры из прошлых партий, если аналитика уже построена. */
  priors?: AgentPriors;
  /** Сид для воспроизводимого выбора среди равных кандидатов. */
  seed?: number;
};

export type AutoRosterResult = {
  selection: RosterSelection;
  explanation: string[];
  problems: string[];
};

/** Минимальный набор опций, нужный оценке силы ростера. */
export type RosterScoreOptions = Pick<
  AutoRosterOptions,
  'formatPoints' | 'scenario' | 'hazard' | 'priors'
>;

const seededTieBreak = (value: string, seed?: number): number => {
  let hash = (seed ?? 0) >>> 0;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
};

const heroCard = (hero: HeroDetailHeroDto): RosterHeroCard => ({
  cardName: hero.cardName,
  health: hero.health,
  defenseDice: hero.defenseDice,
  agilityDice: hero.agilityDice,
  moveStep: hero.moveStep,
  moveRun: hero.moveRun,
  size: hero.size,
  faith: [...(hero.faith ?? [])],
  actions: [...(hero.actions ?? [])],
  abilities: [...(hero.abilities ?? [])],
  keywords: [...(hero.keywords ?? [])],
});

const selectionForHero = (
  detail: HeroDetailDto,
  formatPoints: number,
  domain: DomainDto | undefined,
  faction: FactionDto | undefined,
): RosterSelection => {
  const hero = detail.hero;
  return {
    ...createEmptySelection(formatPoints),
    domainSlug: domain?.slug ?? hero.domainSlug ?? null,
    domainName: domain?.name ?? null,
    factionSlug: faction?.slug ?? hero.factionSlug,
    factionName: faction?.name ?? hero.factionName,
    heroSlug: hero.slug,
    heroName: hero.name,
    heroPoints: hero.points,
    heroImageUrl: hero.imageUrl,
    heroCardImageUrl: hero.cardImageUrl,
    heroCardBackImageUrl: hero.cardBackImageUrl,
    heroCard: heroCard(hero),
  };
};

const heroSummaryScore = (hero: HeroSummaryDto): number =>
  hero.spellCount * 2 +
  hero.unitCount * 0.8 +
  hero.equipmentCount * 0.3 -
  Math.abs(hero.points - 100) * 0.15;

const unitRole = (
  unit: RosterUnitOption | RosterCompanionOption,
): 'melee' | 'ranged' | 'support' | 'durable' => {
  const actions = unit.actions ?? [];
  if (actions.some(action => action.kind === 'rangedAttack')) return 'ranged';
  if (actions.some(action => action.kind === 'meleeAttack')) return 'melee';
  const text = [
    ...(unit.abilities ?? []).map(ability => `${ability.name} ${ability.text}`),
    ...(unit.keywords ?? []),
  ]
    .join(' ')
    .toLowerCase();
  if (/леч|исцел|поддерж|аур|команд|защит/.test(text)) return 'support';
  if ((unit.health ?? 0) >= 6 || unit.size === 'big' || unit.size === 'huge') {
    return 'durable';
  }
  return 'melee';
};

const unitSituationBonus = (
  unit: RosterUnitOption | RosterCompanionOption,
  options: RosterScoreOptions,
): number => {
  const text = [
    ...(unit.abilities ?? []).map(ability => `${ability.name} ${ability.text}`),
    ...(unit.keywords ?? []),
    ...(unit.actions ?? []).map(action => action.name),
  ]
    .join(' ')
    .toLowerCase();
  let bonus = 0;
  switch (options.scenario) {
    case 'lostRelic':
    case 'rescue':
      if (/шаг|бег|движ|перемещ/.test(text)) bonus += 2;
      if (/взять|предмет|нести|спасти|вынести/.test(text)) bonus += 2;
      break;
    case 'sabotage':
      if (/взять|заряд|предмет|диверс/.test(text)) bonus += 3;
      if (/шаг|бег|движ/.test(text)) bonus += 1;
      break;
    case 'whirlwindHunter':
      if (/эфир|вихр|кристалл|исслед/.test(text)) bonus += 3;
      break;
    case 'portals':
      if (unitRole(unit) === 'ranged') bonus += 1.5;
      if (/движ|шаг|бег|перемещ/.test(text)) bonus += 1;
      break;
    case 'domination':
      if (unit.size === 'big' || unit.size === 'huge') bonus += 2;
      if (unitRole(unit) === 'ranged') bonus += 1;
      break;
    case 'cursedArtifact':
    case 'breakthrough':
      if (/движ|шаг|бег|перемещ|полет|лета/.test(text)) bonus += 2;
      if (unitRole(unit) === 'durable') bonus += 1;
      break;
    case 'bloodAndFlame':
      if (unitRole(unit) === 'melee' || unitRole(unit) === 'ranged') {
        bonus += 1.5;
      }
      break;
    case 'source':
    case 'etherWells':
      if (/эфир|кристалл|колодец|собер/.test(text)) bonus += 2;
      break;
    default:
      break;
  }
  switch (options.hazard) {
    case 'flame':
      if (/огн|пожар|горен|жар|сопротивл/.test(text)) bonus += 2;
      break;
    case 'swamp':
      if (/болот|яд|кислот|сопротивл|выносл/.test(text)) bonus += 2;
      break;
    case 'quicksand':
      if (/песок|зыбуч|движ|перемещ|полет|лета/.test(text)) bonus += 2;
      break;
    case 'none':
    default:
      break;
  }
  return bonus;
};

const unitValue = (
  unit: RosterUnitOption | RosterCompanionOption,
  options: RosterScoreOptions,
): number => {
  const actions = unit.actions ?? [];
  const bestAttack = actions.reduce(
    (best, action) =>
      Math.max(
        best,
        (action.damage ?? 0) * 2 +
          ((action.pool?.attack ?? 0) + (action.pool?.mastery ?? 0)) * 1.2,
      ),
    0,
  );
  const health = unit.health ?? Math.max(2, Math.round(unit.points / 15));
  const ranged = actions.some(action => action.kind === 'rangedAttack') ? 4 : 0;
  const support = unitRole(unit) === 'support' ? 3 : 0;
  const durable = unit.size === 'big' || unit.size === 'huge' ? 3 : 0;
  const prior = unitPriorFor(
    options.priors,
    unit.name,
    undefined,
    'slug' in unit ? unit.slug : undefined,
    'unitId' in unit ? unit.unitId : undefined,
  );
  return (
    health * 0.8 +
    bestAttack +
    ranged +
    support +
    durable +
    unitSituationBonus(unit, options) +
    priceAdjustedUnitPriorBonus(prior, unit.points) *
      (options.priors?.catalog.stale ? 0.5 : 1)
  );
};

const roleCoverage = (selection: RosterSelection): number => {
  const roles = new Set<string>();
  for (const unit of selection.units) roles.add(unitRole(unit));
  for (const companion of selection.companions) roles.add(unitRole(companion));
  return roles.size;
};

const roleCounts = (
  selection: RosterSelection,
): Record<'melee' | 'ranged' | 'support' | 'durable', number> => {
  const counts = { melee: 0, ranged: 0, support: 0, durable: 0 };
  for (const unit of selection.units) {
    counts[unitRole(unit)] += unit.quantity;
  }
  for (const companion of selection.companions) {
    counts[unitRole(companion)] += companion.quantity;
  }
  return counts;
};

/**
 * Баланс состава: для отряда нужен фронт, стрелки, поддержка и что-то
 * живучее. Пустые роли и перекос в одну роль штрафуются, но мягко —
 * иначе отряд жертвует качеством ради формального набора.
 */
const compositionScore = (
  selection: RosterSelection,
  options: RosterScoreOptions,
): number => {
  const total = selectionUnitCount(selection);
  if (total === 0) return 0;
  const counts = roleCounts(selection);
  const targetRanged = total >= 2 ? Math.max(1, Math.round(total * 0.3)) : 0;
  const targetSupport = total >= 4 ? 1 : 0;
  const targetDurable = total >= 3 ? 1 : 0;
  const targetMelee = Math.max(
    1,
    total - targetRanged - targetSupport - targetDurable,
  );
  const targets = {
    melee: targetMelee,
    ranged: targetRanged,
    support: targetSupport,
    durable: targetDurable,
  };
  let score = 0;
  for (const role of ['melee', 'ranged', 'support', 'durable'] as const) {
    const diff = Math.abs(counts[role] - targets[role]);
    score -= diff * 1.2;
    if (targets[role] > 0 && counts[role] > 0) score += 1.5;
  }
  if (total >= 4 && counts.support === 0) score -= 2;
  if (total >= 3 && counts.ranged === 0) score -= 1.5;
  // Сценарии на движение/контроль любят более мобильный отряд.
  if (
    options.scenario === 'portals' ||
    options.scenario === 'rescue' ||
    options.scenario === 'breakthrough' ||
    options.scenario === 'cursedArtifact'
  ) {
    if (counts.ranged > 0) score += 0.5;
  }
  return score;
};

const unitsValue = (
  selection: RosterSelection,
  options: RosterScoreOptions,
): number =>
  selection.units.reduce(
    (sum, unit) => sum + unitValue(unit, options) * unit.quantity,
    0,
  ) +
  selection.companions.reduce(
    (sum, companion) => sum + unitValue(companion, options) * companion.quantity,
    0,
  );

const selectionScore = (
  selection: RosterSelection,
  options: RosterScoreOptions,
): number => {
  const heroPrior = heroPriorFor(
    options.priors,
    selection.heroName ?? '',
    selection.factionSlug,
    selection.heroSlug,
  );
  const staleFactor = options.priors?.catalog.stale ? 0.5 : 1;
  return (
    selectionPoints(selection) * 0.2 +
    unitsValue(selection, options) +
    roleCoverage(selection) * 8 +
    selectionUnitCount(selection) * 3 +
    compositionScore(selection, options) +
    ratePriorBonus(heroPrior, 8) * staleFactor
  );
};

/** Оценка силы готового ростера без полного перебора. */
export const rosterStrengthScore = (
  selection: RosterSelection,
  options: RosterScoreOptions,
): number => selectionScore(selection, options);

const signature = (selection: RosterSelection): string =>
  [
    ...selection.units
      .map(unit => `${unit.slug}:${unit.quantity}`)
      .sort(),
    ...selection.companions
      .map(companion => `c:${companion.slug}:${companion.quantity}`)
      .sort(),
  ].join('|');

type FaithSources = Map<string, number>;

const DOMAIN_ALIAS: Record<string, string> = {
  creation: 'torgvar',
  destruction: 'otraaks',
  life: 'rouna',
  death: 'noktiis',
  torgvar: 'torgvar',
  otraaks: 'otraaks',
  rouna: 'rouna',
  noktiis: 'noktiis',
};

const domainOf = (value: string | null | undefined): string | null => {
  const key = value?.trim().toLowerCase();
  return key ? (DOMAIN_ALIAS[key] ?? null) : null;
};

const addFaithSources = (
  sources: FaithSources,
  faith: string[] | undefined,
  quantity: number,
): void => {
  for (const domain of faithDomainsOf(faith)) {
    sources.set(domain, (sources.get(domain) ?? 0) + quantity);
  }
};

/**
 * Источники Веры в собранном ростере: лидер, юниты и спутники. Карта,
 * требующая домен, которого в отряде нет, почти бесполезна независимо
 * от силы текста.
 */
const faithSourcesOf = (selection: RosterSelection): FaithSources => {
  const sources: FaithSources = new Map();
  addFaithSources(sources, selection.heroCard?.faith, 1);
  for (const unit of selection.units) {
    addFaithSources(sources, unit.faith, unit.quantity);
  }
  for (const companion of selection.companions) {
    addFaithSources(sources, companion.faith, companion.quantity);
  }
  return sources;
};

type FaithRequirement = { domain: string | null; amount: number };

const spellFaithRequirements = (
  spell: RosterSpellOption,
): FaithRequirement[] => {
  const raw = spell.faithCost;
  if (typeof raw === 'number') {
    return [{ domain: domainOf(spell.domainSlug), amount: raw }];
  }
  if (typeof raw === 'string') {
    const amount = Number(raw);
    return Number.isFinite(amount)
      ? [{ domain: domainOf(spell.domainSlug), amount }]
      : [];
  }
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (
      typeof record.domain === 'string' &&
      typeof record.amount === 'number'
    ) {
      return [{ domain: domainOf(record.domain), amount: record.amount }];
    }
    return Object.entries(record)
      .filter((entry): entry is [string, number] =>
        typeof entry[1] === 'number',
      )
      .map(([domain, amount]) => ({
        domain: domainOf(domain),
        amount,
      }));
  }
  return [];
};

const spellFaithValue = (
  spell: RosterSpellOption,
  sources: FaithSources,
): number => {
  const requirements = spellFaithRequirements(spell);
  if (requirements.length === 0) return 0;
  const totalSources = [...sources.values()].reduce(
    (sum, value) => sum + value,
    0,
  );
  let support = Number.POSITIVE_INFINITY;
  let cost = 0;
  for (const requirement of requirements) {
    const available = requirement.domain
      ? (sources.get(requirement.domain) ?? 0)
      : totalSources;
    support = Math.min(support, available);
    cost += requirement.amount;
  }
  if (cost <= 0) return 0;
  // Один источник примерно покрывает 3 очка стоимости за партию.
  const covered = Number.isFinite(support) ? support * 3 : 0;
  const deficit = Math.max(0, cost - covered);
  const missingDomain = Number.isFinite(support) && support === 0 ? 20 : 0;
  return -deficit * 1.5 - missingDomain;
};

const spellValue = (
  spell: RosterSpellOption,
  sources: FaithSources = new Map(),
  priors?: AgentPriors,
): number => {
  const text = `${spell.name} ${spell.effectText ?? ''} ${spell.conditionText ?? ''}`;
  let value = 1;
  if (/леч|исцел|жизн/i.test(text)) value += 3;
  if (/урон|атак|смерт|огн|молни/i.test(text)) value += 2;
  if (/защит|уклон|сниж/i.test(text)) value += 2;
  if (/движ|шаг|бег|перемещ/i.test(text)) value += 1;
  if (spell.rarity === 'legendary') value += 2;
  else if (spell.rarity === 'epic') value += 1.5;
  else if (spell.rarity === 'rare') value += 1;
  const prior = spellPriorFor(priors, spell.name, spell.slug);
  const staleFactor = priors?.catalog.stale ? 0.5 : 1;
  return (
    value +
    spellFaithValue(spell, sources) +
    ratePriorBonus(prior, 6) * staleFactor
  );
};

const equipmentValue = (
  item: RosterEquipmentOption,
  priors?: AgentPriors,
): number => {
  const text = `${item.name} ${item.effectText ?? ''}`;
  let value = Math.max(0.5, item.points * 0.08);
  if (/защит|кубик\S*\s*Защиты/i.test(text)) value += 2;
  if (/жизн|леч|исцел/i.test(text)) value += 2;
  if (/атак|урон|кубик\S*\s*Атаки/i.test(text)) value += 2;
  if (/движ|шаг|бег/i.test(text)) value += 1;
  const prior = equipmentPriorFor(priors, item.name);
  const staleFactor = priors?.catalog.stale ? 0.5 : 1;
  return value + ratePriorBonus(prior, 6) * staleFactor;
};

const heroDetailScore = (
  detail: HeroDetailDto,
  options: RosterScoreOptions,
): number => {
  const affordable = detail.units.filter(
    unit => detail.hero.points + unit.points <= options.formatPoints,
  );
  const quality = affordable
    .map(unit => unitValue(unit, options) / Math.max(1, unit.points))
    .sort((a, b) => b - a)
    .slice(0, 3);
  const unitQuality =
    quality.length > 0
      ? (quality.reduce((sum, value) => sum + value, 0) / quality.length) * 25
      : 0;
  const roles = new Set(affordable.map(unit => unitRole(unit))).size;
  const spellBonus = Math.min(10, detail.spells.length) * 0.4;
  const equipmentBonus = Math.min(2, detail.equipment.length) * 0.5;
  const factionPrior = factionPriorFor(
    options.priors,
    detail.hero.factionSlug,
  );
  const factionBonus = factionPrior
    ? (factionPrior.shrunkWinRate - 0.5) *
      10 *
      factionPrior.confidence
    : 0;
  const heroPrior = heroPriorFor(
    options.priors,
    detail.hero.name,
    detail.hero.factionSlug,
    detail.hero.slug,
  );
  const staleFactor = options.priors?.catalog.stale ? 0.5 : 1;
  return (
    heroSummaryScore(detail.hero) +
    unitQuality +
    roles * 4 +
    spellBonus +
    equipmentBonus +
    factionBonus * staleFactor +
    ratePriorBonus(heroPrior, 8) * staleFactor
  );
};

const bestHeroInFaction = async (
  faction: FactionDto,
  options: AutoRosterOptions,
): Promise<{ detail: HeroDetailDto; score: number } | null> => {
  const heroes = await options.catalog.listHeroes(faction.slug);
  if (heroes.length === 0) return null;
  const ranked = await Promise.all(
    heroes.map(async summary => {
      const detail = await options.catalog.loadHero(summary.slug);
      return { detail, score: heroDetailScore(detail, options) };
    }),
  );
  return (
    ranked.sort(
      (a, b) =>
        b.score - a.score ||
        a.detail.hero.slug.localeCompare(b.detail.hero.slug),
    )[0] ?? null
  );
};

const chooseHero = async (
  options: AutoRosterOptions,
): Promise<{
  detail: HeroDetailDto;
  domain: DomainDto | undefined;
  faction: FactionDto | undefined;
}> => {
  const domains = await options.catalog.listDomains();
  const heroSlug = options.heroSlug ?? options.base?.heroSlug ?? null;
  if (heroSlug) {
    const detail = await options.catalog.loadHero(heroSlug);
    const domain =
      domains.find(item => item.slug === detail.hero.domainSlug) ??
      domains.find(item => item.slug === options.domainSlug) ??
      domains[0];
    const factions = await options.catalog.listFactions(domain?.slug);
    const faction =
      factions.find(item => item.slug === detail.hero.factionSlug) ??
      factions.find(item => item.slug === options.factionSlug) ??
      factions[0];
    return { detail, domain, faction };
  }

  const lockedFactionSlug =
    options.factionSlug ?? options.base?.factionSlug ?? null;
  let domain =
    domains.find(
      item =>
        item.slug ===
        (options.domainSlug ?? options.base?.domainSlug),
    ) ?? null;

  // Фракция могла быть выбрана без домена: берём домен из её карточки.
  if (!domain && lockedFactionSlug) {
    const allFactions = await options.catalog.listFactions();
    const locked = allFactions.find(
      item => item.slug === lockedFactionSlug,
    );
    if (locked?.domainSlug) {
      domain =
        domains.find(item => item.slug === locked.domainSlug) ?? null;
    }
  }

  if (!domain) {
    // Полностью автоматический режим: сначала выбираем домен по лучшему
    // доступному лидеру, не загружая все карточки.
    const rankedDomains = await Promise.all(
      domains.map(async item => {
        const list = await options.catalog.listFactions(item.slug);
        let best = Number.NEGATIVE_INFINITY;
        for (const faction of list) {
          const heroes = await options.catalog.listHeroes(faction.slug);
          for (const hero of heroes) {
            best = Math.max(best, heroSummaryScore(hero));
          }
        }
        return { domain: item, score: best };
      }),
    );
    domain =
      rankedDomains.sort(
        (a, b) =>
          b.score - a.score ||
          a.domain.slug.localeCompare(b.domain.slug),
      )[0]?.domain ?? domains[0] ?? null;
  }
  if (!domain) throw new Error('Каталог не вернул ни одного домена.');

  const factions = await options.catalog.listFactions(domain.slug);
  const lockedFaction = factions.find(
    item => item.slug === lockedFactionSlug,
  );
  if (lockedFaction) {
    const best = await bestHeroInFaction(lockedFaction, options);
    if (!best) {
      throw new Error(`У фракции «${lockedFaction.name}» нет лидеров.`);
    }
    return { detail: best.detail, domain, faction: lockedFaction };
  }

  const rankedFactions = (
    await Promise.all(
      factions.map(async faction => ({
        faction,
        best: await bestHeroInFaction(faction, options),
      })),
    )
  ).filter(
    (entry): entry is { faction: FactionDto; best: { detail: HeroDetailDto; score: number } } =>
      Boolean(entry.best),
  );
  if (rankedFactions.length === 0) {
    throw new Error(`У домена «${domain.name}» нет фракций с лидерами.`);
  }
  rankedFactions.sort(
    (a, b) =>
      b.best.score - a.best.score ||
      a.faction.slug.localeCompare(b.faction.slug),
  );
  const chosen = rankedFactions[0]!;
  return {
    detail: chosen.best.detail,
    domain,
    faction: chosen.faction,
  };
};

const fillUnits = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  options: AutoRosterOptions,
): RosterSelection => {
  const candidates: RosterUnitOption[] = detail.units.map(unit => ({
    ...unit,
    actions: unit.actions ?? [],
    abilities: unit.abilities ?? [],
    keywords: unit.keywords ?? [],
  }));
  const companions: RosterCompanionOption[] = detail.companions.map(companion => ({
    ...companion,
    actions: companion.actions ?? [],
    abilities: companion.abilities ?? [],
    keywords: companion.keywords ?? [],
  }));

  // При дополнении сначала ищем состав, где можно выдать всё выбранное снаряжение.
  const pending = selection.equipment.filter(item => item.bearers.length < item.quantity);
  const missingBearers = (state: RosterSelection) =>
    pending.reduce(
      (sum, item) => sum + Math.max(0, item.quantity - eligibleBearersFor(state, item).length),
      0,
    );
  let beam: RosterSelection[] = [selection];
  let best = selection;
  let bestMissing = missingBearers(selection);
  let bestScore = selectionUnitCount(selection) > 0 ? selectionScore(selection, options) : -Infinity;

  for (let depth = 0; depth < 24; depth += 1) {
    const next = new Map<string, RosterSelection>();
    for (const state of beam) {
      for (const unit of candidates) {
        if (!canAddUnit(state, unit).allowed) continue;
        const added = addUnit(state, unit);
        next.set(signature(added), added);
      }
      for (const companion of companions) {
        if (!canAddCompanion(state, companion).allowed) continue;
        const added = addCompanion(state, companion);
        next.set(signature(added), added);
      }
    }
    if (next.size === 0) break;
    const ranked = [...next].map(([key, state]) => ({
      key,
      state,
      missing: missingBearers(state),
      score: selectionScore(state, options),
      tie: seededTieBreak(key, options.seed),
    })).sort((a, b) =>
      a.missing - b.missing || b.score - a.score || a.tie - b.tie || a.key.localeCompare(b.key),
    ).slice(0, 48);
    beam = ranked.map(entry => entry.state);
    for (const { state, score, missing } of ranked) {
      if (
        selectionUnitCount(state) > 0 &&
        (missing < bestMissing || (missing === bestMissing && score > bestScore))
      ) {
        best = state;
        bestScore = score;
        bestMissing = missing;
      }
    }
  }

  if (selectionUnitCount(best) === 0) {
    const cheapest = [...candidates].sort(
      (a, b) => a.points - b.points || a.slug.localeCompare(b.slug),
    )[0];
    if (cheapest && canAddUnit(best, cheapest).allowed) {
      best = addUnit(best, cheapest);
    }
  }
  return best;
};

/** Крупная группа окна карты: колода должна покрывать разные моменты. */
const spellWindowGroup = (spell: RosterSpellOption): string => {
  const timings = godCardTimingsFor({
    conditionText: spell.conditionText ?? '',
  });
  if (timings.some(timing => timing.startsWith('turn'))) return 'turn';
  if (
    timings.some(
      timing =>
        timing === 'unlife' ||
        timing === 'allyDeath' ||
        timing === 'attackDamageStep',
    )
  ) {
    return 'death';
  }
  if (timings.some(timing => timing.includes('Activation'))) {
    return 'activation';
  }
  if (
    timings.some(timing =>
      [
        'beforeAttackRoll',
        'afterAttackRoll',
        'beforeDefenseRoll',
        'afterDefenseRoll',
      ].includes(timing),
    )
  ) {
    return 'combat';
  }
  if (
    timings.some(timing =>
      ['actionRoll', 'actionRollAfter', 'allyRoll'].includes(timing),
    )
  ) {
    return 'roll';
  }
  if (timings.includes('moveEnd')) return 'move';
  return 'other';
};

const fillSpells = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  priors?: AgentPriors,
): RosterSelection => {
  let next = selection;
  const sources = faithSourcesOf(selection);
  const candidates = [...detail.spells];
  // Жадно добираем колоду, но с бонусом за ещё не покрытые окна:
  // десять карт одного типа хуже, чем боевая, защитная и рубежная основа.
  while (selectionSpellCount(next) < SPELLS_PER_ROSTER) {
    const covered = new Set(next.spells.map(spellWindowGroup));
    let best: RosterSpellOption | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const spell of candidates) {
      if (!canAddSpell(next, spell).allowed) continue;
      const group = spellWindowGroup(spell);
      const score =
        spellValue(spell, sources, priors) +
        (covered.has(group) ? 0 : 2.4) +
        (spell.weight ?? 0) * 0.01;
      if (
        score > bestScore ||
        (score === bestScore &&
          best &&
          spell.slug.localeCompare(best.slug) < 0)
      ) {
        best = spell;
        bestScore = score;
      }
    }
    if (!best) break;
    next = addSpell(next, best);
  }
  return next;
};

/**
 * Добирает Карты Богов до обязательных десяти, сохраняя уже выбранные.
 * Нужен импорту armybuilder: официальный конструктор не хранит колоду Богов.
 */
export const completeSpellDeck = (
  selection: RosterSelection,
  detail: HeroDetailDto,
): RosterSelection => fillSpells(selection, detail);

/** Кому снаряжение полезнее по роли, а не просто первому подходящему. */
const equipmentBearerFit = (
  bearer: { slug: string; kind: 'hero' | 'unit' | 'companion' },
  item: RosterEquipmentOption,
  selection: RosterSelection,
): number => {
  const text = `${item.name} ${item.effectText ?? ''}`.toLowerCase();
  const unit =
    selection.units.find(entry => bearer.slug === `unit:${entry.slug}`) ??
    selection.companions.find(entry => bearer.slug === `companion:${entry.slug}`);
  const heroRole = () => {
    const actions = selection.heroCard?.actions ?? [];
    if (actions.some(action => action.kind === 'rangedAttack')) return 'ranged';
    return 'melee';
  };
  const role = unit ? unitRole(unit) : heroRole();
  let score = 0;
  if (/защит|жизн|леч|исцел/.test(text)) {
    if (role === 'durable') score += 3;
    if (role === 'support') score += 2;
  }
  if (/атак|урон/.test(text)) {
    if (role === 'melee' || role === 'ranged') score += 2.5;
  }
  if (/движ|шаг|бег|перемещ/.test(text)) {
    if (role === 'ranged' || role === 'support') score += 1.5;
  }
  return score + (unit?.health ?? 10) * 0.01;
};

const fillEquipment = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  priors?: AgentPriors,
): RosterSelection => {
  const rankedBearers = (state: RosterSelection, item: RosterEquipmentOption) =>
    eligibleBearersFor(state, item).sort(
      (a, b) =>
        equipmentBearerFit(b, item, state) - equipmentBearerFit(a, item, state) ||
        a.slug.localeCompare(b.slug),
    );
  const equipment = selection.equipment.map(item => {
    const count = item.quantity - item.bearers.length;
    if (count <= 0) return item;
    const extra = rankedBearers(selection, item)
      .filter(candidate => !item.bearers.some(b => b.slug === candidate.slug))
      .slice(0, count);
    return { ...item, bearers: [...item.bearers, ...extra] };
  });
  let next = { ...selection, equipment };
  const candidates = [...detail.equipment].sort(
    (a, b) =>
      equipmentValue(b, priors) - equipmentValue(a, priors) ||
      b.points - a.points ||
      a.slug.localeCompare(b.slug),
  );
  for (const item of candidates) {
    if (!canAddEquipment(next, item).allowed) continue;
    if (next.equipment.some(entry => entry.slug === item.slug)) continue;
    const bearer = rankedBearers(next, item)[0];
    if (!bearer) continue;
    const added = addEquipment(next, item);
    next = assignEquipmentBearer(added, item.slug, bearer.slug);
  }
  return next;
};

type HeroChoice = Awaited<ReturnType<typeof chooseHero>>;

type RankedHero = {
  detail: HeroDetailDto;
  score: number;
  faction: FactionDto;
};

const rankHeroes = async (
  summaries: HeroSummaryDto[],
  faction: FactionDto,
  options: AutoRosterOptions,
): Promise<RankedHero[]> =>
  Promise.all(
    summaries.map(async summary => {
      const detail = await options.catalog.loadHero(summary.slug);
      return {
        detail,
        score: heroDetailScore(detail, options),
        faction,
      };
    }),
  );

const sortRankedHeroes = (
  ranked: RankedHero[],
  options: AutoRosterOptions,
): RankedHero[] =>
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      seededTieBreak(a.detail.hero.slug, options.seed) -
        seededTieBreak(b.detail.hero.slug, options.seed) ||
      a.detail.hero.slug.localeCompare(b.detail.hero.slug),
  );

/**
 * Top-N лидеров. Без явно выбранной фракции рассматриваются все фракции
 * домена: сильная карточка лидера не всегда даёт лучший полный отряд.
 */
const chooseHeroCandidates = async (
  options: AutoRosterOptions,
  limit = 3,
): Promise<HeroChoice[]> => {
  const first = await chooseHero(options);
  const lockedHero = options.heroSlug ?? options.base?.heroSlug;
  if (lockedHero || !first.faction) return [first];

  const lockedFactionSlug =
    options.factionSlug ?? options.base?.factionSlug ?? null;
  if (lockedFactionSlug) {
    const summaries = await options.catalog.listHeroes(first.faction.slug);
    if (summaries.length <= 1) return [first];
    const ranked = sortRankedHeroes(
      await rankHeroes(summaries, first.faction, options),
      options,
    );
    return ranked.slice(0, Math.max(1, limit)).map(entry => ({
      detail: entry.detail,
      domain: first.domain,
      faction: entry.faction,
    }));
  }

  if (first.domain) {
    const factions = await options.catalog.listFactions(first.domain.slug);
    const perFaction = await Promise.all(
      factions.map(async faction => {
        const summaries = await options.catalog.listHeroes(faction.slug);
        if (summaries.length === 0) return [];
        return rankHeroes(summaries, faction, options);
      }),
    );
    const ranked = sortRankedHeroes(perFaction.flat(), options);
    if (ranked.length > 0) {
      return ranked.slice(0, Math.max(1, limit)).map(entry => ({
        detail: entry.detail,
        domain: first.domain,
        faction: entry.faction,
      }));
    }
  }

  const summaries = await options.catalog.listHeroes(first.faction.slug);
  if (summaries.length <= 1) return [first];
  const ranked = sortRankedHeroes(
    await rankHeroes(summaries, first.faction, options),
    options,
  );
  return ranked.slice(0, Math.max(1, limit)).map(entry => ({
    detail: entry.detail,
    domain: first.domain,
    faction: entry.faction,
  }));
};

/**
 * Автоподбор ростера.
 *
 * `fill` сохраняет лидера и уже выбранные элементы, добирая остальное.
 * `auto` собирает с нуля. Отдельные фильтры без base нужны для аудита каталога.
 */
export const autoBuildRoster = async (
  options: AutoRosterOptions,
): Promise<AutoRosterResult> => {
  const formatPoints = Math.max(50, options.formatPoints);
  const base = options.mode === 'fill' ? options.base : undefined;
  const fillOptions = {
    ...options,
    formatPoints,
    base,
    domainSlug: options.base ? base?.domainSlug : options.domainSlug,
    factionSlug: options.base ? base?.factionSlug : options.factionSlug,
    heroSlug: options.base ? base?.heroSlug : options.heroSlug,
  };
  const candidates = await chooseHeroCandidates(fillOptions);
  let best:
    | { selection: RosterSelection; problems: string[]; score: number }
    | null = null;
  for (const chosen of candidates) {
    const fresh = selectionForHero(chosen.detail, formatPoints, chosen.domain, chosen.faction);
    if (
      (base?.domainSlug && base.domainSlug !== fresh.domainSlug) ||
      (base?.factionSlug && base.factionSlug !== fresh.factionSlug) ||
      (base?.heroSlug && base.heroSlug !== fresh.heroSlug)
    ) continue;
    if (base && !base.heroSlug && (
      base.units.length || base.companions.length || base.spells.length || base.equipment.length
    )) {
      throw new Error('Для дополнения выбранных карт укажите их лидера.');
    }
    let selection = base?.heroSlug
      ? {
          ...base,
          formatPoints,
          domainSlug: fresh.domainSlug,
          domainName: fresh.domainName,
          factionSlug: fresh.factionSlug,
          factionName: fresh.factionName,
          heroCard: base.heroCard ?? fresh.heroCard,
        }
      : fresh;
    selection = fillUnits(selection, chosen.detail, fillOptions);
    selection = fillSpells(selection, chosen.detail, options.priors);
    selection = fillEquipment(selection, chosen.detail, options.priors);
    const problems = selectionProblems(selection);
    const score = selectionScore(selection, fillOptions) - problems.length * 100;
    const valid = problems.length === 0;
    const bestValid = best?.problems.length === 0;
    if (
      !best ||
      (valid && !bestValid) ||
      (valid === bestValid &&
        (score > best.score ||
          (score === best.score &&
            seededTieBreak(selection.heroSlug ?? '', options.seed) <
              seededTieBreak(best.selection.heroSlug ?? '', options.seed))))
    ) {
      best = { selection, problems, score };
    }
  }
  if (!best) {
    throw new Error('Автоподбор не нашёл ни одного лидера.');
  }
  const selection = best.selection;
  const problems = best.problems;
  const explanation = [
    `Лидер: ${selection.heroName ?? '—'} (${selection.heroPoints} очк.).`,
    `Юниты (${selectionUnitCount(selection)}): ${
      selection.units
        .map(unit => `${unit.name} ×${unit.quantity}`)
        .join(', ') || '—'
    }.`,
    selection.companions.length > 0
      ? `Спутники: ${selection.companions
          .map(companion => `${companion.name} ×${companion.quantity}`)
          .join(', ')}.`
      : 'Спутники не добавлены.',
    `Карты Богов: ${selectionSpellCount(selection)}/${SPELLS_PER_ROSTER}.`,
    selection.equipment.length > 0
      ? `Снаряжение: ${selection.equipment
          .map(item => item.name)
          .join(', ')}.`
      : 'Снаряжение не добавлено.',
    `Бюджет: ${selectionPoints(selection)}/${formatPoints} очк., остаток ${
      formatPoints - selectionPoints(selection)
    }.`,
    `Роли: ${[...new Set(selection.units.map(unit => unitRole(unit)))].join(', ') || '—'}.`,
    (() => {
      const counts = roleCounts(selection);
      return `Состав: ближний бой ${counts.melee}, стрелки ${counts.ranged}, поддержка ${counts.support}, живучие ${counts.durable}.`;
    })(),
    (() => {
      const groups = [
        ...new Set(selection.spells.map(spell => spellWindowGroup(spell))),
      ];
      return `Окна колоды: ${groups.join(', ') || '—'}.`;
    })(),
  ];
  if (options.scenario || options.hazard) {
    explanation.push('При выборе ролей учтены сценарий и опасный ландшафт.');
  }
  if (options.priors && options.priors.source.battles > 0) {
    explanation.push(
      `Учтены приоры по ${options.priors.source.battles} прошлым партиям.`,
    );
  }

  return { selection, explanation, problems };
};
