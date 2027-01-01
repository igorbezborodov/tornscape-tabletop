import { missionTrials } from './missionTrials';
import { SCENARIO_LAYOUTS } from './scenarioLayouts';
import { isHexsonMover } from './footprint';
import {
  SPELLS_PER_ROSTER,
  expandUnitsForBattle,
  addCompanion,
  addSpell,
  removeSpell,
  spellQuantityOf,
  addUnit,
  removeUnit,
  removeCompanion,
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
import { createSeededRandom } from '../agent/policy/random';
import type { AgentProfile } from '../agent/types';
import type { ScenarioId } from './scenarios';
import { godCardTimingsFor } from './godCardWindowMatrix';
import type { HazardTerrainChoice } from './setup';
import {
  equipmentPriorFor,
  factionPriorFor,
  heroPriorFor,
  priceAdjustedUnitPriorBonus,
  pairKey,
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
  profile?: AgentProfile;
  scenario?: ScenarioId;
  opponentFaction?: string | null;
  hazard?: HazardTerrainChoice;
  /** Приоры из прошлых партий, если аналитика уже построена. */
  priors?: AgentPriors;
  /** Последние автоматические выборы, от нового к старому. */
  recentHeroSlugs?: readonly string[];
  /** Сид для воспроизводимого выбора среди сильных составов. */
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
  'formatPoints' | 'opponentFaction' | 'scenario' | 'hazard' | 'priors' | 'profile'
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

type SquadCard = RosterUnitOption | RosterCompanionOption;

const campItem = (unit: SquadCard): boolean =>
  Boolean(unit.abilities?.some(ability => /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(ability.name)));

const repairsMachines = (card?: SquadCard | RosterHeroCard | null) =>
  card?.actions?.some(action => /РЕМОНТ МАШИН/i.test(action.name)) ?? false;

// На три лёгкие машины достаточно одного специалиста. Ещё один
// оправдан при 80 очках техники, но не ради единственной дорогой цели.
const repairSupported = (s: RosterSelection, locked?: RosterSelection): boolean => {
  const leader = repairsMachines(s.heroCard);
  if (!leader && !s.units.some(repairsMachines) && !s.companions.some(repairsMachines)) return true;

  let machines = 0;
  let value = 0;
  let repairers = 0;
  let hired = 0;
  let added = false;
  const include = (machine: boolean, repair: boolean, points: number, quantity: number,
    fixed: number, hero = false) => {
    if (machine) {
      machines += quantity;
      value += points * quantity;
    }
    if (!repair) return;
    repairers += quantity;
    // Автоматон и лидер полезны и сами по себе. Учитываем их ремонт
    // при расчёте мест, но не списываем всю цену в расходы поддержки.
    if (!machine && !hero) hired += points * quantity;
    if (quantity > fixed) added = true;
  };
  const machine = (card?: SquadCard | RosterHeroCard | null) =>
    card?.keywords?.some(keyword => keyword.toUpperCase() === 'МАШИНА') ?? false;
  include(machine(s.heroCard), leader, s.heroPoints, 1, locked?.heroSlug === s.heroSlug ? 1 : 0, true);
  for (const group of ['units', 'companions'] as const) {
    for (const card of s[group]) {
      if (campItem(card)) continue;
      const fixed = locked?.[group].find(x => x.slug === card.slug)?.quantity ?? 0;
      include(machine(card), repairsMachines(card), card.points, card.quantity, fixed);
    }
  }
  if (!added) return true;
  const slots = Math.min(machines, Math.max(Math.ceil(machines / 3), 1 + Math.floor(value / 80)));
  return repairers <= slots && hired <= Math.max(5, value / 2);
};

const unitRole = (
  unit: RosterUnitOption | RosterCompanionOption,
): 'melee' | 'ranged' | 'support' | 'durable' => {
  if (campItem(unit)) return 'support';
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
  const mobility = (unit.moveStep ?? 0) * 0.6 + (unit.moveRun ?? 0) * 0.4;
  const protection = (unit.defenseDice ?? 0) + (unit.agilityDice ?? 0) * 0.6;
  let bonus = protection * 0.65 + mobility * 0.25;
  if (options.profile === 'objective') bonus += mobility;
  if (options.profile === 'defensive') bonus += protection * 1.5 + (unit.health ?? 0) * 0.25;
  if (options.profile === 'aggressive') {
    bonus += Math.max(0, ...(unit.actions ?? [])
      .filter(action => action.kind === 'meleeAttack' || action.kind === 'rangedAttack')
      .map(action => ((action.damage ?? 0) + (action.pool?.attack ?? 0)) /
        Math.max(1, action.timeCost ?? 1)));
  }
  if (['lostRelic', 'rescue', 'sabotage', 'portals', 'breakthrough', 'cursedArtifact']
    .includes(options.scenario ?? '')) bonus += mobility * 0.65;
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
  if (campItem(unit)) return 0;
  const actions = unit.actions ?? [];
  const bestAttack = actions.filter(action =>
    action.kind === 'meleeAttack' || action.kind === 'rangedAttack',
  ).reduce(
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

const roleCounts = (selection: RosterSelection) => {
  const counts = { melee: 0, ranged: 0, support: 0, durable: 0 };
  for (const unit of [...selection.units, ...selection.companions]) {
    if (!campItem(unit)) counts[unitRole(unit)] += unit.quantity;
  }
  return counts;
};

/** Походное снаряжение не получает активацию. Его польза зависит от союзников. */
const campItemScore = (selection: RosterSelection): number => {
  const squad = [...selection.units, ...selection.companions];
  const items = squad.filter(campItem);
  if (!items.length) return 0;
  const allies = squad.filter(unit => !campItem(unit));
  const cards = selection.heroCard ? [...allies, selection.heroCard] : allies;
  const generators = cards.reduce((sum, card) => sum + (
    card.abilities?.some(ability => /ГЕНЕРАТОР МОЛНИЙ/i.test(ability.name))
      ? ('quantity' in card ? card.quantity : 1)
      : 0
  ), 0);
  const hasBrugmar = cards.some(card =>
    card.keywords?.some(keyword => /БРУМГАР/i.test(keyword)),
  );
  let score = 0;
  for (const item of items) {
    const condenser = /конденсатор молн/i.test(item.name) ||
      item.abilities?.some(ability => /УДАР МОЛНИИ/i.test(ability.name));
    const supported = condenser
      ? Math.min(generators, item.quantity)
      : hasBrugmar ? item.quantity : 0;
    score += supported * 5 - (item.quantity - supported) * (item.points * 0.2 + 5);
  }
  return score;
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
  const counts = roleCounts(selection);
  const total = counts.melee + counts.ranged + counts.support + counts.durable;
  if (total === 0) return 0;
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
  let score = total * 3;
  for (const role of ['melee', 'ranged', 'support', 'durable'] as const) {
    if (counts[role] > 0) score += 8;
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

// Второй Гомункул полезен, если есть кому помогать на другом фланге.
// Общая оценка применяется и к полной сборке, и к дополнению ростера.
const homunculusScore = (selection: RosterSelection): number => {
  const helpers = selection.companions.find(c => c.slug === 'homunculus')?.quantity ?? 0;
  if (!helpers) return 0;
  const owners = selection.units.find(u => u.slug === 'alchemist')?.quantity ?? 0;
  const extra = Math.max(0, helpers - owners);
  if (!extra) return 0;
  let demand = 0;
  for (const unit of selection.units) {
    if (unit.slug === 'alchemist') continue;
    if (unit.keywords?.some(k => /^зомби$/i.test(k))) demand += unit.quantity;
    else if (unit.size === 'infantry' && unit.keywords?.some(k => /^живой$/i.test(k))) {
      demand += unit.quantity * 0.5;
    }
  }
  const useful = Math.min(extra, Math.max(0, demand - owners));
  return useful * 4 - (extra - useful) * 6;
};

const linkedRosterScore = (selection: RosterSelection, options: RosterScoreOptions): number => {
  const count = (slug: string) => selection.units.find(u => u.slug === slug)?.quantity ?? 0;
  const companions = (slug: string) => selection.companions.find(c => c.slug === slug)?.quantity ?? 0;
  const helpers = companions('homunculus');
  const dogs = companions('stahlhund');
  const pack = companions('battle_dog');
  const repair = count('homunculus_engineer') + companions('homunculus_engineer');
  if (!helpers && !dogs && !pack && !repair) return 0;
  const mobile = ['breakthrough', 'portals', 'rescue', 'exodus', 'sabotage'].includes(options.scenario ?? '');
  const dangerous = options.scenario === 'embraceOfDeath' || options.hazard === 'flame';
  let zombies = 0;
  let infantry = 0;
  let machines = selection.heroCard?.keywords?.some(k => k.toUpperCase() === 'МАШИНА') ? 1 : 0;
  for (const unit of [...selection.units, ...selection.companions]) {
    if (unit.slug === 'alchemist' || campItem(unit) || unit.slug === 'homunculus_engineer') continue;
    const keyword = (word: string) => unit.keywords?.some(k => k.toUpperCase() === word);
    if (keyword('ЗОМБИ')) zombies += unit.quantity;
    if (keyword('МАШИНА')) machines += unit.quantity;
    if (unit.size === 'infantry' && keyword('ЖИВОЙ')) infantry += unit.quantity;
  }
  const owners = count('alchemist');
  const extra = Math.max(0, helpers - owners);
  // Живая пехота даёт шанс трансформации, но не является целью лечения.
  const demand = zombies + Math.min(1, infantry * 0.25);
  const useful = Math.min(extra, Math.max(0, demand - owners));
  const first = Math.min(helpers, owners);
  const heal = first * (demand >= 1 ? 2 : -3) + useful * (mobile ? 4 : 2)
    - (extra - useful) * 9 - (dangerous ? helpers * 3 : 0);
  const pairs = Math.min(count('hundmeister'), Math.max(0, dogs - count('hundmeister')));
  const pin = pairs * (options.scenario === 'domination' || mobile ? 5 : 3);
  return heal + pin + (mobile ? Math.min(pack, count('houndmaster')) * 2 : 0) +
    Math.min(machines, repair) * 2 - Math.max(0, repair - machines) * (dangerous ? 10 : 8);
};

// Учитываем состав всей группы. Статистика связки измеряет отклонение
// от результата её фракции, а не популярность двух сильных бойцов.
const squadBalance = (s: RosterSelection, options: RosterScoreOptions): number => {
  const faction = s.factionSlug;
  if (!faction) return 0;
  let score = 0;
  if (faction === 'castilla') {
    let guns = 0;
    let guards = 0;
    for (const u of s.units) {
      if (u.slug.includes('hand_mortar')) guns += u.quantity;
      else if (!campItem(u) && (u.health ?? 0) >= 5 &&
          u.actions?.some(a => a.kind === 'meleeAttack' && a.damage)) guards += u.quantity;
    }
    if (guns) {
      score += Math.min(guards, 2) * 5;
      // По результатам парных игр один ствол и боец прикрытия
      // обычно выгоднее двух. Исключение ограничено позиционной игрой.
      const mobile = ['breakthrough', 'rescue', 'cursedArtifact', 'ancientStones'].includes(options.scenario ?? '');
      const battery = options.opponentFaction === 'blackthorn' && !mobile;
      if (guns === 1 && guards >= 2 && !battery) score += 5;
      if (guns >= 2) score += guards < 2 ? -24 : mobile ? -21 : battery ? 3 : -15;
      score -= Math.max(0, guns - 2) * 20;
    }
  }
  if (faction === 'krigmark') {
    const heavy = s.units.some(u => u.points >= 50 && !campItem(u) &&
      u.keywords?.some(k => k.toUpperCase() === 'МАШИНА'));
    if (heavy && (repairsMachines(s.heroCard) || s.units.some(repairsMachines) ||
        s.companions.some(repairsMachines))) score += options.scenario === 'breakthrough' ? 22 : 14;
  }
  // Считаем роли на весь отряд, чтобы не поощрять дублирование
  // одного профиля. Большие миниатюры перемещаются в Гексонах.
  const layout = options.scenario && SCENARIO_LAYOUTS[options.scenario];
  if (layout || faction === 'priory_of_hope') {
    let fast = 0, guards = 0, guns = 0, mobileGuns = 0, blockers = 0;
    for (const u of s.units) {
      if (campItem(u)) continue;
      const speed = (u.moveRun ?? u.moveStep ?? 0) * (u.size && isHexsonMover(u.size) ? 2 : 1);
      const ranged = u.actions?.some(a => a.kind === 'rangedAttack' && a.damage);
      if (options.hazard === 'quicksand') {
        const immune = (u.size && isHexsonMover(u.size)) ||
          u.abilities?.some(a => /^(ДИТЯ ПУСТЫНИ|ПОЛ[ЕЁ]Т)(?:$|\s|\()/i.test(a.name));
        const mobility = immune ? 3 : speed >= 5 ? 1 : -1;
        score += (mobility - (immune ? 0 : Math.min(2, u.agilityDice ?? 0))) * Math.min(2, u.quantity);
      }
      if (speed >= 5) fast += u.quantity;
      if (ranged) guns += u.quantity;
      if (ranged && speed >= 5) mobileGuns += u.quantity;
      if ((u.health ?? 0) >= 5 && u.actions?.some(a => a.kind === 'meleeAttack' && a.damage)) guards += u.quantity;
      if (u.size && isHexsonMover(u.size) && speed < 5) blockers += u.quantity;
    }
    const race = ['breakthrough', 'rescue', 'cursedArtifact', 'ancientStones', 'sabotage', 'portals']
      .includes(options.scenario ?? '');
    if (layout) {
      const narrow = layout.covers.length >= 4;
      const open = layout.covers.length <= 2;
      if (race || layout.zones === 'diagonal') score += 5 * Math.min(fast, 2);
      if (narrow) score -= 4 * Math.max(0, blockers - 2);
      if (open) score += 4 * Math.min(guns, 2) + 2 * Math.min(guards, 2);
      if (options.hazard === 'flame') score += 3 * Math.min(mobileGuns, 2);
    }
    if (faction === 'priory_of_hope') {
      // Подвижный стрелок меняет фланг, охрана остаётся у командира.
      score += Math.min(guards, 2) * 5 + Math.min(guns, 2) * 3 + Math.min(mobileGuns, 1) * 3;
      score -= Math.max(0, blockers - 3) * 6;
      if (race) score += Math.min(fast, 3) * 4;
    }
  }
  const priors = options.priors;
  if (!priors?.unitPairs) return score;
  const baseline = priors.unitPairSource?.baseline[faction] ?? priors.factions[faction]?.shrunkWinRate ?? 0.5;
  let synergy = 0;
  for (let i = 0; i < s.units.length; i++) {
    for (let j = 0; j < i; j++) {
      const pair = priors.unitPairs[pairKey(faction, s.units[i]!.slug, s.units[j]!.slug)];
      if (pair && pair.battles >= 4) {
        synergy += (pair.shrunkWinRate - baseline) * pair.confidence * 10;
      }
    }
  }
  return score + Math.max(-6, Math.min(6, synergy)) * (priors.catalog.stale ? 0.5 : 1);
};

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
    campItemScore(selection) +
    homunculusScore(selection) +
    compositionScore(selection, options) +
    squadBalance(selection, options) +
    loadoutScore(selection, options) +
    ratePriorBonus(heroPrior, 20) * staleFactor
  );
};

/** Оценка силы готового ростера без полного перебора. */
export const rosterStrengthScore = (
  selection: RosterSelection,
  options: RosterScoreOptions,
): number => selectionScore(selection, options) - homunculusScore(selection) +
  linkedRosterScore(selection, options);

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
  // Грубая оценка дохода за партию. Для единственного источника faithTier оставляет запас.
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

const gearScore = (
  item: RosterEquipmentOption,
  bearer: Parameters<typeof equipmentBearerFit>[0],
  selection: RosterSelection,
  priors?: AgentPriors,
) => equipmentValue(item, priors) + equipmentBearerFit(bearer, item, selection);

const loadoutScore = (selection: RosterSelection, options: RosterScoreOptions): number => {
  const sources = selection.spells.length ? faithSourcesOf(selection) : new Map<string, number>();
  const deck = selection.spells.reduce(
    (sum, card) => sum + spellValue(card, sources, options.priors) * card.quantity, 0,
  );
  // Первые полезные предметы ценнее запаса расходников на одной миниатюре.
  // Сортируем по полезности, чтобы результат не зависел от порядка в каталоге.
  const load = new Map<string, number[]>();
  for (const item of selection.equipment) {
    for (const bearer of item.bearers) {
      const values = load.get(bearer.slug) ?? [];
      values.push(Math.max(0, gearScore(item, bearer, selection, options.priors)));
      load.set(bearer.slug, values);
    }
  }
  let gear = 0;
  for (const values of load.values()) {
    values.sort((a, b) => b - a);
    gear += values.reduce((total, value, i) => total + value / (1 + Math.max(0, i - 1) * 0.55), 0);
  }
  return deck * 0.45 + gear;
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
  const roles = new Set(affordable.filter(unit => !campItem(unit)).map(unitRole)).size;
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

const unitFinalists = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  options: AutoRosterOptions,
): RosterSelection[] => {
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
  const locked = options.base;
  const needsMachine = repairsMachines(selection.heroCard) ||
    selection.units.some(repairsMachines) || selection.companions.some(repairsMachines);
  let beam: RosterSelection[] = [selection];
  // Сравниваем и менее дорогие отряды, оставляющие очки на снаряжение.
  const finalists = [selection];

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
      unsupported: !repairSupported(state, locked),
      machine: needsMachine && [...state.units, ...state.companions].some(card =>
        !campItem(card) && card.keywords?.some(k => k.toUpperCase() === 'МАШИНА')),
      score: selectionScore(state, options),
      tie: seededTieBreak(key, options.seed),
    })).sort((a, b) =>
      a.missing - b.missing || Number(a.unsupported) - Number(b.unsupported) ||
      Number(b.machine) - Number(a.machine) || b.score - a.score || a.tie - b.tie || a.key.localeCompare(b.key),
    ).slice(0, 48);
    beam = ranked.map(entry => entry.state);
    // Промежуточный отряд может получить Машину на следующем шаге.
    for (const entry of ranked.filter(x => !x.unsupported).slice(0, 4)) finalists.push(entry.state);
  }

  const complete = finalists
    .filter(state => state.units.some(unit => !campItem(unit)))
    .map(state => ({ state, missing: missingBearers(state), score: selectionScore(state, options) }))
    .sort((a, b) => a.missing - b.missing || b.score - a.score)
    .slice(0, selection.factionSlug === 'engeln' ? 20 : 12);
  // Сравниваем соседние бюджеты. Вариант без последнего бойца строится
  // из того же начального состава, поэтому ручные назначения сохраняются.
  const seen = new Set(complete.map(x => signature(x.state)));
  for (const best of complete.slice(0, 3)) {
    for (const u of best.state.units) {
      if (u.quantity <= (selection.units.find(m => m.slug === u.slug)?.quantity ?? 0)) continue;
      const state = removeUnit(best.state, u.slug);
      if (!repairSupported(state, locked) || !state.units.some(m => !campItem(m)) || seen.has(signature(state)) ||
          state.companions.length !== best.state.companions.length ||
          state.companions.some((c, i) => c.quantity !== best.state.companions[i]?.quantity)) continue;
      seen.add(signature(state));
      complete.push({state, missing: missingBearers(state), score: selectionScore(state, options)});
    }
  }
  if (!complete.length) return repairSupported(selection, locked) ? [selection] : [];
  return complete.map(entry => entry.state);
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

// Число подходящих носителей влияет и на ценность второй копии.
export function spellRosterFit(spell: RosterSpellOption,
  army: ReturnType<typeof expandUnitsForBattle>, opponent?: string | null) {
  const trait = (u: typeof army[number], re: RegExp) =>
    u.keywords?.some(k => re.test(k)) || u.abilities?.some(a => re.test(a.name));
  const infantry = (u: typeof army[number]) => u.size === 'infantry';
  const shoots = (u: typeof army[number]) => u.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction);
  const melee = (u: typeof army[number]) => u.attackTiles.some(a => a.kind === 'meleeAttack' && !a.reaction);
  const gunners = army.filter(shoots).length;
  const fighters = army.filter(melee).length;
  const guns = opponent === 'castilla' || opponent === 'krigmark' || opponent === 'engeln';
  const horde = opponent === 'blackthorn' || opponent === 'broomgar_horde';
  let targets = army.length;
  let bonus = 0;
  switch (spell.slug) {
    case 'strike_from_the_shadows': targets = army.filter(u => trait(u, /лесная засада/i)).length; break;
    case 'sudden_attack': targets = army.filter(u => infantry(u) && melee(u) && trait(u, /дриадинта/i)).length; break;
    case 'ritual_of_pain': targets = army.filter(u => trait(u, /дриадинта/i)).length; break;
    case 'blackthorn_champion': targets = army.filter(u => melee(u) && trait(u, /проводник смерти/i)).length; break;
    case 'wrath_of_blackthorn': bonus = army.some(u => trait(u, /проводник смерти/i)) ? 1 : -2; break;
    case 'vengeance_of_thorns': targets = army.filter(u => infantry(u) && melee(u)).length; bonus = guns ? -2 : -1; break;
    case 'return': case 'restlessness': targets = army.filter(u => infantry(u) && trait(u, /живой/i)).length; break;
    case 'unlife': targets = army.filter(u => trait(u, /зомби|сыворотка не-жизни/i)).length; break;
    case 'masters_word': targets = army.filter(u => trait(u, /оптический контрол[её]р/i)).length; break;
    case 'feast_of_zurbags': case 'thick_skin': targets = army.filter(u => trait(u, /зурбаг/i)).length; break;
    case 'feast': case 'hungry_twin': targets = army.filter(u => trait(u, /брумгар/i)).length; break;
    case 'champion_of_death': targets = army.filter(u => !u.isLeader && melee(u)).length; break;
    case 'accuracy': targets = gunners; bonus = Math.min(3, gunners * 0.8); break;
    case 'blindness': bonus = guns ? 2 : -1; break;
    case 'word_of_war': bonus = fighters * 2 + gunners >= 16 && !horde ? 1 : -3; break;
    case 'lightning': case 'teleport': bonus = guns || fighters > gunners ? 1.5 : 0; break;
    case 'shield_of_fire': case 'counterattack': bonus = guns ? -1 : 0.7; break;
    case 'chain_lightning': case 'fire_rain': bonus = horde ? 2 : -0.5; break;
    case 'healing': case 'recovery': case 'shield_of_faith':
      bonus = army.some(u => u.isLeader && u.points >= 60) ? 2 : 1; break;
  }
  return { targets, bonus };
}

// На каждом из шести ходов часть Веры уходит на уже отобранные карты.
// До расстановки сторона ещё не известна. Берём среднюю доступность
// ближайшего Вихря с обоих краёв схемы. Это оценка, а не правило начисления.
export function faithForecast(army: ReturnType<typeof expandUnitsForBattle>, scenario?: ScenarioId) {
  const layout = scenario && SCENARIO_LAYOUTS[scenario];
  const active = layout?.whirlwinds.filter(w => w.ether > 0);
  const reach = (reverse: boolean) => {
    if (!layout || !active) return 1;
    return Math.max(0, ...active.map(w => {
      const along = layout.zones === 'topBottom' ? w.y :
        layout.zones === 'leftRight' ? w.x : (w.x + w.y) / 2;
      const gap = reverse ? 1 - along : along;
      return Math.min(1, (1.25 - gap) * Math.min(1, w.ether / 3));
    }));
  };
  const access = (reach(false) + reach(true)) / 2;
  const income = new Map<string, number[]>();
  for (const u of army) {
    if (!u.faithDomains?.length || u.maxHp <= 0) continue;
    const step = u.canStep === false ? 0 : u.movement * (isHexsonMover(u.size) ? 2 : 1);
    const research = [...u.attackTiles, ...u.specialAttackTiles ?? []].some(t => t.kind === 'investigate');
    const durability = u.maxHp + u.defensePool.defense + u.defensePool.agility * 0.5;
    const survival = Math.min(0.98, 0.72 + durability / 60);
    // Сохраняем часть дохода от прочих источников Веры. Два домена одной
    // миниатюры конкурируют за её действия и не удваивают прогноз.
    const rate = (0.2 + access * Math.min(1, step / 3) * (research ? 0.4 : 0.12)) / u.faithDomains.length;
    for (const domain of u.faithDomains) {
      const turns = income.get(domain) ?? Array<number>(6).fill(0);
      for (let t = 0; t < turns.length; t++) turns[t] = turns[t]! + rate * survival ** t;
      income.set(domain, turns);
    }
  }
  return income;
}

// Дорогие копии конкурируют за один и тот же запас своего домена.
function deckCost(spell: RosterSpellOption, selected: RosterSelection, sources: FaithSources,
  forecast: ReturnType<typeof faithForecast>) {
  const total = [...sources.values()].reduce((s, n) => s + n, 0);
  let penalty = 0;
  for (const { domain, amount } of spellFaithRequirements(spell)) {
    if (amount <= 0) continue;
    const income = domain ? sources.get(domain) ?? 0 : total;
    const demand = selected.spells.reduce((sum, s) => sum + s.quantity * spellFaithRequirements(s)
      .filter(r => r.domain === domain).reduce((n, r) => n + r.amount, 0), 0);
    let balance = 0, ready = 7;
    for (let turn = 1; turn <= 6; turn++) {
      const expected = domain ? forecast.get(domain)?.[turn - 1] : undefined;
      balance = Math.max(0, balance + (expected ?? income * 0.5) - demand * 0.4 / 6);
      if (balance >= amount) { ready = turn; break; }
    }
    penalty += Math.max(0, ready - 2) * 0.55 + Math.max(0, amount - 4) * 0.6;
  }
  return penalty;
}

// Ранг отражает доступность цвета. Сила текста и статистика побед
// сравниваются только внутри одного ранга. При слишком узком каталоге
// сначала допускаем лишнюю дешёвую копию, затем дорогую карту.
function faithTier(spell: RosterSpellOption, selected: RosterSelection, sources: FaithSources) {
  let tier = 0;
  for (const { domain, amount } of spellFaithRequirements(spell)) {
    if (!domain || amount <= 0) continue;
    const producers = sources.get(domain) ?? 0;
    if (!producers) return 3;
    if (producers > 1) continue;
    if (amount > 2) {
      tier = Math.max(tier, 2);
      continue;
    }
    const committed = selected.spells.reduce((sum, card) => sum + card.quantity *
      spellFaithRequirements(card).reduce((n, r) => n + (r.domain === domain ? r.amount : 0), 0), 0);
    if (committed + amount > 2) tier = Math.max(tier, 1);
  }
  return tier;
}

// Сначала заполняем колоду, затем меняем максимум одну автоматически
// добавленную карту. Остальные места и ручные назначения сохраняются.
export function refineSpellDeck(
  initial: RosterSelection,
  filled: RosterSelection,
  detail: HeroDetailDto,
  army: ReturnType<typeof expandUnitsForBattle>,
): RosterSelection {
  if (selectionSpellCount(filled) !== SPELLS_PER_ROSTER) return filled;
  const count = (slug: string) => spellQuantityOf(filled, slug);
  const replace = (drop: string, take: string) => {
    if (count(drop) <= spellQuantityOf(initial, drop)) return filled;
    const spell = detail.spells.find(c => c.slug === take);
    if (!spell) return filled;
    const reduced = removeSpell(filled, drop);
    if (!canAddSpell(reduced, spell).allowed || faithTier(spell, reduced, faithSourcesOf(filled)) > 0) return filled;
    return addSpell(reduced, spell);
  };
  if (filled.factionSlug === 'blackthorn' && count('vengeance_of_thorns') >= 3 &&
      !count('gift_of_life') && army.some(u => u.keywords?.some(k => /^живой$/i.test(k)))) {
    return replace('vengeance_of_thorns', 'gift_of_life');
  }
  if (filled.factionSlug === 'broomgar_horde' && count('ray_of_chaos') === 1) {
    return replace('blades_of_flame', 'ray_of_chaos');
  }
  return filled;
}

const fillSpells = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  priors?: AgentPriors,
  opponent?: string | null,
  scenario?: ScenarioId,
): RosterSelection => {
  let next = selection;
  const sources = faithSourcesOf(selection);
  const army = expandUnitsForBattle(selection).filter(u => u.compositeRole !== 'tail' &&
    !u.abilities?.some(a => /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(a.name)));
  const forecast = faithForecast(army, scenario);
  const fit = new Map(detail.spells.map(s => [s.slug, spellRosterFit(s, army, opponent)]));
  const candidates = [...detail.spells];
  // Жадно добираем колоду, но с бонусом за ещё не покрытые окна:
  // десять карт одного типа хуже, чем боевая, защитная и рубежная основа.
  while (selectionSpellCount(next) < SPELLS_PER_ROSTER) {
    const covered = new Set(next.spells.map(spellWindowGroup));
    let bestTier = Infinity;
    let best: RosterSpellOption | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const spell of candidates) {
      if (!canAddSpell(next, spell).allowed) continue;
      const tier = faithTier(spell, next, sources);
      if (tier > bestTier) continue;
      const group = spellWindowGroup(spell);
      const { targets, bonus } = fit.get(spell.slug)!;
      const copies = next.spells.find(s => s.slug === spell.slug)?.quantity ?? 0;
      // При узком каталоге оставляем возможность заполнить обязательные десять мест.
      const repetition = copies * (targets <= 1 ? 3.5 : targets <= 3 ? 2.4 : 1.6);
      const score = bonus - repetition - (targets === 0 ? 100 : 0) - deckCost(spell, next, sources, forecast) +
        spellValue(spell, sources, priors) +
        (covered.has(group) ? 0 : 2.4) +
        (spell.weight ?? 0) * 0.01;
      if (
        tier < bestTier || score > bestScore ||
        (score === bestScore &&
          best &&
          spell.slug.localeCompare(best.slug) < 0)
      ) {
        bestTier = tier;
        best = spell;
        bestScore = score;
      }
    }
    if (!best) break;
    next = addSpell(next, best);
  }
  return refineSpellDeck(selection, next, detail, army);
};

/**
 * Добирает Карты Богов до обязательных десяти, сохраняя уже выбранные.
 * Нужен импорту armybuilder: официальный конструктор не хранит колоду Богов.
 */
export const completeSpellDeck = (
  selection: RosterSelection,
  detail: HeroDetailDto,
  opponent?: string | null,
  priors?: AgentPriors,
  scenario?: ScenarioId,
): RosterSelection => fillSpells(selection, detail, priors, opponent, scenario);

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
  const hp = unit?.health ?? selection.heroCard?.health ?? 10;
  const assigned = selection.equipment.filter(e => e.bearers.some(b => b.slug === bearer.slug)).length;
  // Один носитель может погибнуть со всеми неиспользованными предметами.
  const exposure = Math.max(0, assigned - 1) * (hp <= 6 ? 0.55 : 0.32);
  if (item.slug === 'aether_compass' && (unit ?? selection.heroCard)?.actions?.some(t => t.kind === 'investigate')) score += 1;
  if (item.slug === 'healing_potion' && bearer.kind === 'hero') score += 1;
  return score + Math.min(20, hp) * 0.025 - Math.min(3, exposure);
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
  // Задача о рюкзаке с ограничением числа копий и разными носителями.
  const base = { ...selection, equipment };
  const budget = selection.formatPoints - selectionPoints(base);
  const plans = new Map([[0, { score: 0, selection: base }]]);
  for (const item of detail.equipment) {
    if (!canAddEquipment(base, item).allowed) continue;
    const locked = equipment.find(entry => entry.slug === item.slug);
    if (locked && locked.bearers.length < locked.quantity) continue;
    for (const [spent, plan] of [...plans]) {
      const available = rankedBearers(plan.selection, item)
        .filter(b => !locked?.bearers.some(assigned => assigned.slug === b.slug))
        .slice(0, item.limit - (locked?.quantity ?? 0));
      if (!available.length) continue;
      let cost = spent;
      let score = plan.score;
      const bearers = [...(locked?.bearers ?? [])];
      for (const bearer of available) {
        cost += item.points;
        if (cost > budget) break;
        score += item.points * 0.2 + gearScore(item, bearer, plan.selection, priors);
        bearers.push(bearer);
        if ((plans.get(cost)?.score ?? -Infinity) >= score) continue;
        const entry = { ...(locked ?? item), quantity: bearers.length, bearers: [...bearers] };
        const items = plan.selection.equipment;
        plans.set(cost, {
          score,
          selection: {
            ...base,
            equipment: locked
              ? items.map(old => old.slug === item.slug ? entry : old)
              : [...items, entry],
          },
        });
      }
    }
  }
  return [...plans.values()].reduce((a, b) => b.score > a.score ? b : a).selection;
};

// Сначала выбираем полноценный отряд. Сравнение поддержки после выбора
// лидера не вытесняет стрелков и снаряжение из промежуточного поиска.
const refineSupport = (
  squad: RosterSelection,
  detail: HeroDetailDto,
  options: AutoRosterOptions,
): RosterSelection => {
  const locked = options.mode === 'fill' ? options.base : undefined;
  const count = (s: RosterSelection, slug: string) =>
    s.companions.find(c => c.slug === slug)?.quantity ?? 0;
  const owners = squad.units.find(u => u.slug === 'alchemist')?.quantity ?? 0;
  const helper = detail.companions.find(c => c.slug === 'homunculus');
  const more = helper && owners > 0 && count(squad, helper.slug) < owners * helper.limit;
  const removable = squad.companions.filter(c =>
    (c.slug === 'homunculus' && c.quantity > owners || c.slug === 'homunculus_engineer') &&
    c.quantity > (locked ? count(locked, c.slug) : 0));
  if (!more && !removable.length) return squad;

  const core = { ...squad, equipment: locked?.equipment ?? [] };
  let best = squad;
  let bestValue = rosterStrengthScore(squad, options);
  const compare = (candidate: RosterSelection) => {
    if (!repairSupported(candidate, locked)) return;
    const equipped = fillEquipment(candidate, detail, options.priors);
    if (selectionProblems(equipped).length) return;
    if (locked?.equipment.some(item => item.bearers.some(b =>
      !equipped.equipment.find(e => e.slug === item.slug)?.bearers.some(x => x.slug === b.slug)))) return;
    const value = rosterStrengthScore(equipped, options);
    if (value > bestValue + (best === squad ? 2 : 0)) {
      best = equipped;
      bestValue = value;
    }
  };
  for (const companion of removable) {
    const reduced = removeCompanion(core, companion.slug);
    compare(reduced);
    for (const unit of detail.units) {
      if (canAddUnit(reduced, unit).allowed) compare(addUnit(reduced, unit));
    }
  }
  if (more && helper) {
    if (canAddCompanion(core, helper).allowed) compare(addCompanion(core, helper));
    for (const unit of core.units) {
      if (unit.slug === 'alchemist' ||
          unit.quantity <= (locked?.units.find(u => u.slug === unit.slug)?.quantity ?? 0)) continue;
      const reduced = removeUnit(core, unit.slug);
      if (reduced.companions.some(c => c.quantity !== count(core, c.slug)) ||
          reduced.companions.length !== core.companions.length) continue;
      if (canAddCompanion(reduced, helper).allowed) compare(addCompanion(reduced, helper));
    }
  }
  return best;
};

type HeroChoice = {
  detail: HeroDetailDto;
  domain: DomainDto | undefined;
  faction: FactionDto | undefined;
};

/** Отбор по фракциям, затем сравнение полных составов из разных доменов. */
const chooseHeroCandidates = async (options: AutoRosterOptions): Promise<HeroChoice[]> => {
  const { catalog, domainSlug, factionSlug, heroSlug } = options;
  const [domains, factions] = await Promise.all([
    catalog.listDomains(),
    catalog.listFactions(domainSlug ?? undefined),
  ]);
  const choice = (detail: HeroDetailDto): HeroChoice => {
    const faction = factions.find(item => item.slug === detail.hero.factionSlug);
    const domain = domains.find(item => item.slug === (detail.hero.domainSlug ?? faction?.domainSlug));
    return { detail, faction, domain };
  };
  if (heroSlug) return [choice(await catalog.loadHero(heroSlug))];

  const allowed = factions.filter(faction =>
    (!factionSlug || faction.slug === factionSlug) &&
    (!domainSlug || !faction.domainSlug || faction.domainSlug === domainSlug),
  );
  const rotate = options.mode === 'auto' && options.seed !== undefined;
  const recent = rotate ? options.recentHeroSlugs ?? [] : [];
  const perFaction = await Promise.all(allowed.map(async faction => {
    const summaries = await catalog.listHeroes(faction.slug);
    const affordable = summaries.filter(hero => hero.points < options.formatPoints)
      .sort((a, b) => heroSummaryScore(b) - heroSummaryScore(a));
    if (allowed.length === 1 || affordable.length <= 3) return affordable;
    if (!rotate) return affordable.slice(0, 3);
    const rest = affordable.slice(2).sort((a, b) =>
      Number(recent.includes(a.slug)) - Number(recent.includes(b.slug)) ||
      seededTieBreak(a.slug, options.seed) - seededTieBreak(b.slug, options.seed),
    );
    return [...affordable.slice(0, 2), rest[0]!];
  }));
  const ranked = await Promise.all(perFaction.flat().map(async summary => {
    const detail = await catalog.loadHero(summary.slug);
    const playable = detail.units.some(unit => !campItem(unit) && unit.points + detail.hero.points <= options.formatPoints) &&
      detail.spells.reduce((sum, card) => sum + card.limit, 0) >= SPELLS_PER_ROSTER;
    return {
      ...choice(detail),
      playable,
      score: heroDetailScore(detail, options),
      tie: seededTieBreak(summary.slug, options.seed),
    };
  }));
  ranked.sort((a, b) => Number(b.playable) - Number(a.playable) || b.score - a.score || a.tie - b.tie);
  if (!ranked.length) throw new Error('В выбранном бюджете нет доступных лидеров.');

  const finalists = ranked.slice(0, options.factionSlug === 'engeln' ? 4 : 3);
  if (!domainSlug && !factionSlug) {
    for (const candidate of ranked) {
      if (candidate.playable && !finalists.some(other => other.domain?.slug === candidate.domain?.slug)) {
        finalists.push(candidate);
      }
    }
  }
  // Ещё два места оставляем для лидеров, не попавших в первые строки по карточке.
  if (rotate) {
    const alternatives = ranked.filter(entry =>
      entry.playable && !finalists.includes(entry) && !recent.includes(entry.detail.hero.slug),
    ).sort((a, b) => a.tie - b.tie);
    finalists.push(...alternatives.slice(0, 2));
  }
  return finalists;
};

type RatedRoster = { selection: RosterSelection; problems: string[]; score: number };

// Сравниваем уже укомплектованные отряды. Какой запас здоровья и
// огневой мощи останется после потери сильнейшего бойца?
export const prioryReserve = (selection: RosterSelection) => {
  const ranks = selection.units.filter(u => !campItem(u)).flatMap(u => {
    const attacks = (u.actions ?? []).filter(a => a.kind === 'meleeAttack' || a.kind === 'rangedAttack');
    const hit = Math.max(0, ...attacks.map(a => (a.damage ?? 0) +
      ((a.pool?.attack ?? 0) + (a.pool?.mastery ?? 0)) * 0.5));
    const guard = (u.health ?? 0) >= 5 && attacks.some(a => a.kind === 'meleeAttack' && a.damage);
    const value = Math.min(8, u.health ?? 0) * 0.6 + Math.min(6, hit) + (guard ? 3 : 0);
    return Array.from({ length: u.quantity }, () => ({ value, guard }));
  }).sort((a, b) => b.value - a.value);
  const reserves = ranks.slice(1, 5);
  return reserves.reduce((n, u) => n + u.value, 0) * 0.6 +
    (reserves.some(u => u.guard) ? 6 : 0) - (ranks.some(u => u.guard) ? 0 : 10);
};

// Упрощённые три хода для финалистов. Используем те же карточки,
// способности и модификаторы носителей, что и при старте партии.
export function rosterTrials(selection: RosterSelection, opponent?: string | null) {
  const army = expandUnitsForBattle(selection).filter(u => u.compositeRole !== 'tail' &&
    !u.abilities?.some(a => /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(a.name)));
  const battery = opponent === 'castilla' || opponent === 'krigmark';
  const swarm = opponent === 'broomgar_horde' || opponent === 'blackthorn';
  const trial = (distance: number, pressure: number, profile: 'battery' | 'swarm' | 'heavy') => {
    const artillery = profile === 'battery';
    const squad = army.map(u => {
      const tiles = [...u.attackTiles, ...u.specialAttackTiles ?? []];
      const support = tiles.some(a => a.kind === 'healWounds' || /ЛЕЧЕНИЕ|ИСЦЕЛЕНИЕ/i.test(a.name));
      const order = tiles.some(a => /ПРИКАЗ|ВДОХНОВЕНИЕ/i.test(a.name));
      return {
        hp: u.maxHp, max: u.maxHp, support, order, leader: u.isLeader,
        armor: u.defensePool.defense * 0.45 + u.defensePool.agility * 0.25 +
          (artillery ? (u.equipmentBonuses?.rangedRangeReduction ?? 0) * 0.4 : 0),
        gap: distance, step: u.canStep === false ? 0 : u.movement * (isHexsonMover(u.size) ? 2 : 1),
        attacks: tiles.filter(a => !a.reaction && (a.kind === 'rangedAttack' || a.kind === 'meleeAttack'))
          .map(a => ({ reach: a.range ?? 1, power: Math.max(0, (a.damage ?? 0) - (profile === 'heavy' ? 1 : 0)) *
            Math.min(1, ((a.pool?.attack ?? 0) + (a.pool?.mastery ?? 0) * 1.3 +
              (u.equipmentBonuses?.attackAgility ?? 0) * 0.6) / 4) *
            (a.area === 'region' || a.area === 'area' ? (profile === 'swarm' ? 1.6 : profile === 'heavy' ? 1 : 1.2) : 1) })),
      };
    });
    let output = 0;
    for (let turn = 0; turn < 3; turn++) {
      const alive = squad.filter(u => u.hp > 0);
      let orders = 0, best = 0;
      for (const u of alive) {
        const patient = u.support && alive.find(a => a.hp <= a.max - 2 && Math.abs(a.gap - u.gap) <= 2);
        if (patient) { patient.hp += 2; continue; }
        const hit = () => Math.max(0, ...u.attacks.map(a => a.reach < u.gap ? 0 : a.power));
        const stationary = hit();
        if (!stationary) u.gap = Math.max(1, u.gap - u.step);
        const damage = stationary || hit() * 0.7;
        if (u.order && !damage) orders++;
        best = Math.max(best, damage);
        output += damage;
      }
      if (orders && alive.length > 1) output += best * 0.5;
      const front = alive.sort((a, b) => a.gap - b.gap || b.hp - a.hp);
      for (const u of front.slice(0, 2)) u.hp -= Math.max(1, pressure - u.armor);
      const leader = front.find(u => u.leader);
      if (artillery && leader) leader.hp -= Math.max(1, 3 - leader.armor);
    }
    return Math.min(36, output) + Math.min(6, squad.filter(u => u.hp > 0 && u.gap <= 2).length)
      - (squad.some(u => u.leader && u.hp <= 0) ? 5 : 0);
  };
  // Слабый матч ограничивает оценку даже при известной фракции соперника.
  const guns = trial(8, 3, 'battery');
  const mass = trial(4, 5, 'swarm');
  const armor = trial(6, 6, 'heavy');
  const weights = battery ? [5, 2, 1] as const : swarm ? [2, 5, 1] as const :
    opponent === 'keld' || opponent === 'priory_of_hope' ? [2, 2, 4] as const : [3, 3, 2] as const;
  return (guns * weights[0] + mass * weights[1] + armor * weights[2] +
    2 * Math.min(guns, mass, armor)) / 10;
}

const trialScore = (s: RosterSelection, options: RosterScoreOptions) =>
  (s.factionSlug === 'priory_of_hope' ? prioryReserve(s) * 0.35 : 0) +
  rosterTrials(s, options.opponentFaction) * 0.85 +
  missionTrials(s, options.scenario, options.opponentFaction) * (s.factionSlug === 'engeln' ? 1.6 : 0.65);

const chooseRoster = (rosters: RatedRoster[], options: AutoRosterOptions): RatedRoster => {
  const ranked = rosters.sort((a, b) =>
    Number(Boolean(a.problems.length)) - Number(Boolean(b.problems.length)) ||
    b.score - a.score ||
    seededTieBreak(a.selection.heroSlug ?? '', options.seed) -
      seededTieBreak(b.selection.heroSlug ?? '', options.seed),
  );
  const first = ranked[0];
  if (!first) throw new Error('Автоподбор не нашёл ни одного лидера.');
  if (options.mode !== 'auto' || options.seed === undefined || first.problems.length) return first;

  // Один аномально высокий балл у массового отряда не должен исключать весь каталог.
  const runnerUp = ranked.find((entry, index) => index > 0 && !entry.problems.length);
  const reference = ranked.filter(entry => !entry.problems.length).length >= 3 && runnerUp
    ? Math.min(first.score, runnerUp.score * 1.1)
    : first.score;
  const chasm = first.selection.factionSlug === 'chasm' && options.factionSlug === 'chasm';
  const threshold = reference - Math.abs(reference) * (chasm ? 0.24 : 0.18);
  const pool = ranked.filter(entry => !entry.problems.length && entry.score >= threshold);
  const recent = options.recentHeroSlugs ?? [];
  const fresh = pool.filter(entry => !recent.includes(entry.selection.heroSlug!));
  if (!fresh.length) {
    return pool.reduce((a, b) =>
      recent.indexOf(a.selection.heroSlug!) > recent.indexOf(b.selection.heroSlug!) ? a : b,
    );
  }
  if (chasm) {
    // Сравниваем уже экипированные отряды. Разброс оценок ограничен порогом выше.
    const trials = fresh.map(entry => rosterTrials(entry.selection, options.opponentFaction));
    const best = Math.max(...trials);
    const weights = trials.map(value => 1 / (1 + Math.max(0, best - value) / 8));
    let ticket = createSeededRandom(seededTieBreak('chasm', options.seed))() *
      weights.reduce((sum, weight) => sum + weight, 0);
    for (const [i, weight] of weights.entries()) {
      ticket -= weight;
      if (ticket <= 0) return fresh[i]!;
    }
    return fresh[0]!;
  }
  // Вероятность убывает с рангом, количество вариантов одного героя её не меняет.
  if (first.selection.factionSlug === 'priory_of_hope') {
    const roll = createSeededRandom(seededTieBreak('priory', options.seed))();
    return fresh[Math.floor(roll * fresh.length)]!;
  }
  const roll = 1 - createSeededRandom(options.seed)();
  return fresh[Math.min(fresh.length - 1, Math.floor(roll ** 1.55 * fresh.length))]!;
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
    seed: options.mode === 'auto' && options.seed !== undefined && options.recentHeroSlugs?.length
      ? seededTieBreak(options.recentHeroSlugs.join('|'), options.seed)
      : options.seed,
    formatPoints,
    base,
    domainSlug: options.base ? base?.domainSlug : options.domainSlug,
    factionSlug: options.base ? base?.factionSlug : options.factionSlug,
    heroSlug: options.base ? base?.heroSlug : options.heroSlug,
  };
  const candidates = await chooseHeroCandidates(fillOptions);
  let compared = 0;
  const rosters: RatedRoster[] = [];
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
    const initial = base?.heroSlug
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
    let best: RatedRoster | undefined;
    const alternatives: RatedRoster[] = [];
    for (const squad of unitFinalists(initial, chosen.detail, fillOptions)) {
      compared += 1;
      const withSpells = fillSpells(squad, chosen.detail, options.priors, options.opponentFaction, options.scenario);
      const selection = fillEquipment(withSpells, chosen.detail, options.priors);
      const problems = selectionProblems(selection);
      const score = selectionScore(selection, fillOptions) +
        trialScore(selection, fillOptions) - problems.length * 100;
      if (!problems.length) alternatives.push({ selection, score, problems });
      if (!best || (best.problems.length > 0 && problems.length === 0) ||
          (Boolean(best.problems.length) === Boolean(problems.length) && score > best.score)) {
        best = { selection, problems, score };
      }
    }
    // При равном бюджете слегка варьируем только близкие по оценке составы.
    if (best && !best.problems.length && options.mode === 'auto' && fillOptions.seed !== undefined) {
      const points = selectionPoints(best.selection);
      const floor = best.score - Math.abs(best.score) * (best.selection.factionSlug === 'priory_of_hope' ? 0.03 : 0.05);
      const peers = alternatives.filter(x => selectionPoints(x.selection) >= points && x.score >= floor)
        .sort((a, b) => b.score - a.score).slice(0, 8);
      const roll = createSeededRandom(seededTieBreak(chosen.detail.hero.slug, fillOptions.seed))();
      // Пропускаем дубликаты состава с другими назначениями снаряжения.
      const unique = peers.filter((x, i) =>
        peers.findIndex(other => signature(other.selection) === signature(x.selection)) === i);
      best = unique[Math.floor(roll ** 1.4 * unique.length)] ?? best;
    }
    if (best && !best.problems.length) {
      // После выдачи снаряжения пробуем потратить остаток, не снимая покупок.
      for (let depth = 0; depth < 24 && selectionPoints(best.selection) < formatPoints; depth++) {
        const current: RatedRoster = best;
        const extras = [
          ...chosen.detail.units.filter(u => canAddUnit(current.selection, u).allowed)
            .map(u => addUnit(current.selection, u)),
          ...chosen.detail.companions.filter(c => canAddCompanion(current.selection, c).allowed)
            .map(c => addCompanion(current.selection, c)),
        ];
        for (const squad of extras) {
          if (!repairSupported(squad, base) || selectionPoints(squad) <= selectionPoints(current.selection)) continue;
          const selection = fillEquipment(squad, chosen.detail, options.priors);
          const problems = selectionProblems(selection);
          const score = selectionScore(selection, fillOptions) +
            trialScore(selection, fillOptions);
          if (!problems.length && score > best.score) best = {selection, score, problems};
        }
        if (best === current) break;
      }
    }
    if (best && !best.problems.length && options.mode === 'auto' && options.opponentFaction) {
      // Не полагаемся на единственную удачную сборку за лидера.
      const seen = new Set<string>();
      const top = [...alternatives, best].sort((a, b) => b.score - a.score).filter(entry => {
        const key = signature(entry.selection);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 3);
      if (top.length) best = { ...best, score: 0.7 * best.score +
        0.3 * top.reduce((sum, entry) => sum + entry.score, 0) / top.length };
    }
    if (best) rosters.push(best);
  }
  const chosen = chooseRoster(rosters, fillOptions);
  const problems = chosen.problems;
  let selection = chosen.selection;
  const detail = candidates.find(c => c.detail.hero.slug === selection.heroSlug)?.detail;
  if (detail && !problems.length) {
    selection = refineSupport(selection, detail, fillOptions);
  }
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
          .map(item => item.name + ' ×' + item.quantity + ' (' + item.bearers.map(b => b.name).join(', ') + ')')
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
  explanation.push(`Проверено вариантов состава с колодой и снаряжением — ${compared}.`);
  explanation.push('Для оценки составов проведены короткие моделирования трёх раундов с разной инициативой.');
  if (options.mode === 'auto' && options.seed !== undefined && rosters.length > 1) {
    explanation.push(`Сравнили ростеры ${rosters.length} лидеров. При выборе учитываются сила состава и недавние автосборки.`);
  }
  if (base) {
    explanation.push(`Добавлено миниатюр — ${selectionUnitCount(selection) - selectionUnitCount(base)}, карт Богов — ${selectionSpellCount(selection) - selectionSpellCount(base)}.`);
  }
  if (options.profile) {
    const priorities = {
      balanced: 'баланс ролей',
      aggressive: 'урон за маркер времени',
      defensive: 'защита и запас жизней',
      objective: 'мобильность и выполнение задач',
    };
    explanation.push(`Приоритет бота — ${priorities[options.profile]}.`);
  }
  if (options.scenario || options.hazard) {
    explanation.push('При выборе ролей учтены сценарий и опасный ландшафт.');
  }
  if (options.priors && options.priors.source.battles > 0) {
    explanation.push(
      `Учтены приоры по ${options.priors.source.battles} прошлым партиям.`,
    );
  }

  if (options.priors?.unitPairSource && selection.factionSlug &&
      options.priors.unitPairSource.baseline[selection.factionSlug] !== undefined) {
    explanation.push(`Для оценки сочетаний бойцов использованы результаты турнира из ${options.priors.unitPairSource.battles} боёв.`);
  }
  return { selection, explanation, problems };
};
