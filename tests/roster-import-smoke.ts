import { importOfficialRoster } from '../src/lib/rosterImport';
import { selectionPoints, selectionSpellCount } from '../src/lib/rosterRules';
import type { HeroDetailDto, OfficialRosterDto } from '../src/lib/api';

const heroDetail = {
  hero: {
    id: 'hero-gottfried',
    slug: 'gottfried_iron_hand',
    name: 'Готфрид, Железная Длань',
    nameEn: null,
    points: 12,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    factionId: 'faction-krigmark',
    factionSlug: 'krigmark',
    factionName: 'Кригмарк',
    domainSlug: 'death',
    unitCount: 6,
    spellCount: 10,
    equipmentCount: 3,
    cardName: 'Готфрид, Железная Длань',
    health: 20,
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
    {
      optionId: 'unit-reaper',
      unitId: 'reaper',
      slug: 'stormtrooper_reaper',
      name: 'Окопный Жнец',
      points: 22,
      limit: 2,
      weight: 1,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
    },
    {
      optionId: 'unit-reaper-sergant',
      unitId: 'reaper-sergant',
      slug: 'stormtrooper_reaper_sergant',
      name: 'Фельдфебель Жнецов',
      points: 26,
      limit: 1,
      weight: 2,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
    },
    {
      optionId: 'unit-storm-sergant',
      unitId: 'storm-sergant',
      slug: 'stormtrooper_sergant',
      name: 'Фельдфебель Штурмтруперов',
      points: 29,
      limit: 1,
      weight: 3,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
    },
    {
      optionId: 'unit-verena',
      unitId: 'verena',
      slug: 'twins_verena',
      name: 'Верена Бальдауф',
      points: 60,
      limit: 1,
      weight: 4,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
    },
    {
      optionId: 'unit-alchemist',
      unitId: 'alchemist',
      slug: 'alchemist',
      name: 'Некро-Алхимик',
      points: 17,
      limit: 2,
      weight: 5,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
    },
  ],
  companions: [
    {
      slug: 'homunculus',
      name: 'Гомункул Помощник',
      points: 2,
      parentSlug: 'alchemist',
      parentName: 'Некро-Алхимик',
      parentWeight: 5,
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
  spells: Array.from({ length: 10 }, (_, index) => ({
    optionId: `spell-${index}`,
    spellId: `spell-${index}`,
    slug: `death_spell_${index}`,
    name: `Карта Смерти ${index + 1}`,
    limit: 1,
    weight: index + 1,
    domainSlug: 'death',
    imageUrl: null,
    faithCost: 1,
    rarity: 'common',
    tags: ['Смерть'],
    conditionText: null,
    effectText: null,
  })),
  equipment: [
    {
      optionId: 'equipment-serum',
      equipmentId: 'serum',
      slug: 'improved_serum',
      name: 'Усиленная Сыворотка',
      points: 4,
      limit: 1,
      weight: 1,
      imageUrl: null,
      tags: ['Верена Бальдауф', 'Вольф Бальдауф'],
      effectText: null,
    },
    {
      optionId: 'equipment-healing',
      equipmentId: 'healing',
      slug: 'healing_potion',
      name: 'Зелье Исцеления Ран',
      points: 2,
      limit: 1,
      weight: 2,
      imageUrl: null,
      tags: [],
      effectText: null,
    },
    {
      optionId: 'equipment-fate',
      equipmentId: 'fate',
      slug: 'fate_cards',
      name: 'Карты Судьбы',
      points: 2,
      limit: 1,
      weight: 3,
      imageUrl: null,
      tags: [],
      effectText: null,
    },
  ],
} as unknown as HeroDetailDto;

const official = {
  code: 'TEST1',
  roster: {
    name: 'Тестовый Криг',
    points_overall: 200,
    structure: {
      max_points: 200,
      point_cost: 200,
      domain: { tech_name: 'death' },
      faction: { tech_name: 'krigmark' },
      hero: { tech_name: 'gottfried_iron_hand' },
      units: [
        // Дефис вместо подчёркивания: импорт должен сопоставить слаг.
        { tech_name: 'stormtrooper-reaper', quantity: 2 },
        { tech_name: 'stormtrooper_reaper_sergant', quantity: 1 },
        { tech_name: 'stormtrooper_sergant', quantity: 1 },
        { tech_name: 'twins_verena', quantity: 1 },
        { tech_name: 'alchemist', quantity: 1 },
        { tech_name: 'homunculus', quantity: 2 },
      ],
      // Официальный конструктор не хранит Карты Богов — их добирает игра.
      spells: [],
      equipment: [
        { tech_name: 'improved_serum', quantity: 1 },
        { tech_name: 'healing_potion', quantity: 1 },
        { tech_name: 'fate_cards', quantity: 1 },
      ],
    },
  },
} as unknown as OfficialRosterDto;

const result = await importOfficialRoster(official, {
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
  loadHero: async slug => {
    if (slug !== 'gottfried_iron_hand') {
      throw new Error(`Неожиданный лидер: ${slug}`);
    }
    return heroDetail;
  },
});

const selection = result.selection;
const fail = (message: string): never => {
  throw new Error(message);
};

if (selection.domainSlug !== 'death' || selection.domainName !== 'Смерть') {
  fail('Домен импортирован неверно');
}
if (selection.factionSlug !== 'krigmark' || selection.heroSlug !== 'gottfried_iron_hand') {
  fail('Фракция или лидер импортированы неверно');
}
if (selection.formatPoints !== 200) {
  fail(`Ожидался формат 200, получен ${selection.formatPoints}`);
}
if (selectionPoints(selection) !== 200) {
  fail(`Ожидалось 200 очков, получено ${selectionPoints(selection)}`);
}
if (result.unmapped.length > 0) {
  fail(`Неожиданные несопоставленные карточки: ${result.unmapped.join(', ')}`);
}

const reaper = selection.units.find(unit => unit.slug === 'stormtrooper_reaper');
if (reaper?.quantity !== 2) {
  fail('Юнит с дефисом в tech_name не сопоставился или потерял количество');
}
if (selection.units.find(unit => unit.slug === 'alchemist')?.quantity !== 1) {
  fail('Некро-Алхимик не импортирован');
}
if (selection.companions.find(unit => unit.slug === 'homunculus')?.quantity !== 2) {
  fail('Гомункулы не импортированы');
}
if (selection.equipment.length !== 3) {
  fail('Снаряжение импортировано не полностью');
}
if (selection.equipment.some(item => item.bearers.length === 0)) {
  fail('У импортированного снаряжения не назначен носитель');
}
const serum = selection.equipment.find(item => item.slug === 'improved_serum');
if (serum?.bearers[0]?.name !== 'Верена Бальдауф') {
  fail(
    `Усиленная Сыворотка назначена не тому носителю: ${serum?.bearers[0]?.name ?? '—'}`,
  );
}
if (selectionSpellCount(selection) !== 10 || result.spellsAdded !== 10) {
  fail(
    `Карты Богов должны добираться до 10 (получено ${selectionSpellCount(selection)}, добавлено ${result.spellsAdded})`,
  );
}
if (result.problems.length > 0) {
  fail(`Готовый ростер не должен иметь проблем: ${result.problems.join(' ')}`);
}

console.log('OK: импорт отряда armybuilder по коду');
