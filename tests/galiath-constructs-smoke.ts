/**
 * Новые миниатюры Дома Галиата из армибилдера (19.12.2026):
 * Махир-Шадар, Шас-Шадар с глефой и щитом, Тур-Рамхас с глефой и мечами,
 * Саах-Залт с четырьмя лучевыми орудиями. Проверяем карточные данные,
 * разбор плиток и новые правила: «Дитя Пустыни», «Улучшенный оптический
 * контролер», «Хадир-айн: Эфирный Компас».
 */
import { readFileSync } from 'node:fs';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  cardActionToTile,
  cardCombatStats,
  createEmptySelection,
  deriveCombatStats,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  agilityDiceAllowed,
  effectiveMovement,
  effectiveRunMovement,
  terrainActivationEffect,
} from '../src/lib/stateMarkers';
import { useGameStore } from '../src/store/gameStore';
import type { TerrainData, Unit } from '../src/types/game';

const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

// --- 1. Карточные данные новых миниатюр ---

type CardAction = {
  id?: string;
  source: string;
  row: number;
  sortOrder: number;
  name: string;
  kind: string;
  timeCost: number | null;
  costGems: number;
  range: number | null;
  damage: number | null;
  damageType: string | null;
  pool: { attack: number; mastery: number; agility: number };
  properties: string[];
  text: string | null;
};

type UnitCard = {
  slug: string;
  catalogName: string;
  name: string;
  health: number | null;
  defenseDice: number | null;
  agilityDice: number | null;
  moveStep: number;
  moveRun: number;
  size: string;
  faith: string[];
  actions: CardAction[];
  abilities: Array<{ name: string; text: string }>;
  keywords: string[];
};

const cards = JSON.parse(readFileSync('data/unit-cards.json', 'utf8')) as {
  units: UnitCard[];
};
const card = (slug: string): UnitCard => {
  const found = cards.units.find(unit => unit.slug === slug);
  expect(Boolean(found), `В unit-cards.json нет карточки ${slug}`);
  return found!;
};
const tileOf = (slug: string, name: string) => {
  const action = card(slug).actions.find(item => item.name === name);
  expect(Boolean(action), `У ${slug} нет плитки ${name}`);
  return cardActionToTile(
    { ...action!, id: `${slug}:${name}` },
    { faith: ['creation'] },
  );
};

const newSlugs = [
  'mahir_shadar_halberd',
  'mahir_shadar_swords',
  'mahir_shadar_shields',
  'shas_shadar_halberd',
  'shas_shadar_shield',
  'tur_ramhas_halberd',
  'tur_ramhas_swords',
  'saah_zalt_sniper',
  'saah_zalt_long_rifle',
  'saah_zalt_cannon',
  'saah_zalt_rifle',
];
for (const slug of newSlugs) {
  const entry = card(slug);
  expect(entry.actions.length > 0, `${slug}: пустой список действий`);
  expect(entry.faith.includes('creation'), `${slug}: неверная Приверженность`);
}

// Профили: белый кубик Защиты, зелёный Ловкости, Жизни и перемещение.
const profile = (slug: string) => {
  const entry = card(slug);
  return [
    entry.health,
    entry.defenseDice,
    entry.agilityDice,
    entry.moveStep,
    entry.moveRun,
    entry.size,
  ];
};
expect(
  profile('mahir_shadar_halberd').join('/') === '7/2//3/5/infantry',
  'Махир-Шадар с глефой: неверный профиль',
);
expect(
  profile('mahir_shadar_swords').join('/') === '7/2//3/5/infantry',
  'Махир-Шадар с мечами: неверный профиль',
);
expect(
  profile('mahir_shadar_shields').join('/') === '7/3//3/5/infantry',
  'Махир-Шадар с мечами и щитами: неверный профиль',
);
expect(
  profile('shas_shadar_halberd').join('/') === '8/2//5/8/largeInfantry',
  'Шас-Шадар с глефой: неверный профиль',
);
expect(
  profile('shas_shadar_shield').join('/') === '8/3//5/8/largeInfantry',
  'Шас-Шадар с мечом и щитом: неверный профиль',
);
expect(
  profile('tur_ramhas_halberd').join('/') === '12/2//1/2/big',
  'Тур-Рамхас с глефой и пистолями: неверный профиль',
);
expect(
  profile('tur_ramhas_swords').join('/') === '12/2//1/2/big',
  'Тур-Рамхас с мечами: неверный профиль',
);
for (const slug of [
  'saah_zalt_sniper',
  'saah_zalt_long_rifle',
  'saah_zalt_cannon',
  'saah_zalt_rifle',
]) {
  expect(
    profile(slug).join('/') === '5//2/3/7/infantry',
    `${slug}: у Саах-Залт нет белого кубика Защиты, зато есть 2 зелёных`,
  );
}

// cardCombatStats должен отдавать для Саах-Залт 0 белых и 2 зелёных кубика.
const saahCard = card('saah_zalt_sniper');
const saahStats = cardCombatStats(
  saahCard as unknown as Parameters<typeof cardCombatStats>[0],
  deriveCombatStats(48),
);
expect(Boolean(saahStats), 'Саах-Залт: профиль не распознан');
expect(
  saahStats!.defensePool.defense === 0 && saahStats!.defensePool.agility === 2,
  'Саах-Залт: Защита должна быть 0 белых + 2 зелёных',
);

// «Мультиатака: Ур.2» и «Мультиатака: 2» должны разбираться одинаково.
const mahirSwords = tileOf('mahir_shadar_swords', 'ГРАД УДАРОВ');
expect(mahirSwords.multi === 2, 'Град ударов Махир-Шадара: не разобрана Мультиатака: Ур.2');
expect(mahirSwords.control === true, 'Град ударов Махир-Шадара: нет Контроля');
expect(
  mahirSwords.pool.attack === 4 && mahirSwords.pool.mastery === 1,
  'Град ударов Махир-Шадара: пул 4 красных + 1 чёрный',
);
const mahirShields = tileOf('mahir_shadar_shields', 'ГРАД УДАРОВ');
expect(mahirShields.multi === undefined, 'Град ударов Махир-Шадара со щитами не имеет Мультиатаки');
expect(
  mahirShields.pool.attack === 3 && mahirShields.pool.mastery === 1,
  'Град ударов Махир-Шадара со щитами: пул 3 красных + 1 чёрный',
);
const turSwords = tileOf('tur_ramhas_swords', 'УДАР МЕЧОМ');
expect(turSwords.multi === 2, 'Тур-Рамхас с мечами: не разобрана Мультиатака: 2');
expect(turSwords.damage === 3, 'Тур-Рамхас с мечами: урон должен быть 3');

// Удар щитом Шас-Шадара: без урона, Толчок 2, Быстрая Атака.
const shasShield = tileOf('shas_shadar_shield', 'УДАР ЩИТОМ');
expect(
  shasShield.push === 2 && shasShield.fastAttack === true && (shasShield.damage ?? 0) === 0,
  'Шас-Шадар с мечом и щитом: Удар щитом разобран неверно',
);

// Луч: свойство даёт Рассечение (доп. кубик за крит), тип урона не physical.
const sniperSalvo = tileOf('saah_zalt_sniper', 'ЛУЧЕВОЙ ЗАЛП');
expect(
  sniperSalvo.kind === 'rangedAttack' &&
    sniperSalvo.range === 6 &&
    sniperSalvo.damage === 2 &&
    sniperSalvo.pool.attack === 1 &&
    sniperSalvo.pool.mastery === 1 &&
    sniperSalvo.pool.agility === 2,
  'Саах-Залт (снайпер): Лучевой залп разобран неверно',
);
expect(sniperSalvo.cleave === true, 'Луч должен давать Рассечение');
const rifleBeam = tileOf('saah_zalt_rifle', 'УСИЛЕННЫЙ ЛУЧ');
expect(
  rifleBeam.kind === 'rangedAttack' &&
    rifleBeam.range === 3 &&
    rifleBeam.damage === 3,
  'Саах-Залт (ружьё): Усиленный луч разобран неверно',
);
const rifleMelee = tileOf('saah_zalt_rifle', 'УДАР КЛИНКОМ');
expect(
  rifleMelee.kind === 'meleeAttack' &&
    rifleMelee.damage === 2 &&
    rifleMelee.pool.mastery === 1 &&
    rifleMelee.pool.agility === 2,
  'Саах-Залт (ружьё): Удар клинком разобран неверно',
);
const sniperButt = tileOf('saah_zalt_sniper', 'УДАР ПРИКЛАДОМ');
expect(
  sniperButt.kind === 'meleeAttack' &&
    sniperButt.damage === 1 &&
    sniperButt.pool.attack === 1 &&
    sniperButt.pool.agility === 2,
  'Саах-Залт (снайпер): Удар прикладом разобран неверно',
);

// «Защита» Саах-Залт печатает только зелёный кубик.
const saahDefend = tileOf('saah_zalt_sniper', 'ЗАЩИТА');
expect(saahDefend.kind === 'defend', 'ЗАЩИТА Саах-Залт не стала Реакцией Защиты');
expect(
  (saahDefend.description ?? '').includes('+1 Кубик Ловкости') &&
    !(saahDefend.description ?? '').includes('Защиты'),
  'ЗАЩИТА Саах-Залт должна добавлять только +1 Кубик Ловкости',
);
const saahInvestigate = tileOf('saah_zalt_sniper', 'ИССЛЕДОВАТЬ');
expect(
  saahInvestigate.kind === 'investigate' &&
    saahInvestigate.pool.attack === 1 &&
    saahInvestigate.range === 1,
  'ИССЛЕДОВАТЬ Саах-Залт разобрано неверно',
);
const saahTake = tileOf('saah_zalt_sniper', 'ВЗЯТЬ');
expect(saahTake.kind === 'takeItem', 'ВЗЯТЬ Саах-Залт не стала Взять предмет');

// --- 2. «Дитя Пустыни» игнорирует Зыбучие Пески ---

const quicksand: TerrainData = { type: 'quicksand', coverBonus: 0 };

const desertUnit = (withAbility: boolean): Unit =>
  ({
    id: 'desert-child',
    slug: 'saah_zalt_sniper',
    name: 'Саах-Залт',
    player: 'player1',
    position: { q: 0, r: 0 },
    orientation: 0,
    size: 'infantry',
    hp: 5,
    maxHp: 5,
    movement: 3,
    runMovement: 7,
    timeMarkers: 2,
    activated: false,
    dead: false,
    stateMarkers: [],
    statuses: [],
    keywords: ['Живой'],
    abilities: withAbility
      ? [{ name: 'ДИТЯ ПУСТЫНИ', text: 'Игнорирует эффект Зыбучих песков.' }]
      : [],
    equipment: [],
    attackTiles: [],
    faithDomains: ['creation'],
    slowPenalty: 0,
    defensePool: { defense: 0, agility: 2 },
  }) as unknown as Unit;

const plainDesert = desertUnit(false);
const desertChild = desertUnit(true);
expect(
  effectiveMovement(plainDesert, quicksand) === 2 &&
    effectiveRunMovement(plainDesert, quicksand) === 6,
  'Зыбучие Пески должны уменьшать Шаг/Бег обычной пехоты на 1',
);
expect(
  effectiveMovement(desertChild, quicksand) === 3 &&
    effectiveRunMovement(desertChild, quicksand) === 7,
  '«Дитя Пустыни» должен игнорировать штраф движения от Зыбучих Песков',
);
expect(
  agilityDiceAllowed(plainDesert, quicksand) === false,
  'Зыбучие Пески должны запрещать Кубики Ловкости обычной пехоте',
);
expect(
  agilityDiceAllowed(desertChild, quicksand) === true,
  '«Дитя Пустыни» должен разрешать Кубики Ловкости на Зыбучих Песках',
);
expect(
  effectiveMovement(desertChild) === 3 && effectiveMovement(plainDesert) === 3,
  'Без Зыбучих Песков «Дитя Пустыни» не должно менять движение',
);
const plainTerrainLog = terrainActivationEffect(plainDesert, quicksand);
const desertTerrainLog = terrainActivationEffect(desertChild, quicksand);
expect(
  plainTerrainLog.logs.some(text => text.includes('теряет 1 гекс')),
  'Зыбучие Пески не отметили штраф в журнале',
);
expect(
  desertTerrainLog.logs.some(text => text.includes('Дитя Пустыни')),
  '«Дитя Пустыни» не отметило игнорирование Зыбучих Песков в журнале',
);

// --- 3. Совместная активация: обычный и улучшенный Оптический Контролер ---

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const [a, b, c] = base.units.filter(unit => unit.player === 'player1');
const [enemy] = base.units.filter(unit => unit.player === 'player2');
expect(Boolean(a && b && c && enemy), 'Не хватает миниатюр для теста Хадир-айн');
const center = base.grid.find(hex => !base.terrain.has(hexKey(hex)))!;
const near = hexNeighbors(center)[0]!;
const far = hexNeighbors(center)[2]!;

const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  dead: false,
  hp: unit.maxHp,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  keywords: [],
  faithDomains: [],
  timeMarkers: 2,
  activated: false,
  attackTiles: [],
  reserveActivationPenalty: false,
  hadirControlAttack: 0,
  hadirControlMastery: 0,
  hadirControlAgility: 0,
  ...patch,
});

const resetState = (units: Unit[]) => {
  store.setState({
    units,
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingAbilityChoice: null,
    pendingActivationGroupId: null,
    pendingOfficerActivation: null,
    selectionStack: [],
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  });
};

const hadirCase = (
  manipulatorLevel: 1 | 2 | 3,
  controllerAbility: 'ОПТИЧЕСКИЙ КОНТРОЛЕР' | 'УЛУЧШЕННЫЙ ОПТИЧЕСКИЙ КОНТРОЛЕР',
) => {
  const manipulator = ready(a!, {
    abilities: [
      {
        name: `ХАДИР-АЙН: ОПТИЧЕСКИЙ МАНИПУЛЯТОР - УР.${manipulatorLevel}`,
        text: '',
      },
    ],
  });
  const controller = ready(b!, {
    position: near,
    abilities: [{ name: controllerAbility, text: '' }],
  });
  resetState([manipulator, controller, ready(enemy!, { position: far })]);
  store.getState().beginActivation(manipulator.id);
  return { manipulator, controller, state: store.getState() };
};

const hadirBonuses = (state: ReturnType<typeof store.getState>, controllerId: string) => {
  const controller = state.units.find(unit => unit.id === controllerId);
  return [
    controller?.hadirControlAttack ?? 0,
    controller?.hadirControlMastery ?? 0,
    controller?.hadirControlAgility ?? 0,
  ].join('/');
};

// Ур.1, обычный контролёр: выбор «кто теряет Маркер Времени», +1 Мастерство.
const level1 = hadirCase(1, 'ОПТИЧЕСКИЙ КОНТРОЛЕР');
expect(
  level1.state.pendingAbilityChoice?.id === 'hadir' &&
    level1.state.pendingAbilityChoice?.payload?.noPenalty === false,
  'Ур.1: должен предлагаться выбор модели, теряющей Маркер Времени',
);
expect(
  (level1.state.pendingAbilityChoice?.options ?? []).some(
    option => option.id === level1.controller.id,
  ),
  'Ур.1: Контролёр должен быть среди вариантов выбора',
);
expect(
  hadirBonuses(level1.state, level1.controller.id) === '0/1/0',
  'Ур.1: действия Контроля получают только +1 Кубик Мастерства',
);
store.getState().resolveAbilityChoice(level1.controller.id);
expect(
  store.getState().units.find(unit => unit.id === level1.controller.id)
    ?.reserveActivationPenalty === true,
  'Ур.1: выбранная модель должна получить −1 Маркер Времени',
);

// Ур.2, обычный контролёр: +1 Мастерство и +1 Ловкость.
const level2 = hadirCase(2, 'ОПТИЧЕСКИЙ КОНТРОЛЕР');
expect(
  level2.state.pendingAbilityChoice?.payload?.noPenalty === false,
  'Ур.2: выбор «кто теряет Маркер Времени» должен остаться',
);
expect(
  hadirBonuses(level2.state, level2.controller.id) === '0/1/1',
  'Ур.2: действия Контроля получают +1 Мастерство и +1 Ловкость',
);

// Ур.1 + улучшенный контролёр: подтверждение без выбора, Маркеры Времени целы.
const improved = hadirCase(1, 'УЛУЧШЕННЫЙ ОПТИЧЕСКИЙ КОНТРОЛЕР');
expect(
  improved.state.pendingAbilityChoice?.id === 'hadir',
  'Улучшенный контролер: Хадир-айн не открыл совместную активацию',
);
expect(
  improved.state.pendingAbilityChoice?.payload?.noPenalty === true,
  'Улучшенный контролер: на Ур.1 должен отключаться штраф Маркера Времени',
);
const improvedOptions = improved.state.pendingAbilityChoice?.options ?? [];
expect(
  improvedOptions.some(option => option.id === improved.manipulator.id) &&
    improvedOptions.some(option => option.id === 'cancel') &&
    !improvedOptions.some(option => option.id === improved.controller.id),
  'Улучшенный контролер: не должно быть выбора «кто теряет Маркер Времени»',
);
expect(
  hadirBonuses(improved.state, improved.controller.id) === '0/1/0',
  'Улучшенный контролер: на Ур.1 Контроль получает только +1 Мастерство',
);
const manipulatorBefore = improved.state.units.find(
  unit => unit.id === improved.manipulator.id,
)!.timeMarkers;
store.getState().resolveAbilityChoice(improved.manipulator.id);
const improvedAfter = store.getState();
expect(
  improvedAfter.pendingAbilityChoice === null,
  'Улучшенный контролер: окно выбора не закрылось',
);
expect(
  improvedAfter.units.find(unit => unit.id === improved.manipulator.id)!
    .timeMarkers === manipulatorBefore,
  'Улучшенный контролер: Манипулятор не должен терять Маркер Времени',
);
expect(
  improvedAfter.units.find(unit => unit.id === improved.controller.id)!
    .reserveActivationPenalty !== true,
  'Улучшенный контролер: Контролер не должен получать штраф Маркера Времени',
);
expect(
  improvedAfter.logs.some(entry => /Улучшенный оптический контролёр/.test(entry.text)),
  'Улучшенный контролер: нет записи в журнале',
);

// Ур.2 + улучшенный контролёр: +1 Мастерство и +1 Ловкость, без штрафа.
const improvedLevel2 = hadirCase(2, 'УЛУЧШЕННЫЙ ОПТИЧЕСКИЙ КОНТРОЛЕР');
expect(
  improvedLevel2.state.pendingAbilityChoice?.payload?.noPenalty === true,
  'Улучшенный контролер: на Ур.2 Маркеры Времени тоже не уменьшаются',
);
expect(
  hadirBonuses(improvedLevel2.state, improvedLevel2.controller.id) === '0/1/1',
  'Улучшенный контролер: бонусы Контроля Ур.2 должны сохраниться',
);

// Ур.3: по тексту правила Маркеры Времени не уменьшаются, а Контроль
// получает +1 Атаку, +1 Мастерство и +1 Ловкость — с любым контролёром.
for (const controllerAbility of [
  'ОПТИЧЕСКИЙ КОНТРОЛЕР',
  'УЛУЧШЕННЫЙ ОПТИЧЕСКИЙ КОНТРОЛЕР',
] as const) {
  const level3 = hadirCase(3, controllerAbility);
  expect(
    level3.state.pendingAbilityChoice?.payload?.noPenalty === true,
    `Ур.3 (${controllerAbility}): Маркеры Времени не должны уменьшаться`,
  );
  const level3Options = level3.state.pendingAbilityChoice?.options ?? [];
  expect(
    level3Options.some(option => option.id === level3.manipulator.id) &&
      level3Options.some(option => option.id === 'cancel') &&
      !level3Options.some(option => option.id === level3.controller.id),
    `Ур.3 (${controllerAbility}): не должно быть выбора «кто теряет Маркер Времени»`,
  );
  expect(
    hadirBonuses(level3.state, level3.controller.id) === '1/1/1',
    `Ур.3 (${controllerAbility}): Контроль получает +1 Атаку, +1 Мастерство и +1 Ловкость`,
  );
  const timeBefore = level3.state.units.find(
    unit => unit.id === level3.manipulator.id,
  )!.timeMarkers;
  store.getState().resolveAbilityChoice(level3.manipulator.id);
  const level3After = store.getState();
  expect(
    level3After.pendingAbilityChoice === null,
    `Ур.3 (${controllerAbility}): окно выбора не закрылось`,
  );
  expect(
    level3After.units.find(unit => unit.id === level3.manipulator.id)!
      .timeMarkers === timeBefore,
    `Ур.3 (${controllerAbility}): Манипулятор не должен терять Маркер Времени`,
  );
  expect(
    level3After.units.find(unit => unit.id === level3.controller.id)!
      .reserveActivationPenalty !== true,
    `Ур.3 (${controllerAbility}): Контролёр не должен получать штраф Маркера Времени`,
  );
  expect(
    hadirBonuses(level3After, level3.controller.id) === '1/1/1',
    `Ур.3 (${controllerAbility}): бонусы Контроля должны сохраниться после подтверждения`,
  );
}

// --- 4. «Хадир-айн: Эфирный Компас» перебрасывает красный кубик Исследования ---

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const investigateOnce = (ability: boolean) => {
  store.getState().hydrateGame(saved);
  const start = store.getState();
  const unit = start.units.find(item => item.player === 'player1')!;
  const whirlwind = start.whirlwinds[0]!;
  const nearWhirlwind = hexNeighbors(whirlwind.position)[0]!;
  store.setState({
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: unit.id,
    investigateWhirlwindId: whirlwind.id,
    selectionStack: [],
    pendingActionRoll: null,
    pendingWhirlwindDomain: null,
    pendingFaithAction: null,
    pendingAbilityChoice: null,
    ethereal: emptyEtherealState(),
    units: start.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            position: nearWhirlwind,
            deployed: true,
            hp: 5,
            timeMarkers: 3,
            concentration: 0,
            activated: true,
            stateMarkers: [],
            statuses: [],
            inspiredUntilTurn: false,
            aetherCompassUsed: false,
            abilities: ability
              ? [
                  {
                    name: 'ХАДИР-АЙН: ЭФИРНЫЙ КОМПАС',
                    text: 'Один раз за активацию может перебросить 1 красный кубик при совершении действия Исследовать.',
                  },
                ]
              : [],
            attackTiles: (item.attackTiles ?? []).map(tile =>
              /исследова/i.test(tile.name)
                ? {
                    ...tile,
                    pool: { attack: 1, mastery: 0, agility: 0 },
                  }
                : tile,
            ),
          }
        : item,
    ),
    activation: {
      unitId: unit.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      targetConfirmed: false,
      counterOptions: [],
      pendingCounters: [],
      timeMarkers: 3,
      maxTimeMarkers: 3,
    },
  });
  const investigate = store
    .getState()
    .units.find(item => item.id === unit.id)!
    .attackTiles.find(tile => tile.kind === 'investigate');
  expect(Boolean(investigate), 'В фикстуре нет плитки Исследовать');
  store.getState().selectAction(investigate!.id);
  return store.getState();
};

const originalRandom = Math.random;
try {
  // Все кубики падают на «Ничего» (0.8 → грань blank): Компас обязан
  // перебросить пустой красный кубик Исследования.
  Math.random = () => 0.8;
  const withCompass = investigateOnce(true);
  const compassDice = withCompass.pendingActionRoll?.dice ?? [];
  expect(
    compassDice.length === 1,
    'Эфирный Компас: Исследование должно бросить 1 красный кубик',
  );
  expect(
    withCompass.logs.some(entry => /Эфирный Компас: переброшен красный кубик/.test(entry.text)),
    'Эфирный Компас не записал переброс в журнал',
  );
  const usedUnit = withCompass.units.find(item => item.player === 'player1')!;
  expect(
    usedUnit.aetherCompassUsed === true,
    'Эфирный Компас: расход переброса за Активацию не сохранился',
  );

  // Без способности тот же бросок не перебрасывается.
  const withoutCompass = investigateOnce(false);
  const plainDice = withoutCompass.pendingActionRoll?.dice ?? [];
  expect(
    plainDice.length === 1 && plainDice[0]!.face === 'blank',
    'Без Эфирного Компаса пустой кубик не должен перебрасываться',
  );
  expect(
    !withoutCompass.logs.some(entry => /Эфирный Компас/.test(entry.text)),
    'Без способности в журнале не должно быть переброса Компаса',
  );
  expect(
    withoutCompass.units.find(item => item.player === 'player1')?.aetherCompassUsed !== true,
    'Без способности флаг расхода Компаса не должен выставляться',
  );
} finally {
  Math.random = originalRandom;
}

console.log('galiath-constructs-smoke: ok');
