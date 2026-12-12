import assert from 'node:assert/strict';
import { importOfficialRoster } from '../src/lib/rosterImport';
import {
  selectionPoints,
  selectionSpellCount,
  selectionUnitCount,
} from '../src/lib/rosterRules';
import type { HeroDetailDto, OfficialRosterDto } from '../src/lib/api';

const unit = (
  slug: string,
  name: string,
  points: number,
  limit: number,
  weight: number,
) => ({
  optionId: `option-${slug}`,
  unitId: slug,
  slug,
  name,
  points,
  limit,
  weight,
  uniqKey: null,
  imageUrl: null,
  cardImageUrl: null,
  cardBackImageUrl: null,
  requires: [],
});

const spell = (slug: string, name: string, limit: number, weight: number) => ({
  optionId: `option-${slug}`,
  spellId: slug,
  slug,
  name,
  limit,
  weight,
  domainSlug: 'death',
  imageUrl: null,
  faithCost: 1,
  rarity: 'common',
  tags: ['Смерть'],
  conditionText: null,
  effectText: null,
});

const heroDetail = {
  hero: {
    id: 'hero-gottfried',
    slug: 'gottfried',
    name: 'Готфрид «Гёц» фон Криглихинген',
    nameEn: null,
    points: 40,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    factionId: 'faction-krigmark',
    factionSlug: 'krigmark',
    factionName: 'Кригмарк',
    domainSlug: 'death',
    unitCount: 5,
    spellCount: 5,
    equipmentCount: 0,
    cardName: 'Готфрид «Гёц» фон Криглихинген',
    health: 24,
    defenseDice: 3,
    agilityDice: 2,
    moveStep: 4,
    moveRun: 8,
    size: 'medium',
    faith: [],
    actions: [],
    abilities: [],
    keywords: ['персонаж'],
  },
  units: [
    unit('alchemist', 'Некро-Алхимик', 17, 2, 1),
    unit('immortal', 'Бессмертный', 33, 3, 2),
    unit('jagdzombie', 'Ягдзомби', 15, 3, 3),
    unit('stosskrieger_2', 'Штосскригер с пусковым стрелометом', 43, 2, 4),
    unit('footsoldier_mace', 'Рядовой с Булавой', 19, 5, 5),
  ],
  companions: [
    {
      slug: 'homunculus',
      name: 'Гомункул Помощник',
      points: 2,
      parentSlug: 'alchemist',
      parentName: 'Некро-Алхимик',
      parentWeight: 1,
      limit: 2,
      weight: 1,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      cardName: 'Гомункул Помощник',
      health: 4,
      defenseDice: 1,
      agilityDice: 3,
      moveStep: 4,
      moveRun: 8,
      size: 'small',
      faith: [],
      actions: [],
      abilities: [],
      keywords: [],
    },
  ],
  spells: [
    spell('unlife', 'Не-Жизнь', 3, 1),
    spell('approach_of_doom', 'Приближение Рока', 2, 2),
    spell('restlessness', 'Неупокоение', 2, 3),
    spell('denial', 'Отказ', 2, 4),
    spell('return', 'Возвращение', 1, 5),
  ],
  equipment: [],
} as unknown as HeroDetailDto;

const official = {
  code: 'TK1GY',
  roster: {
    name: 'Безымянный отряд',
    points_overall: 300,
    structure: {
      max_points: 300,
      point_cost: 300,
      domain: { tech_name: 'death' },
      faction: { tech_name: 'krigmark' },
      hero: { tech_name: 'gottfried' },
      units: [
        { tech_name: 'alchemist', quantity: 2 },
        { tech_name: 'homunculus', quantity: 3 },
        { tech_name: 'immortal', quantity: 2 },
        { tech_name: 'jagdzombie', quantity: 2 },
        { tech_name: 'stosskrieger_2', quantity: 2 },
        { tech_name: 'footsoldier_mace', quantity: 2 },
      ],
      spells: [
        { tech_name: 'unlife', quantity: 3 },
        { tech_name: 'approach_of_doom', quantity: 2 },
        { tech_name: 'restlessness', quantity: 2 },
        { tech_name: 'denial', quantity: 2 },
        { tech_name: 'return', quantity: 1 },
      ],
      equipment: [],
    },
  },
} as unknown as OfficialRosterDto;

const catalog = {
  listDomains: async () => [
    {
      id: 'domain-death',
      slug: 'death',
      name: 'Смерть',
      imageUrl: null,
      sortOrder: 1,
      factionCount: 1,
    },
  ],
  listFactions: async () => [
    {
      id: 'faction-krigmark',
      slug: 'krigmark',
      name: 'Кригмарк',
      description: null,
      imageUrl: null,
      domainId: 'domain-death',
      domainSlug: 'death',
      sortOrder: 1,
      heroCount: 1,
    },
  ],
  loadHero: async () => heroDetail,
};

const result = await importOfficialRoster(official, catalog);

const fail = (message: string): never => {
  throw new Error(message);
};

if (result.selection.heroSlug !== 'gottfried') {
  fail(`Ожидался лидер gottfried, получен ${result.selection.heroSlug ?? '—'}`);
}
if (selectionPoints(result.selection) !== 300 || result.selection.formatPoints !== 300) {
  fail(
    `Ожидался ростер на 300 очков, получено ${selectionPoints(result.selection)}/${result.selection.formatPoints}`,
  );
}
if (selectionUnitCount(result.selection) !== 13) {
  fail(`Ожидалось 13 моделей, получено ${selectionUnitCount(result.selection)}`);
}
if (selectionSpellCount(result.selection) !== 10 || result.spellsAdded !== 0) {
  fail(
    `Десять карт из armybuilder должны импортироваться без добора (карт ${selectionSpellCount(result.selection)}, добавлено ${result.spellsAdded})`,
  );
}
const unlife = result.selection.spells.find(item => item.slug === 'unlife');
if (unlife?.quantity !== 3) {
  fail('Не сохранилось количество карты «Не-Жизнь»');
}
if (result.problems.length > 0) {
  fail(`Ростер не должен иметь проблем: ${result.problems.join(' ')}`);
}
if (result.unmapped.length > 0) {
  fail(`Не должно быть несопоставленных карточек: ${result.unmapped.join(', ')}`);
}

// Устаревший локальный лимит (1) не должен терять дубликаты из armybuilder.
const stale = await importOfficialRoster(official, {
  ...catalog,
  loadHero: async () =>
    ({
      ...heroDetail,
      spells: heroDetail.spells.map(item => ({ ...item, limit: 1 })),
    }) as unknown as HeroDetailDto,
});
if (
  selectionSpellCount(stale.selection) !== 10 ||
  stale.selection.spells.find(item => item.slug === 'unlife')?.quantity !== 3 ||
  stale.spellsAdded !== 0
) {
  fail(
    `Устаревший лимит сломал импорт: карт ${selectionSpellCount(stale.selection)}, ` +
      `«Не-Жизнь» ${stale.selection.spells.find(item => item.slug === 'unlife')?.quantity}, ` +
      `добрано ${stale.spellsAdded}`,
  );
}

console.log('OK: импорт отряда с готовой колодой Богов');

const short = await importOfficialRoster({
  ...official,
  roster: {
    ...official.roster,
    structure: {
      ...official.roster.structure,
      units: [{ tech_name: 'stosskrieger_two', quantity: 3 }],
    },
  },
}, catalog);
assert.deepEqual(short.unmapped, []);
assert.equal(short.selection.units[0]?.slug, 'stosskrieger_2');
assert.equal(short.selection.units[0]?.quantity, 2);
assert.equal(short.problems.length, 1);
assert.match(short.problems[0]!, /запрошено 3, добавлено 2.*лимит: 2/i);
