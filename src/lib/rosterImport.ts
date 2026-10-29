import {
  addCompanion,
  addEquipment,
  addSpell,
  addUnit,
  assignEquipmentBearer,
  createEmptySelection,
  eligibleBearersFor,
  selectionProblems,
  selectionSpellCount,
  SPELLS_PER_ROSTER,
  type RosterHeroCard,
  type RosterSelection,
} from './rosterRules';
import { completeSpellDeck } from './autoRoster';
import type {
  DomainDto,
  FactionDto,
  HeroDetailDto,
  OfficialRosterDto,
  OfficialRosterItem,
} from './api';

export type RosterImportCatalog = {
  listDomains: () => Promise<DomainDto[]>;
  listFactions: (domainSlug?: string) => Promise<FactionDto[]>;
  loadHero: (heroSlug: string) => Promise<HeroDetailDto>;
};

export type RosterImportResult = {
  name: string;
  selection: RosterSelection;
  problems: string[];
  unmapped: string[];
  /** Сколько Карт Богов добрано автоматически: armybuilder их не хранит. */
  spellsAdded: number;
};

const normalized = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9а-яё]/gi, '');

const matchSlug = <T extends { slug: string }>(
  items: T[],
  techName: string | null | undefined,
): T | undefined => {
  if (!techName) return undefined;
  return (
    items.find(item => item.slug === techName) ??
    items.find(item => normalized(item.slug) === normalized(techName))
  );
};

const heroCardFromDetail = (detail: HeroDetailDto): RosterHeroCard => ({
  cardName: detail.hero.cardName,
  health: detail.hero.health,
  defenseDice: detail.hero.defenseDice,
  agilityDice: detail.hero.agilityDice,
  moveStep: detail.hero.moveStep,
  moveRun: detail.hero.moveRun,
  size: detail.hero.size,
  faith: [...(detail.hero.faith ?? [])],
  actions: [...(detail.hero.actions ?? [])],
  abilities: [...(detail.hero.abilities ?? [])],
  keywords: [...(detail.hero.keywords ?? [])],
});

const flattenOfficialItems = (items: OfficialRosterItem[]): OfficialRosterItem[] =>
  items.flatMap(item => [
    item,
    ...flattenOfficialItems(item.available_units ?? []),
  ]);

/**
 * Преобразует публичный отряд armybuilder (`gon.roster`) в наш RosterSelection.
 * Официальный формат ссылается на карточки по `tech_name`/`slug`.
 */
export const importOfficialRoster = async (
  official: OfficialRosterDto,
  catalog: RosterImportCatalog,
): Promise<RosterImportResult> => {
  const source = official.roster;
  const structure = source.structure;
  const formatPoints = Math.max(
    50,
    structure.max_points ||
      source.points_overall ||
      structure.point_cost ||
      200,
  );
  const domains = await catalog.listDomains();
  const domainTech = structure.domain?.tech_name ?? null;
  const domain = matchSlug(domains, domainTech);
  const factions = await catalog.listFactions(domain?.slug ?? undefined);
  const faction = matchSlug(factions, structure.faction?.tech_name);
  const heroDetail = await catalog.loadHero(
    structure.hero?.tech_name ?? '',
  );
  const selection = createEmptySelection(formatPoints);
  selection.domainSlug = domain?.slug ?? heroDetail.hero.domainSlug ?? null;
  selection.domainName = domain?.name ?? null;
  selection.factionSlug =
    faction?.slug ?? heroDetail.hero.factionSlug ?? null;
  selection.factionName =
    faction?.name ?? heroDetail.hero.factionName ?? null;
  selection.heroSlug = heroDetail.hero.slug;
  selection.heroName = heroDetail.hero.name;
  selection.heroPoints = heroDetail.hero.points;
  selection.heroImageUrl = heroDetail.hero.imageUrl;
  selection.heroCardImageUrl = heroDetail.hero.cardImageUrl;
  selection.heroCardBackImageUrl = heroDetail.hero.cardBackImageUrl;
  selection.heroCard = heroCardFromDetail(heroDetail);

  const unmapped: string[] = [];
  let next = selection;
  for (const item of flattenOfficialItems(structure.units)) {
    const unit = matchSlug(heroDetail.units, item.tech_name);
    if (unit) {
      for (let index = 0; index < item.quantity; index += 1) {
        const added = addUnit(next, unit);
        if (added === next) break;
        next = added;
      }
      continue;
    }
    const companion = matchSlug(heroDetail.companions, item.tech_name);
    if (companion) {
      for (let index = 0; index < item.quantity; index += 1) {
        const added = addCompanion(next, companion);
        if (added === next) break;
        next = added;
      }
      continue;
    }
    unmapped.push(`юнит ${item.tech_name}`);
  }

  for (const item of structure.spells) {
    const spell = matchSlug(heroDetail.spells, item.tech_name);
    if (!spell) {
      unmapped.push(`карта ${item.tech_name}`);
      continue;
    }
    for (let index = 0; index < item.quantity; index += 1) {
      // Количество в официальном ростере важнее локального лимита карты:
      // в портативной БД лимит может быть устаревшим, из-за чего импорт
      // терял дубликаты и добирал колоду посторонними картами.
      const added = addSpell(next, spell);
      if (added !== next) {
        next = added;
        continue;
      }
      if (selectionSpellCount(next) >= SPELLS_PER_ROSTER) break;
      const existing = next.spells.find(entry => entry.slug === spell.slug);
      next = existing
        ? {
            ...next,
            spells: next.spells.map(entry =>
              entry.slug === spell.slug
                ? { ...entry, quantity: entry.quantity + 1 }
                : entry,
            ),
          }
        : { ...next, spells: [...next.spells, { ...spell, quantity: 1 }] };
    }
  }

  for (const item of structure.equipment) {
    const equipment = matchSlug(heroDetail.equipment, item.tech_name);
    if (!equipment) {
      unmapped.push(`снаряжение ${item.tech_name}`);
      continue;
    }
    for (let index = 0; index < item.quantity; index += 1) {
      const added = addEquipment(next, equipment);
      if (added === next) break;
      const entry = added.equipment.find(entry => entry.slug === equipment.slug);
      const bearer =
        entry && entry.bearers.length === 0
          ? eligibleBearersFor(added, equipment)[0]
          : undefined;
      next = bearer
        ? assignEquipmentBearer(added, equipment.slug, bearer.slug)
        : added;
    }
  }

  const spellsBeforeFill = selectionSpellCount(next);
  next = completeSpellDeck(next, heroDetail);
  const spellsAdded = selectionSpellCount(next) - spellsBeforeFill;

  return {
    name: source.name || official.code,
    selection: next,
    problems: selectionProblems(next),
    unmapped,
    spellsAdded,
  };
};
