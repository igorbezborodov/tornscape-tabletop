/** Автосборка без запущенного API. Данные те же, что при заполнении базы в seed.ts. */
import { readFileSync } from 'node:fs';
import { autoBuildRoster, type AutoRosterCatalog } from '../src/lib/autoRoster';
import { cardSlugForUnit } from '../src/lib/cardAliases';
import { expandUnitsForBattle, selectionPoints, selectionProblems } from '../src/lib/rosterRules';
import type { HeroDetailDto, HeroEquipmentDto, HeroSpellDto, UnitCardDto } from '../src/lib/api';
import type { ScenarioId } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';
import type { GodCardInput } from '../src/types/game';

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
type Option = { techName: string; name: string; pointCost: number; weight: number; limit: number;
  image: string; cardImage: string; cardBackImage: string };
type Hero = Option & { nameEn: string; units: (Option & { requires: Option[]; uniqKey: string | null })[];
  spells: (Option & { domains: string[] })[]; equipment: Option[] };
type Entry = { tech_name: string; name: string; weight: number; image_path: string };
type Domain = Entry & { factions: (Entry & { heroes: Hero[] })[] };
type Card = UnitCardDto & { slug: string; name: string };
const { domains, formats } = load<{ domains: Domain[]; formats: { format: number }[] }>('torn-catalog');
const cards = (kind: string) => new Map(load<{ units: Card[] }>(kind + '-cards').units.map(c => [c.slug, c]));
const heroes = cards('hero');
const units = cards('unit');
const options = new Map(load<(HeroSpellDto | HeroEquipmentDto)[]>('option-cards').map(c => [c.slug, c]));
const profile = (source: Map<string, Card>, slug: string): UnitCardDto => {
  const card = source.get(cardSlugForUnit(slug));
  if (!card) throw new Error('Нет карточки ' + slug);
  return {
    ...card, cardName: card.name, faith: card.faith ?? [], keywords: card.keywords ?? [],
    actions: (card.actions ?? []).map((action, i) => ({ ...action, id: slug + '-action-' + i })),
    abilities: (card.abilities ?? []).map((ability, i) => ({ ...ability, id: slug + '-ability-' + i, sortOrder: i })),
  };
};
const factions = domains.flatMap(d => d.factions.filter(f => f.heroes.length).map(f => ({
  id: f.tech_name, slug: f.tech_name, name: f.name, domainId: d.tech_name, domainSlug: d.tech_name,
  imageUrl: f.image_path, description: null, sortOrder: f.weight, heroCount: f.heroes.length, heroes: f.heroes,
})));
export const factionIds = factions.map(f => f.slug);
const item = (u: Option) => ({
  slug: u.techName, name: u.name, points: u.pointCost, limit: u.limit, weight: u.weight,
  imageUrl: u.image, cardImageUrl: u.cardImage, cardBackImageUrl: u.cardBackImage,
});
const entries = factions.flatMap(f => f.heroes.map(h => ({
  raw: h, summary: { ...item(h), id: h.techName, nameEn: h.nameEn, factionSlug: f.slug, factionId: f.id,
    factionName: f.name, domainSlug: f.domainSlug, unitCount: h.units.length,
    spellCount: h.spells.length, equipmentCount: h.equipment.length },
})));
const catalog: AutoRosterCatalog = {
  listDomains: async () => domains.map(d => ({ id: d.tech_name, slug: d.tech_name, name: d.name,
    sortOrder: d.weight, imageUrl: d.image_path, factionCount: d.factions.length })),
  listFactions: async slug => factions.filter(f => !slug || f.domainSlug === slug),
  listHeroes: async slug => entries.filter(e => !slug || e.summary.factionSlug === slug).map(e => e.summary),
  loadHero: async (slug): Promise<HeroDetailDto> => {
    const { raw, summary } = entries.find(e => e.summary.slug === slug)!;
    return {
      hero: { ...profile(heroes, slug), ...summary },
      units: raw.units.map(u => ({ ...profile(units, u.techName), ...item(u), optionId: u.techName,
        unitId: u.techName, uniqKey: u.uniqKey, requires: u.requires.map(item) })),
      companions: raw.units.flatMap(u => u.requires.map(c => ({ ...profile(units, c.techName), ...item(c),
        parentSlug: u.techName, parentName: u.name, parentWeight: u.weight }))),
      spells: raw.spells.flatMap(s => {
        const card = options.get(s.techName);
        if (!card || !('faithCost' in card) || units.has(s.techName)) return [];
        return [{ ...card, limit: s.limit, weight: s.weight, optionId: s.techName, spellId: s.techName,
          domainSlug: s.domains[0] ?? null }];
      }),
      equipment: raw.equipment.map(e => {
        const card = options.get(e.techName);
        return { ...item(e), name: card?.name ?? e.name, optionId: e.techName, equipmentId: e.techName,
          tags: card?.tags ?? [], effectText: card?.effectText ?? null };
      }),
    };
  },
};

export const factionRoster = async (factionSlug: string, formatPoints: number, seed: number,
  scenario: ScenarioId, hazard: HazardTerrainChoice) => {
  if (!formats.some(f => f.format === formatPoints)) throw new Error('Неизвестный формат ' + formatPoints);
  if (!factionIds.includes(factionSlug)) throw new Error('Неизвестная фракция ' + factionSlug);
  const { selection, problems } = await autoBuildRoster({
    mode: 'auto', catalog, factionSlug, formatPoints, seed, scenario, hazard,
  });
  const errors = [...new Set([...problems, ...selectionProblems(selection)])];
  if (errors.length || selection.factionSlug !== factionSlug) throw new Error(factionSlug + ' ' + errors.join(', '));
  const roster = expandUnitsForBattle(selection);
  const godCards: GodCardInput[] = selection.spells.flatMap(s => Array.from({ length: s.quantity }, () => ({
    ...s, faithCost: s.faithCost as GodCardInput['faithCost'], domains: s.domainSlug ? [s.domainSlug] as GodCardInput['domains'] : [],
    tags: s.tags ?? [], rarity: s.rarity ?? undefined,
  })));
  return { roster, godCards, summary: { factionSlug, leader: selection.heroSlug, points: selectionPoints(selection),
    units: roster.map(u => u.slug ?? (u.isLeader ? selection.heroSlug : u.id)), cards: godCards.map(c => c.slug), equipment: selection.equipment.map(e => ({ slug: e.slug, quantity: e.quantity, bearers: e.bearers })) } };
};
