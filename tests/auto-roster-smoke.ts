import {
  autoBuildRoster,
  type AutoRosterCatalog,
} from '../src/lib/autoRoster';
import {
  selectionPoints,
  selectionSpellCount,
  selectionUnitCount,
  selectionProblems,
} from '../src/lib/rosterRules';
import { emptyAgentPriors, emptyRatePrior } from '../src/lib/agentPriors';
import type {
  DomainDto,
  FactionDto,
  HeroDetailDto,
  HeroSummaryDto,
  UnitActionDto,
} from '../src/lib/api';

const domain = (slug: string, name: string): DomainDto => ({
  id: slug,
  slug,
  name,
  imageUrl: null,
  sortOrder: 1,
  factionCount: 1,
});

const faction = (
  slug: string,
  name: string,
  domainSlug: string,
): FactionDto => ({
  id: slug,
  slug,
  name,
  description: null,
  imageUrl: null,
  domainId: domainSlug,
  domainSlug,
  sortOrder: 1,
  heroCount: 2,
});

const action = (
  id: string,
  kind: 'meleeAttack' | 'rangedAttack' | 'action',
  damage: number,
): UnitActionDto => ({
  id,
  source: 'front',
  row: 1,
  sortOrder: 1,
  name: kind === 'rangedAttack' ? 'Выстрел' : 'Удар',
  kind,
  timeCost: 1,
  range: kind === 'rangedAttack' ? 3 : 1,
  damage,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: [],
  text: null,
});

const heroSummary = (
  slug: string,
  name: string,
  factionSlug: string,
  factionName: string,
  domainSlug: string,
  points: number,
): HeroSummaryDto => ({
  id: slug,
  slug,
  name,
  nameEn: null,
  points,
  imageUrl: null,
  cardImageUrl: null,
  cardBackImageUrl: null,
  factionId: factionSlug,
  factionSlug,
  factionName,
  domainSlug,
  unitCount: 3,
  spellCount: 12,
  equipmentCount: 2,
});

const heroDetail = (
  summary: HeroSummaryDto,
  kind: 'melee' | 'ranged',
  factionName: string,
): HeroDetailDto => ({
  hero: {
    ...summary,
    cardName: summary.name,
    health: 10,
    defenseDice: 2,
    agilityDice: 0,
    moveStep: 3,
    moveRun: 6,
    size: 'infantry',
    faith: [],
    actions: [action(`${summary.slug}-hero`, kind === 'ranged' ? 'rangedAttack' : 'meleeAttack', 2)],
    abilities: [],
    keywords: ['ПЕРСОНАЖ'],
  },
  units: [
    {
      optionId: `${summary.slug}-unit-1`,
      unitId: `${summary.slug}-unit-1`,
      slug: `${summary.slug}-unit-1`,
      name: `${factionName}: воин`,
      points: 60,
      limit: 2,
      weight: 1,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      cardName: null,
      health: 8,
      defenseDice: 1,
      agilityDice: 0,
      moveStep: 3,
      moveRun: 6,
      size: 'infantry',
      faith: [],
      actions: [action(`${summary.slug}-u1`, 'meleeAttack', 2)],
      abilities: [],
      keywords: [],
      requires: [],
    },
    {
      optionId: `${summary.slug}-unit-2`,
      unitId: `${summary.slug}-unit-2`,
      slug: `${summary.slug}-unit-2`,
      name: `${factionName}: стрелок`,
      points: 70,
      limit: 1,
      weight: 2,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      cardName: null,
      health: 6,
      defenseDice: 1,
      agilityDice: 1,
      moveStep: 3,
      moveRun: 6,
      size: 'infantry',
      faith: [],
      actions: [action(`${summary.slug}-u2`, 'rangedAttack', 2)],
      abilities: [],
      keywords: [],
      requires: [],
    },
  ],
  companions: [],
  spells: Array.from({ length: 12 }, (_, index) => ({
    optionId: `${summary.slug}-spell-${index}`,
    spellId: `${summary.slug}-spell-${index}`,
    slug: `${summary.slug}-spell-${index}`,
    name: `Карта ${index + 1}`,
    limit: 1,
    weight: index,
    domainSlug: summary.domainSlug,
    imageUrl: null,
    faithCost: 1,
    rarity: index === 0 ? 'rare' : null,
    tags: [],
    conditionText: null,
    effectText: index % 3 === 0 ? 'Нанесите урон.' : 'Дайте защиту.',
  })),
  equipment: [
    {
      optionId: `${summary.slug}-eq`,
      equipmentId: `${summary.slug}-eq`,
      slug: `${summary.slug}-eq`,
      name: 'Щит',
      points: 20,
      limit: 1,
      weight: 1,
      imageUrl: null,
      tags: [],
      effectText: '+1 Защиты.',
    },
  ],
});

const domains = [domain('life', 'Жизнь'), domain('death', 'Смерть')];
const factions = [
  faction('bright', 'Светлые', 'life'),
  faction('weak', 'Слабые', 'life'),
  faction('dark', 'Тёмные', 'death'),
];
const heroSummaries = [
  heroSummary('hero-bright', 'Светлый Лидер', 'bright', 'Светлые', 'life', 100),
  {
    ...heroSummary('hero-weak', 'Слабый Лидер', 'weak', 'Слабые', 'life', 60),
    unitCount: 1,
    spellCount: 10,
    equipmentCount: 0,
  },
  heroSummary('hero-dark', 'Тёмный Лидер', 'dark', 'Тёмные', 'death', 90),
];
const details = new Map<string, HeroDetailDto>(
  heroSummaries.map((summary, index) => [
    summary.slug,
    heroDetail(summary, index === 0 ? 'melee' : 'ranged', summary.factionName),
  ]),
);
const weakSummary = heroSummaries.find(hero => hero.slug === 'hero-weak')!;
const weakDetail = details.get('hero-weak')!;
weakDetail.units = weakDetail.units.slice(0, 1).map(unit => ({
  ...unit,
  points: 80,
  limit: 1,
}));
weakDetail.spells = weakDetail.spells.slice(0, 10);
weakDetail.equipment = [];
details.set(weakSummary.slug, weakDetail);

const catalog: AutoRosterCatalog = {
  listDomains: async () => domains,
  listFactions: async domainSlug =>
    factions.filter(item => !domainSlug || item.domainSlug === domainSlug),
  listHeroes: async factionSlug =>
    heroSummaries.filter(item => !factionSlug || item.factionSlug === factionSlug),
  loadHero: async heroSlug => {
    const detail = details.get(heroSlug);
    if (!detail) throw new Error(`Нет героя ${heroSlug}`);
    return detail;
  },
};

const auto = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog,
  seed: 1,
  scenario: 'meetingEngagement',
  hazard: 'flame',
});
console.log('Автоподбор:', auto.explanation.join(' '));
if (auto.problems.length > 0) {
  throw new Error(`Автоподбор собрал некорректный ростер: ${auto.problems.join(' ')}`);
}
if (
  !auto.selection.heroSlug ||
  selectionUnitCount(auto.selection) === 0 ||
  selectionSpellCount(auto.selection) !== 10
) {
  throw new Error('Автоподбор не заполнил лидера, юнитов или Карты Богов');
}
if (selectionPoints(auto.selection) > 300) {
  throw new Error('Автоподбор превысил бюджет');
}
if (auto.explanation.length < 5) {
  throw new Error('Автоподбор не объяснил выбор');
}
if (auto.selection.factionSlug !== 'bright') {
  throw new Error(
    `Автоподбор выбрал не лучшую фракцию домена: ${auto.selection.factionSlug}`,
  );
}

const domainOnly = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog,
  domainSlug: 'life',
});
if (domainOnly.selection.domainSlug !== 'life') {
  throw new Error('Автоподбор перевыбрал явно заданный домен');
}
if (domainOnly.selection.factionSlug !== 'bright') {
  throw new Error(
    `При заданном домене выбрана не лучшая фракция: ${domainOnly.selection.factionSlug}`,
  );
}

const lockedUnit = auto.selection.units[0]!;
const lockedSpell = auto.selection.spells[0]!;
const filled = await autoBuildRoster({
  mode: 'fill',
  formatPoints: 300,
  catalog,
  heroSlug: auto.selection.heroSlug,
  base: {
    ...auto.selection,
    units: [{ ...lockedUnit, quantity: 1 }],
    spells: [{ ...lockedSpell, quantity: 1 }],
    equipment: [],
  },
});
if (filled.problems.length > 0) {
  throw new Error(`Частичный подбор некорректен: ${filled.problems.join(' ')}`);
}
if (
  filled.selection.heroSlug !== auto.selection.heroSlug ||
  !filled.selection.units.some(unit => unit.slug === lockedUnit.slug) ||
  !filled.selection.spells.some(spell => spell.slug === lockedSpell.slug)
) {
  throw new Error('Частичный подбор не сохранил зафиксированные выборы');
}
if (selectionSpellCount(filled.selection) !== 10) {
  throw new Error('Частичный подбор не добрал Карты Богов');
}

// Все доступные лидеры проходят сборку при минимальном бюджете.
for (const summary of heroSummaries) {
  const result = await autoBuildRoster({
    mode: 'auto',
    formatPoints: 220,
    catalog,
    heroSlug: summary.slug,
  });
  if (result.problems.length > 0) {
    throw new Error(
      `Лидер ${summary.slug}: ${result.problems.join(' ')}`,
    );
  }
}
if (selectionProblems(auto.selection).length > 0) {
  throw new Error('Итоговый ростер не проходит общую проверку');
}

const priors = emptyAgentPriors();
priors.source.battles = 50;
priors.factions.bright = {
  ...emptyRatePrior(),
  battles: 50,
  wins: 40,
  winRate: 0.8,
  shrunkWinRate: 0.78,
  confidence: 1,
};
priors.factions.weak = {
  ...emptyRatePrior(),
  battles: 50,
  wins: 10,
  winRate: 0.2,
  shrunkWinRate: 0.22,
  confidence: 1,
};
const withPriors = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog,
  domainSlug: 'life',
  priors,
});
if (
  withPriors.problems.length > 0 ||
  !withPriors.explanation.some(line => line.includes('приоры'))
) {
  throw new Error('Автоподбор не использовал приоры из прошлых партий');
}

// Карты Богов должны соответствовать приверженностям отряда: дорогая
// карта при одном источнике Веры и карта чужого домена проигрывают
// доступным дешёвым картам.
const faithDetail = JSON.parse(
  JSON.stringify(details.get('hero-bright')),
) as HeroDetailDto;
faithDetail.hero.faith = ['life'];
faithDetail.units = faithDetail.units.map(unit => ({
  ...unit,
  faith: ['life'],
}));
const cheap = faithDetail.spells.slice(1, 11).map(spell => ({
  ...spell,
  domainSlug: 'life',
  faithCost: 1,
  rarity: null,
  effectText: 'Дайте защиту.',
}));
const expensive = {
  ...faithDetail.spells[0]!,
  slug: 'hero-bright-expensive',
  name: 'Дорогая карта',
  domainSlug: 'life',
  faithCost: 15,
  rarity: 'legendary',
  effectText: 'Нанесите урон.',
};
const foreign = {
  ...faithDetail.spells[0]!,
  slug: 'hero-bright-foreign',
  name: 'Чужая карта',
  domainSlug: 'death',
  faithCost: 1,
  effectText: 'Нанесите урон.',
};
faithDetail.spells = [expensive, foreign, ...cheap];
const faithCatalog: AutoRosterCatalog = {
  ...catalog,
  loadHero: async heroSlug =>
    heroSlug === 'hero-bright'
      ? faithDetail
      : catalog.loadHero(heroSlug),
};
const faithAware = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog: faithCatalog,
  domainSlug: 'life',
  factionSlug: 'bright',
  heroSlug: 'hero-bright',
  seed: 1,
});
if (
  faithAware.problems.length > 0 ||
  selectionSpellCount(faithAware.selection) !== 10
) {
  throw new Error('Автоподбор с приверженностями не собрал Карты Богов');
}
const chosenSpells = faithAware.selection.spells.map(spell => spell.slug);
if (
  chosenSpells.includes('hero-bright-expensive') ||
  chosenSpells.includes('hero-bright-foreign')
) {
  throw new Error(
    'Автоподбор взял карту без достаточных источников Веры',
  );
}

// Колода должна покрывать разные окна, а не набираться из карт одного типа.
const coverageDetail = JSON.parse(
  JSON.stringify(details.get('hero-bright')),
) as HeroDetailDto;
coverageDetail.hero.faith = ['life'];
coverageDetail.units = coverageDetail.units.map(unit => ({
  ...unit,
  faith: ['life'],
}));
const windowConditions = [
  'В начале Активации Союзной Миниатюры.',
  'Перед совершением броска кубиков Защиты.',
  'В конце Хода.',
];
coverageDetail.spells = coverageDetail.spells.map((spell, index) => ({
  ...spell,
  domainSlug: 'life',
  faithCost: 1,
  conditionText:
    windowConditions[index] ??
    'Перед совершением броска кубиков Атаки.',
  effectText: 'Нанесите урон.',
}));
const coverageCatalog: AutoRosterCatalog = {
  ...catalog,
  loadHero: async heroSlug =>
    heroSlug === 'hero-bright'
      ? coverageDetail
      : catalog.loadHero(heroSlug),
};
const covered = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog: coverageCatalog,
  domainSlug: 'life',
  factionSlug: 'bright',
  heroSlug: 'hero-bright',
  seed: 1,
});
const coveredConditions = covered.selection.spells
  .map(spell => spell.conditionText ?? '')
  .join(' | ');
for (const condition of windowConditions) {
  if (!coveredConditions.includes(condition)) {
    throw new Error(
      `Колода не покрывает окно «${condition}»: ${coveredConditions}`,
    );
  }
}

console.log('OK: автоподбор ростера и частичные ограничения');
