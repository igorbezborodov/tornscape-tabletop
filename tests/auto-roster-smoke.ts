import { missionTrials } from '../src/lib/missionTrials';
import {
  autoBuildRoster,
  faithForecast,
  completeSpellDeck,
  refineSpellDeck,
  prioryReserve,
  rosterTrials,
  rosterStrengthScore,
  type AutoRosterCatalog,
} from '../src/lib/autoRoster';
import {
  expandUnitsForBattle,
  spellQuantityOf,
  createEmptySelection,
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
  heroSummary(
    'hero-bright-2',
    'Второй Светлый Лидер',
    'bright',
    'Светлые',
    'life',
    100,
  ),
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
if (auto.selection.factionSlug !== 'dark' || selectionPoints(auto.selection) !== 300 ||
    !auto.selection.equipment.length) {
  throw new Error(
    `Авто не сравнило полные составы разных доменов с учётом щита: ${auto.selection.factionSlug}`,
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

// Без явной фракции кандидаты-лидеры собираются по всем фракциям домена.
const heroListCalls = new Map<string, number>();
const countingCatalog: AutoRosterCatalog = {
  ...catalog,
  listHeroes: async factionSlug => {
    if (factionSlug) {
      heroListCalls.set(
        factionSlug,
        (heroListCalls.get(factionSlug) ?? 0) + 1,
      );
    }
    return catalog.listHeroes(factionSlug);
  },
};
const crossFaction = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog: countingCatalog,
  domainSlug: 'life',
});
if (crossFaction.problems.length > 0) {
  throw new Error(
    `Кросс-фракционный подбор некорректен: ${crossFaction.problems.join(' ')}`,
  );
}
if (heroListCalls.get('weak') !== 1 || heroListCalls.get('bright') !== 1 || heroListCalls.has('dark')) {
  throw new Error('Нужно запросить каждую фракцию выбранного домена ровно один раз');
}

// Приор лидера влияет и на кандидатов, и на итоговый выбор.
const heroPriors = emptyAgentPriors();
heroPriors.heroes = {
  'bright:hero-bright-2': {
    ...emptyRatePrior(),
    name: 'Второй Светлый Лидер',
    factionSlug: 'bright',
    slug: 'hero-bright-2',
    battles: 50,
    wins: 45,
    winRate: 0.9,
    shrunkWinRate: 0.87,
    confidence: 1,
  },
};
const priorHero = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog,
  domainSlug: 'life',
  factionSlug: 'bright',
  priors: heroPriors,
  seed: 1,
});
if (
  priorHero.problems.length > 0 ||
  priorHero.selection.heroSlug !== 'hero-bright-2'
) {
  throw new Error(
    `Приор лидера не учтён: выбран ${priorHero.selection.heroSlug}`,
  );
}

// Приор Карты Богов помогает выбрать конкретную карту в колоду.
const spellPriors = emptyAgentPriors();
spellPriors.spells = {
  'hero-bright-spell-11': {
    ...emptyRatePrior(),
    name: 'Карта 12',
    slug: 'hero-bright-spell-11',
    battles: 50,
    wins: 48,
    winRate: 0.96,
    shrunkWinRate: 0.93,
    confidence: 1,
  },
};
const priorSpell = await autoBuildRoster({
  mode: 'auto',
  formatPoints: 300,
  catalog,
  domainSlug: 'life',
  factionSlug: 'bright',
  heroSlug: 'hero-bright',
  priors: spellPriors,
  seed: 1,
});
if (
  priorSpell.problems.length > 0 ||
  !priorSpell.selection.spells.some(
    spell => spell.slug === 'hero-bright-spell-11',
  )
) {
  throw new Error('Приор Карты Богов не повлиял на колоду');
}

const darkBase = {
  ...createEmptySelection(300),
  domainSlug: 'death',
  factionSlug: 'dark',
};
const dark = await autoBuildRoster({
  mode: 'fill', catalog, formatPoints: 300, base: darkBase,
});
if (dark.problems.length || dark.selection.heroSlug !== 'hero-dark') {
  throw new Error('Дополнение сменило выбранную фракцию без лидера');
}
const rebuilt = await autoBuildRoster({
  mode: 'auto', catalog, formatPoints: 300, seed: 1,
  scenario: 'meetingEngagement', hazard: 'flame',
  base: domainOnly.selection,
  domainSlug: 'life', factionSlug: 'bright', heroSlug: domainOnly.selection.heroSlug,
});
if (JSON.stringify(rebuilt.selection) !== JSON.stringify(auto.selection)) {
  throw new Error('Авто должно начинать с пустого ростера независимо от ручного выбора');
}

// Разнообразие применяется только к полным, корректным составам.
const recent: string[] = [];
for (let index = 0; index < 3; index++) {
  const options = {
    mode: 'auto' as const, catalog, formatPoints: 300, seed: 1, recentHeroSlugs: recent,
  };
  const result = await autoBuildRoster(options);
  const repeat = await autoBuildRoster(options);
  const hero = result.selection.heroSlug;
  if (!hero || result.problems.length || recent.includes(hero) || hero === 'hero-weak' ||
      JSON.stringify(result.selection) !== JSON.stringify(repeat.selection)) {
    throw new Error('Ротация должна быть воспроизводимой и выбирать разных сильных лидеров');
  }
  recent.unshift(hero);
}
const onlyDark = await autoBuildRoster({
  mode: 'auto', catalog, formatPoints: 300, seed: 1, recentHeroSlugs: recent, factionSlug: 'dark',
});
if (onlyDark.selection.heroSlug !== 'hero-dark' || onlyDark.problems.length) {
  throw new Error('История заблокировала единственного доступного лидера');
}
const pinned = await autoBuildRoster({
  mode: 'fill', catalog, formatPoints: 300, seed: 1, recentHeroSlugs: recent, base: dark.selection,
});
if (pinned.selection.heroSlug !== 'hero-dark' || pinned.problems.length) {
  throw new Error('При дополнении ротация сменила ручного лидера');
}
const seeded = new Set<string>();
for (let seed = 1; seed <= 12; seed++) {
  const result = await autoBuildRoster({ mode: 'auto', formatPoints: 300, catalog, seed });
  if (result.problems.length || !result.selection.heroSlug || result.selection.heroSlug === 'hero-weak') {
    throw new Error('Ради разнообразия взят слабый или недопустимый ростер');
  }
  seeded.add(result.selection.heroSlug);
}
if (seeded.size < 2) throw new Error('Сид не влияет на выбор лидера');

const darkDetail = details.get('hero-dark')!;
const requiredUnit = darkDetail.units[0]!;
const manual = {
  ...dark.selection,
  formatPoints: 180,
  units: [],
  spells: dark.selection.spells.slice(-1),
  equipment: [{
    ...darkDetail.equipment[0]!,
    quantity: 1,
    tags: [requiredUnit.name],
    bearers: [],
  }],
};
const beforeFill = JSON.stringify(manual);
const equipped = await autoBuildRoster({
  mode: 'fill', catalog, formatPoints: 180, base: manual,
});
if (
  equipped.problems.length || equipped.selection.heroSlug !== 'hero-dark' ||
  equipped.selection.equipment[0]?.bearers[0]?.slug !== 'unit:' + requiredUnit.slug ||
  !equipped.selection.spells.some(card => card.slug === manual.spells[0]!.slug) ||
  JSON.stringify(manual) !== beforeFill
) {
  throw new Error('Дополнение должно подобрать носителя и сохранить ручной выбор');
}
const expanded = await autoBuildRoster({
  mode: 'fill', catalog, formatPoints: 300, base: equipped.selection,
});
if (expanded.problems.length ||
    expanded.selection.equipment[0]?.bearers[0]?.slug !== 'unit:' + requiredUnit.slug ||
    selectionPoints(expanded.selection) <= selectionPoints(equipped.selection)) {
  throw new Error('Повторное дополнение изменило носителя или не использовало новый бюджет');
}
const overBudget = await autoBuildRoster({
  mode: 'fill', catalog, formatPoints: 100, base: equipped.selection,
});
if (!overBudget.problems.length || !overBudget.selection.units.length ||
    !overBudget.selection.equipment.length) {
  throw new Error('Дополнение не должно удалять ручной выбор при нехватке очков');
}

// За одинаковую цену профиль задач предпочитает скорость, оборонительный — защиту.
const template = darkDetail.units[0]!;
const specialists = [
  { ...template, slug: 'runner', moveRun: 10, moveStep: 5, defenseDice: 0 },
  { ...template, slug: 'guard', moveRun: 2, moveStep: 1, defenseDice: 3 },
];
const profileCatalog: AutoRosterCatalog = {
  ...catalog,
  loadHero: async () => ({ ...darkDetail, units: specialists, equipment: [] }),
};
for (const mode of ['auto', 'fill'] as const) {
  for (const profile of ['defensive', 'objective'] as const) {
    const result = await autoBuildRoster({
      mode, profile, formatPoints: 150, catalog: profileCatalog,
      heroSlug: 'hero-dark', base: mode === 'fill' ? darkBase : undefined,
    });
    const expected = profile === 'defensive' ? 'guard' : 'runner';
    if (result.problems.length || result.selection.units[0]?.slug !== expected) {
      throw new Error(`Профиль ${profile} не учтён в режиме ${mode}`);
    }
  }
}

const generator = { id: 'generator', name: 'ГЕНЕРАТОР МОЛНИЙ', sortOrder: 1, text: '' };
const condenser = {
  ...template, slug: 'condenser', name: 'Конденсатор Молний', quantity: 1,
  abilities: [{ ...generator, name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ' }],
  actions: [action('bolt', 'rangedAttack', 5)], points: 10, limit: 3,
};
const equipmentCatalog: AutoRosterCatalog = {
  ...catalog,
  loadHero: async () => ({
    ...darkDetail,
    units: [condenser, { ...template, limit: 1 }, {
      ...template, slug: 'generator', limit: 1, abilities: [generator],
    }],
    equipment: [],
  }),
};
const supported = await autoBuildRoster({
  mode: 'fill', formatPoints: 180, catalog: equipmentCatalog,
  base: { ...dark.selection, equipment: [], units: [condenser] },
});
if (supported.problems.length || !supported.selection.units.some(unit => unit.slug === 'generator') ||
    supported.selection.units.find(unit => unit.slug === 'condenser')?.quantity !== 1) {
  throw new Error('Вместо генератора к ручному Конденсатору добавлены лишние предметы');
}

const shield = darkDetail.equipment[0]!;
const gearCatalog: AutoRosterCatalog = {
  ...catalog,
  loadHero: async () => ({
    ...darkDetail,
    units: [{ ...template, limit: 1 }],
    equipment: [
      { ...shield, slug: 'heavy', points: 30, effectText: 'Защита и жизнь' },
      { ...shield, slug: 'light', points: 15, effectText: 'Защита', limit: 2 },
    ],
  }),
};
const paired = await autoBuildRoster({
  mode: 'auto', heroSlug: 'hero-dark', formatPoints: 180, catalog: gearCatalog,
});
const pair = paired.selection.equipment[0];
if (paired.problems.length || pair?.slug !== 'light' || pair.quantity !== 2 ||
    new Set(pair.bearers.map(b => b.slug)).size !== 2) {
  throw new Error('Вместо выгодной пары предметов взят один дорогой');
}
const fixedBearer = pair.bearers[1]!;
const restored = await autoBuildRoster({
  mode: 'fill', formatPoints: 180, catalog: gearCatalog,
  base: { ...paired.selection, equipment: [{ ...pair, quantity: 1, bearers: [fixedBearer] }] },
});
if (restored.problems.length || restored.selection.equipment[0]?.quantity !== 2 ||
    restored.selection.equipment[0]?.bearers[0]?.slug !== fixedBearer.slug) {
  throw new Error('Дособранный комплект потерял ручное назначение');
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
const faithFill = await autoBuildRoster({
  mode: 'fill',
  formatPoints: 160,
  base: {
    ...faithAware.selection, units: [], companions: [], equipment: [],
    spells: [{ ...foreign, quantity: 1 }],
  },
  catalog: {
    ...faithCatalog,
    loadHero: async () => ({
      ...faithDetail,
      units: specialists.map((unit, i) => ({ ...unit, faith: [i === 0 ? 'death' : 'life'] })),
    }),
  },
});
if (faithFill.problems.length || faithFill.selection.units[0]?.slug !== 'runner' ||
    !faithFill.selection.spells.some(card => card.slug === foreign.slug)) {
  throw new Error('Дополнение не подобрало источник Веры под закреплённую карту');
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

// Один и тот же ремонтник бывает и юнитом, и спутником. Без Машины
// он не должен вытеснять снаряжение только за счёт роли поддержки.
const mechanic = {
  slug: 'homunculus_engineer', name: 'Ремонтник', points: 10, limit: 2, quantity: 1,
  parentSlug: requiredUnit.slug, parentName: requiredUnit.name, parentWeight: 1,
  weight: 1, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, cardName: null,
  health: 1, defenseDice: 0, agilityDice: 0, moveStep: 3, moveRun: 6, size: 'infantry' as const,
  faith: [], actions: [], abilities: [], keywords: [],
};
const repairValue = (machine: boolean) => {
  const section = { ...dark.selection, equipment: [], companions: [],
    units: [{ ...requiredUnit, quantity: 1, keywords: machine ? ['Машина'] : [] }] };
  return rosterStrengthScore({ ...section, companions: [mechanic] }, {formatPoints: 300}) -
    rosterStrengthScore(section, {formatPoints: 300});
};
if (repairValue(true) <= repairValue(false)) throw new Error('Не учтены цели для ремонта спутником');

const tool = { ...action('repair', 'action', 0), name: 'Ремонт машин' };
const engineer = { ...template, slug: 'engineer', actions: [...template.actions, tool], points: 30 };
const repairCatalog = (machine: boolean): AutoRosterCatalog => ({
  ...catalog,
  loadHero: async () => ({
    ...darkDetail, equipment: [],
    units: [{ ...template, limit: 1, keywords: machine ? ['Машина'] : [] }, engineer],
    companions: [{ ...mechanic, actions: [tool] }],
  }),
});
for (const mode of ['auto', 'fill'] as const) {
  for (const machine of [false, true]) {
    const { selection, problems } = await autoBuildRoster({
      mode, formatPoints: 220, catalog: repairCatalog(machine), heroSlug: 'hero-dark',
      base: mode === 'fill' ? darkBase : undefined,
    });
    const hasEngineer = selection.units.some(u => u.slug === engineer.slug);
    if (problems.length || hasEngineer !== machine || (!machine && selection.companions.length)) {
      throw new Error('Подбор ремонтника без учёта техники в режиме ' + mode);
    }
  }
}
const fixedEngineer = await autoBuildRoster({
  mode: 'fill', catalog: repairCatalog(false), formatPoints: 220,
  base: { ...dark.selection, equipment: [], companions: [], units: [{ ...engineer, quantity: 1 }] },
});
if (fixedEngineer.problems.length || fixedEngineer.selection.companions.length ||
    fixedEngineer.selection.units.find(u => u.slug === engineer.slug)?.quantity !== 1) {
  throw new Error('Нельзя снимать или дублировать ручного ремонтника без Машины');
}

// У лидера тоже может быть ремонт. При ручном выборе его оставляем,
// при автоматическом даём ему Машину, даже если стрелок оценён выше.
const repairLeader: AutoRosterCatalog = {
  ...catalog,
  loadHero: async () => ({
    ...darkDetail, hero: { ...darkDetail.hero, actions: [tool] },
    equipment: [], companions: [], units: [
      { ...template, slug: 'tank', keywords: ['МАШИНА'], actions: [] },
      { ...template, slug: 'golem', keywords: ['Голем'] },
    ],
  }),
};
const autoLeader = await autoBuildRoster({
  mode: 'auto', catalog: repairLeader, heroSlug: 'hero-dark', formatPoints: 150,
});
if (autoLeader.problems.length || autoLeader.selection.units[0]?.slug !== 'tank') {
  throw new Error('Лидер с ремонтом остался без Машины');
}
const manualLeader = await autoBuildRoster({
  mode: 'fill', catalog: repairLeader, formatPoints: 150,
  base: { ...autoLeader.selection, units: [{ ...template, slug: 'golem', quantity: 1, keywords: ['Голем'] }] },
});
if (manualLeader.problems.length || manualLeader.selection.units[0]?.slug !== 'golem' ||
    manualLeader.selection.heroSlug !== 'hero-dark') throw new Error('Нарушен ручной состав с лидером');

// Фиксируем шасси вручную, чтобы проверить именно предельный добор.
const technicians = async (quantity: number, price: number, fixed = 0) => {
  const chassis = { ...template, points: price, limit: 4, keywords: ['Машина'] };
  const technician = { ...engineer, points: 10, limit: 4 };
  const result = await autoBuildRoster({
    mode: 'fill', formatPoints: 90 + quantity * price + 40,
    catalog: { ...catalog, loadHero: async () => ({
      ...darkDetail, units: [{ ...chassis, limit: quantity }, technician], equipment: [], companions: [],
    }) },
    base: { ...dark.selection, equipment: [], companions: [],
      units: [{ ...chassis, quantity }, ...(fixed ? [{ ...technician, quantity: fixed }] : [])] },
  });
  if (result.problems.length) throw new Error(result.problems.join(', '));
  return result.selection.units.find(u => u.slug === technician.slug)?.quantity ?? 0;
};
if (await technicians(1, 10) !== 0 || await technicians(1, 90) !== 1 ||
    await technicians(2, 30) !== 1 || await technicians(2, 40) !== 2 ||
    await technicians(4, 15) !== 2 || await technicians(1, 30, 2) !== 2) {
  throw new Error('Неверный лимит ремонтников по числу или стоимости Машин');
}


const duo = { ...dark.selection, equipment: [], companions: [],
  units: specialists.map(u => ({ ...u, quantity: 1 })) };
const pairValue = (battles: number, rate: number) => rosterStrengthScore(duo, {
  formatPoints: 300, priors: { ...emptyAgentPriors(), unitPairs: {
    'dark:guard|runner': { ...emptyRatePrior(), battles, shrunkWinRate: rate, confidence: 1 },
  } },
});
if (pairValue(3, 1) !== pairValue(3, 0) || pairValue(20, 0.8) <= pairValue(20, 0.2)) {
  throw new Error('Подбор должен отличать устойчивый результат связки от случайного');
}
const heavySection = (factionSlug: string, heavy: boolean) => rosterStrengthScore({
  ...duo, factionSlug, units: [
    { ...template, points: 60, quantity: 1, keywords: heavy ? ['Машина'] : [] },
    { ...engineer, quantity: 1 },
  ],
}, { formatPoints: 300 });
if (heavySection('krigmark', true) <= heavySection('krigmark', false)) throw new Error('Нет бонуса тяжёлой техники');
const mortarScore = (slug: string) => rosterStrengthScore({
  ...duo, factionSlug: 'castilla', units: [{ ...template, slug, quantity: 2 }],
}, { formatPoints: 300 });
if (mortarScore('possessed_rider_hand_mortar') >= mortarScore('guard')) throw new Error('Две мортиры без охраны');

const batteryScore = (opponentFaction: string, guards: number, mobile = false) => rosterStrengthScore({
  ...duo, factionSlug: 'castilla', units: [
    { ...template, slug: 'possessed_rider_hand_mortar', quantity: 2 },
    { ...template, slug: 'guard', quantity: guards, health: 6, actions: [action('cover', 'meleeAttack', 2)] },
  ],
}, { formatPoints: 300, opponentFaction, scenario: mobile ? 'rescue' : 'source' });
if (batteryScore('krigmark', 2) !== batteryScore('chasm', 2) ||
    batteryScore('blackthorn', 2) <= batteryScore('chasm', 2) ||
    batteryScore('blackthorn', 2) <= batteryScore('blackthorn', 2, true) ||
    batteryScore('blackthorn', 1) !== batteryScore('chasm', 1)) throw new Error('Проверка прикрытия батареи');

const mobileScore = (factionSlug: string, speed: number, hazard: 'none' | 'flame' = 'none') =>
  rosterStrengthScore({ ...duo, factionSlug, units: [
    { ...template, size: 'infantry', quantity: 2, moveStep: 2, moveRun: speed,
      actions: [action('gun', 'rangedAttack', 2)] },
  ] }, { formatPoints: 300, scenario: 'rescue', hazard });
const speedGain = (f: string) => mobileScore(f, 6) - mobileScore(f, 3);
if (speedGain('priory_of_hope') <= speedGain('test')) throw new Error('Подвижные стрелки Приората');
if (mobileScore('test', 6, 'flame') - mobileScore('test', 3, 'flame') <= speedGain('test'))
  throw new Error('Мобильность стрелков на огненной карте');

const frontLine = (quantity: number) => prioryReserve({ ...duo, factionSlug: 'priory_of_hope',
  units: [{ ...template, health: 6, quantity, actions: [action('blade', 'meleeAttack', 2)] }] });
if (frontLine(2) <= frontLine(1)) throw new Error('Охрана Приората после потери бойца');
const terrainScore = (size: 'infantry' | 'big', hazard: 'none' | 'quicksand') =>
  rosterStrengthScore({ ...duo, factionSlug: 'test',
    units: [{ ...template, size, agilityDice: 2, quantity: 1, moveRun: 3 }] },
  { formatPoints: 300, scenario: 'source', hazard });
const sandDelta = (size: 'infantry' | 'big') => terrainScore(size, 'quicksand') - terrainScore(size, 'none');
if (sandDelta('big') <= sandDelta('infantry')) throw new Error('Пехота и крупные фигуры на песках');

const trials = (moveStep: number) => rosterTrials({ ...duo, factionSlug: 'priory_of_hope',
  units: [{ ...template, size: 'infantry', moveStep, quantity: 2, health: 6,
    actions: [action('blade', 'meleeAttack', 3)] }] });
if (trials(3) <= trials(1) || trials(3) !== trials(3))
  throw new Error('Мини-сценарии должны учитывать выход на дистанцию и быть воспроизводимыми');

const opponentTrial = (opponent: string) => rosterTrials({ ...duo, factionSlug: 'engeln',
  units: [{ ...template, size: 'infantry', moveStep: 2, quantity: 2, health: 6,
    actions: [action('blade', 'meleeAttack', 3)] }] }, opponent);
if (opponentTrial('castilla') >= opponentTrial('broomgar_horde'))
  throw new Error('Встреча с батареей должна менять оценку короткой дистанции');

if (opponentTrial('keld') === opponentTrial('broomgar_horde') ||
    opponentTrial('keld') === opponentTrial('castilla'))
  throw new Error('Проверка против тяжёлой армии должна менять оценку финалистов');

const abyssHeroes = ['faceless', 'abgorr', 'garkrand'].map(slug =>
  heroSummary(slug, slug, 'chasm', 'Бездна', 'life', 100));
const abyssCatalog: AutoRosterCatalog = {
  ...catalog,
  listFactions: async () => [{ ...factions[0]!, slug: 'chasm', domainSlug: 'life', name: 'Бездна' }],
  listHeroes: async () => abyssHeroes,
  loadHero: async slug => heroDetail(abyssHeroes.find(h => h.slug === slug)!, 'melee', 'Бездна'),
};
const seenLeaders: string[] = [];
for (let n = 0; n < 3; n++) {
  const request = { mode: 'auto' as const, seed: 33, formatPoints: 300, catalog: abyssCatalog,
    factionSlug: 'chasm', recentHeroSlugs: seenLeaders };
  const pick = await autoBuildRoster(request);
  const again = await autoBuildRoster(request);
  if (!pick.selection.heroSlug || seenLeaders.includes(pick.selection.heroSlug) || pick.problems.length ||
      pick.selection.heroSlug !== again.selection.heroSlug) throw Error('Ротация лидеров Бездны');
  seenLeaders.push(pick.selection.heroSlug);
}

const awkward = { ...darkDetail.spells[0]!, slug: 'sudden_attack', limit: 3, weight: 500 };
const optionsWithAmbush = { ...darkDetail, spells: [awkward, ...darkDetail.spells.slice(1)] };
const plain = completeSpellDeck({ ...dark.selection, spells: [] }, optionsWithAmbush, 'castilla');
if (selectionSpellCount(plain) !== 10 || plain.spells.some(c => c.slug === awkward.slug))
  throw Error('Автоколода взяла Внезапную Атаку без Дриадинты');
const keep = completeSpellDeck({ ...dark.selection, spells: [{ ...awkward, quantity: 1 }] }, optionsWithAmbush);
if (selectionSpellCount(keep) !== 10 || keep.spells.find(c => c.slug === awkward.slug)?.quantity !== 1)
  throw Error('Дополнение изменило выбранную карту или добавило лишние копии');

const thorn = { ...darkDetail.spells[0]!, slug: 'vengeance_of_thorns', limit: 3, quantity: 3 };
const gift = { ...darkDetail.spells[1]!, slug: 'gift_of_life', faithCost: 'X', limit: 1 };
const sample = { ...dark.selection, factionSlug: 'blackthorn', spells: [thorn,
  ...darkDetail.spells.slice(2, 9).map(c => ({ ...c, quantity: 1 }))] };
const empty = { ...sample, spells: [] };
const living = expandUnitsForBattle(dark.selection).map(u => ({ ...u, keywords: ['Живой'] }));
const catalogWithGift = { ...darkDetail, spells: [thorn, gift, ...darkDetail.spells.slice(2)] };
const swapped = refineSpellDeck(empty, sample, catalogWithGift, living);
if (selectionSpellCount(swapped) !== 10 || spellQuantityOf(swapped, gift.slug) !== 1 ||
    spellQuantityOf(swapped, thorn.slug) !== 2) throw Error('Замена одной копии Мести Шипов');
if (refineSpellDeck(sample, sample, catalogWithGift, living) !== sample ||
    refineSpellDeck(empty, sample, catalogWithGift, []) !== sample ||
    refineSpellDeck(empty, sample, darkDetail, living) !== sample) throw Error('Ручные карты и доступность Дара Жизни');
const ray = { ...gift, slug: 'ray_of_chaos', domainSlug: 'destruction', faithCost: 1, limit: 3, quantity: 1 };
const blades = { ...thorn, slug: 'blades_of_flame', quantity: 1 };
const horde = { ...sample, heroCard: { ...sample.heroCard!, faith: ['destruction'] }, factionSlug: 'broomgar_horde', spells: [ray, blades, ...sample.spells.slice(1), { ...darkDetail.spells[9]!, quantity: 1 }] };
const withRay = refineSpellDeck(empty, horde, { ...darkDetail, spells: [ray, blades] }, living);
if (spellQuantityOf(withRay, ray.slug) !== 2 || selectionSpellCount(withRay) !== 10 ||
    refineSpellDeck(horde, horde, { ...darkDetail, spells: [ray, blades] }, living) !== horde)
  throw Error('Вторая копия Луча Хаоса не должна вытеснять ручной выбор');

const scarce = {
  ...dark.selection, units: [{ ...darkDetail.units[0]!, quantity: 1, faith: ['death'] }], companions: [], spells: [],
  heroCard: { ...dark.selection.heroCard!, faith: ['destruction', 'death'] },
};
const rareRed = { ...darkDetail.spells[0]!, slug: 'rare-red', domainSlug: 'destruction',
  faithCost: 3, limit: 3, weight: 100000 };
const mixed = { ...rareRed, slug: 'mixed', faithCost: { destruction: 3, death: 1 } };
const cheapRed = { ...rareRed, slug: 'cheap-red', faithCost: 2 };
const noSource = { ...rareRed, slug: 'missing', domainSlug: 'life', faithCost: 1 };
const limited = { ...darkDetail, spells: [rareRed, mixed, cheapRed, noSource,
  ...darkDetail.spells.slice(2).map(s => ({ ...s, domainSlug: 'death' }))] };
const checkScarce = completeSpellDeck(scarce, limited);
if (selectionSpellCount(checkScarce) !== 10 || spellQuantityOf(checkScarce, cheapRed.slug) !== 1 ||
    [mixed, rareRed, noSource].some(c => spellQuantityOf(checkScarce, c.slug)))
  throw Error('Один источник не покрывает дорогую, смешанную или повторную карту');
const manualRed = completeSpellDeck({ ...scarce, spells: [{ ...rareRed, quantity: 1 }] }, limited);
if (spellQuantityOf(manualRed, rareRed.slug) !== 1 || spellQuantityOf(manualRed, cheapRed.slug))
  throw Error('Ручной выбор должен сохраняться и занимать бюджет цвета');
const supportedRed = completeSpellDeck({ ...scarce,
  units: [{ ...darkDetail.units[0]!, quantity: 1, faith: ['destruction'] }] }, limited);
if (!spellQuantityOf(supportedRed, rareRed.slug)) throw Error('Второй источник не открыл карту');

const oneRed = { ...cheapRed, slug: 'one-red', faithCost: 1 };
const partRed = { ...mixed, slug: 'part-red', faithCost: { destruction: 1, death: 1 } };
const splitCost = completeSpellDeck({ ...scarce, spells: [{ ...partRed, quantity: 1 }] },
  { ...limited, spells: [oneRed, ...limited.spells] });
if (spellQuantityOf(splitCost, oneRed.slug) !== 1 || spellQuantityOf(splitCost, cheapRed.slug))
  throw Error('Смешанная стоимость должна занимать часть бюджета каждого цвета');

console.log('OK: автоподбор ростера и частичные ограничения');

const producer = { ...expandUnitsForBattle(dark.selection)[0]!, maxHp: 4, movement: 3, canStep: true,
  faithDomains: ['otraaks'] as const };
const forecastOf = (hp: number, step: number) => faithForecast([
  { ...producer, faithDomains: [...producer.faithDomains], maxHp: hp, movement: step },
], 'godsHearUs').get('otraaks')!;
const fragile = forecastOf(4, 3);
if (!(fragile[0]! > fragile[5]! && forecastOf(16, 3)[5]! > fragile[5]! &&
    forecastOf(4, 0)[0]! < fragile[0]!)) throw Error('Прогноз Веры не учитывает доступ и живучесть');

const mission = (moveStep: number) => missionTrials({ ...duo, factionSlug: 'engeln',
  units: [{ ...template, size: 'infantry', moveStep, quantity: 2, health: 6,
    actions: [action('blade', 'meleeAttack', 3)] }] }, 'domination');
if (!Number.isFinite(mission(3)) || mission(3) !== mission(3) || mission(3) <= mission(1))
  throw Error('При захвате точки важна мобильность отряда');
