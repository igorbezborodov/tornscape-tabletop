/**
 * Новые машины и пехота Кригмарка из обновления армибилдера:
 * карточные профили, «Раздавить» с уроном из текста, «Командная работа»,
 * «Гомункул-помощник» и «Болотный Шагатель».
 */
import { readFileSync } from 'node:fs';
import { crushingDamageFor } from '../src/lib/abilities';
import {
  previewAttackPool,
  resolveAttack,
  type AttackContext,
} from '../src/lib/combat';
import {
  createEmptySelection,
  expandUnitsForBattle,
  cardActionToTile,
  defenseArcsFor,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  specialActionCategory,
  specialActionTargets,
} from '../src/lib/specialActions';
import { terrainActivationEffect } from '../src/lib/stateMarkers';
import { summonTemplates } from '../src/lib/summonTemplates';
import { unitFromRoster } from '../src/lib/unitFactory';
import { hexDistance, hexNeighbors, hexsonOf } from '../src/lib/hex';
import {
  secondaryTargetCandidates,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, DieResult, Unit } from '../src/types/game';

const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

type CardUnit = {
  slug: string;
  health: number;
  defenseDice: number | null;
  moveStep: number;
  moveRun: number | null;
  actions: Array<Record<string, unknown>>;
  abilities: Array<{ name: string; text: string }>;
  keywords: string[];
};

const cards = JSON.parse(
  readFileSync('data/unit-cards.json', 'utf8'),
) as { units: CardUnit[] };
const card = (slug: string): CardUnit => {
  const found = cards.units.find(unit => unit.slug === slug);
  if (!found) throw new Error(`Нет карточки ${slug}`);
  return found;
};
const tile = (slug: string, name: string) => {
  const action = card(slug).actions.find(item => item.name === name);
  if (!action) throw new Error(`Нет действия ${slug}:${name}`);
  return cardActionToTile(
    { ...action, id: `${slug}:${name}` } as never,
    { faith: ['destruction'] },
  );
};
const hasAbility = (slug: string, name: string): boolean =>
  card(slug).abilities.some(ability => ability.name === name);

// Карточные профили.
const gasAbomination = card('abomination_a_gas');
expect(gasAbomination.health === 21, 'Абоминация с «губителем»: неверная Жизнь');
expect(gasAbomination.defenseDice === 2, 'Абоминация с «губителем»: неверная Защита');
const gasShot = tile('abomination_a_gas', 'ВЫСТРЕЛ «ГУБИТЕЛЯ»');
expect(gasShot.kind === 'rangedAttack', '«Губитель» должен быть Дистанционной Атакой');
expect(gasShot.range === 2, '«Губитель»: неверная дистанция');
expect(gasShot.poisonCloud === 3, '«Губитель»: не перенесён Ур.3 Ядовитого Облака');
expect(gasShot.area === 'area', '«Губитель»: не перенесена Атака по Площади');
expect(gasShot.areaLevel === 2, '«Губитель»: не перенесён Ур.2 Атаки по Площади');
expect(gasShot.assault === true, '«Губитель»: не перенесено «Штурмовое»');
expect(gasShot.damageType === 'poison', '«Губитель»: неверный вид урона');

const suppressive = tile('nckpfw_1_vernichter', 'ПОДАВЛЯЮЩИЙ ОГОНЬ');
expect(suppressive.area === 'region', 'Подавляющий огонь: нет Атаки по региону');
expect(
  suppressive.effectOnCritical === 'panic',
  'Подавляющий огонь: череп не распознан как Паника',
);
const cannon = tile('nckpfw_1_cannon', 'ВЫСТРЕЛ ЯДРОМ');
expect(cannon.range === 5 && cannon.damage === 5, 'Орудие: неверная дистанция/урон');
expect(cannon.armorPiercing === 2, 'Орудие: не распознано Бронебойный Ур.2');

expect(
  defenseArcsFor('nckpfw_1_vernichter')?.front === 3 &&
    defenseArcsFor('nckpfw_1_vernichter')?.left === 3 &&
    defenseArcsFor('nckpfw_1_vernichter')?.right === 3 &&
    defenseArcsFor('nckpfw_1_vernichter')?.rear === 1,
  'Некрокампфваген: неверные Арки Защиты',
);
expect(
  defenseArcsFor('stahlreicher_1_gas')?.left === 2 &&
    defenseArcsFor('stahlreicher_1_gas')?.rear === 1,
  'Штальрайхер: неверные Арки Защиты',
);
expect(hasAbility('nckpfw_1_cannon', 'ТЕХНИКА'), 'Некрокампфваген без «Техники»');
expect(
  hasAbility('stahlreicher_1_vernichter', 'БОЛОТНЫЙ ШАГАТЕЛЬ'),
  'Штальрайхер без «Болотного Шагателя»',
);
expect(
  card('frontline_engineer').keywords.includes('Инженер'),
  'Фронтовой Инженер без ключевого слова Инженер',
);
expect(
  specialActionCategory(tile('frontline_engineer', 'РЕМОНТ МАШИН')) === 'heal',
  'Ремонт Машин не распознан как лечение',
);
expect(
  tile('homunculus_grenadier', 'ГАЗОВАЯ ГРАНАТА').poisonCloud === 1,
  'Газовая граната: не распознано Ядовитое Облако Ур.1',
);
const engineerTemplate = summonTemplates.krigmarkEngineer;
expect(
  engineerTemplate.name === 'Фронтовой Инженер Кригмарка' &&
    engineerTemplate.maxHp === 5 &&
    engineerTemplate.movement === 3 &&
    engineerTemplate.runMovement === 6 &&
    engineerTemplate.attackTiles[0]?.range === 2 &&
    engineerTemplate.attackTiles[1]?.damage === 2 &&
    engineerTemplate.attackTiles.some(action => action.name === 'Ремонт Машин') &&
    engineerTemplate.attackTiles.some(action => action.name === 'Концентрация') &&
    engineerTemplate.attackTiles.some(action => action.name === 'Защита') &&
    engineerTemplate.attackTiles.some(action => action.name === 'Исследовать') &&
    engineerTemplate.attackTiles.some(action => action.name === 'Взять предмет') &&
    engineerTemplate.cardActions === true &&
    engineerTemplate.imageUrl === '/summons/frontline-engineer.webp' &&
    engineerTemplate.cardImageUrl === '/summons/frontline-engineer-card.webp' &&
    engineerTemplate.cardBackImageUrl ===
      '/summons/frontline-engineer-card-back.webp',
  'Шаблон Фронтового Инженера Кригмарка не совпадает с картой',
);
const engineerUnit = unitFromRoster(
  summonTemplates.krigmarkEngineer,
  'player1',
  { q: 0, r: 0 },
  99,
);
expect(
  engineerUnit.attackTiles.some(action => action.name === 'Ремонт Машин') &&
    engineerUnit.attackTiles.some(action => action.name === 'Концентрация') &&
    engineerUnit.attackTiles.some(action => action.name === 'Защита') &&
    engineerUnit.imageUrl === '/summons/frontline-engineer.webp',
  'Трансформированный инженер потерял действия или картинку карты',
);

// «Раздавить» читает урон из текста: 3 у нового танка, 10 у старого Голема.
const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Инженер'].forEach((name, index) => {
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
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const center = base.grid.find(hex => !base.terrain.has(`${hex.q},${hex.r}`))!;
const neighbor = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;
const far = base.grid.find(
  hex => hexDistance(center, hex) === 2 && hexDistance(neighbor, hex) === 1,
)!;
const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  dead: false,
  hp: unit.maxHp,
  stateMarkers: [],
  statuses: [],
  effects: [],
  equipment: [],
  timeMarkers: 0,
  activated: false,
  ...patch,
});

const repairTile = tile('frontline_engineer', 'РЕМОНТ МАШИН');
const engineerHelperState = (withHelper: boolean) => {
  const engineer = ready(p1[0]!, {
    size: 'infantry',
    keywords: ['Живой', 'Человек', 'Кригмарк', 'Инженер'],
  });
  const machine = ready(p1[1]!, {
    position: far,
    hp: p1[1]!.maxHp - 1,
    size: 'infantry',
    keywords: ['Кригмарк', 'Машина', 'Стрелок'],
  });
  const homunculus = ready(p1[2]!, {
    position: neighbor,
    size: 'infantry',
    abilities: [{ name: 'ПОМОЩНИК ИНЖЕНЕРА', text: '' }],
  });
  return {
    units: withHelper
      ? [engineer, homunculus, machine]
      : [engineer, machine],
    hexsonCenters: base.hexsonCenters,
    faithByDomain: base.faithByDomain,
  };
};
expect(
  specialActionTargets(
    engineerHelperState(true),
    engineerHelperState(true).units[0]!,
    repairTile,
  ).some(target => target.keywords.includes('Машина')),
  '«Помощник инженера» не расширил дистанцию Ремонта Машин',
);
expect(
  !specialActionTargets(
    engineerHelperState(false),
    engineerHelperState(false).units[0]!,
    repairTile,
  ).some(target => target.keywords.includes('Машина')),
  'Ремонт Машин достаёт до машины без «Помощника инженера»',
);

const withAbility = (text: string): Unit =>
  ready(p1[0]!, {
    abilities: [{ name: 'РАЗДАВИТЬ', text }],
  });
expect(
  crushingDamageFor(withAbility('Получают 3 Урона кулак.')) === 3,
  '«Раздавить» не прочитало 3 урона нового танка',
);
expect(
  crushingDamageFor(withAbility('Получают 10 Урона кулак.')) === 10,
  '«Раздавить» потеряло 10 урона старого Голема',
);
expect(crushingDamageFor(ready(p1[0]!, { abilities: [] })) === 0, '«Раздавить» без способности дало урон');

// «Болотный Шагатель» игнорирует Губительную Топь.
const swampUnit = ready(p1[0]!, {
  abilities: [{ name: 'БОЛОТНЫЙ ШАГАТЕЛЬ', text: '' }],
});
const swampEffect = terrainActivationEffect(swampUnit, {
  type: 'swamp',
  coverBonus: 0,
});
expect(
  !swampEffect.unit.stateMarkers.includes('poisoned'),
  '«Болотный Шагатель» получил Отравление от Топи',
);
expect(
  swampEffect.logs.some(text => /Болотный Шагатель/.test(text)),
  '«Болотный Шагатель» не записал игнорирование Топи',
);
const plainSwamp = terrainActivationEffect(ready(p1[0]!), {
  type: 'swamp',
  coverBonus: 0,
});
expect(
  plainSwamp.unit.stateMarkers.includes('poisoned'),
  'Обычная миниатюра не получила Отравление от Топи',
);

// «Атака по площади: Ур.2» — Гексон и кольцо вокруг (19 гексов).
const areaCenter = hexsonOf(center, base.hexsonCenters);
const ringHex = base.grid.find(
  hex =>
    hexDistance(areaCenter, hex) === 2 &&
    !base.terrain.has(`${hex.q},${hex.r}`),
)!;
const distantHex = base.grid.find(
  hex =>
    hexDistance(areaCenter, hex) === 3 &&
    !base.terrain.has(`${hex.q},${hex.r}`),
)!;
const areaAttacker = ready(p1[0]!, {
  position: neighbor,
  size: 'infantry',
});
const areaPrimary = ready(p2[0]!, {
  position: areaCenter,
  size: 'infantry',
});
const areaRingAlly = ready(p1[1]!, {
  position: ringHex,
  size: 'infantry',
});
const areaDistantAlly = ready(p1[2]!, {
  position: distantHex,
  size: 'infantry',
});
const areaCandidates = secondaryTargetCandidates(
  {
    ...base,
    units: [areaAttacker, areaPrimary, areaRingAlly, areaDistantAlly],
  },
  areaAttacker,
  areaPrimary,
  gasShot,
);
expect(
  areaCandidates.area.some(unit => unit.id === areaRingAlly.id),
  'Атака по Площади Ур.2 не задела миниатюру в кольце',
);
expect(
  !areaCandidates.area.some(unit => unit.id === areaDistantAlly.id),
  'Атака по Площади Ур.2 задела миниатюру за пределами 19 гексов',
);

// Статус от крита не накладывается, если защита отменила крит;
// «Реликт» сохраняет крит-урон и статус.
const statusContext = (relic: boolean): AttackContext =>
  ({
    action: {
      id: 'status-crit',
      name: 'Тест крита',
      kind: 'rangedAttack',
      timeCost: 1,
      range: 2,
      damage: 1,
      effectOnCritical: 'panic',
      relic,
      pool: { attack: 1, mastery: 0, agility: 0 },
    } as ActionTile,
    kind: 'ranged',
    attackDiceReady: true,
    initialAttackDice: [
      { type: 'attack', face: 'critical' } as DieResult,
    ],
    defenseDiceReady: true,
    initialDefenseDice: [
      { type: 'defense', face: 'critical' } as DieResult,
    ],
    defender: {
      name: 'Цель',
      size: 'infantry',
      defensePool: { defense: 1, agility: 0 },
      maxHp: 5,
    },
  }) as AttackContext;
const blockedCrit = resolveAttack(statusContext(false), 'Цель');
expect(
  !blockedCrit.stateMarker && blockedCrit.damageToDefender === 0,
  'Статус наложился, хотя защита отменила критический успех',
);
const relicCrit = resolveAttack(statusContext(true), 'Цель');
expect(
  relicCrit.damageToDefender > 0 && relicCrit.stateMarker === 'panic',
  '«Реликт» не сохранил критический урон и статус',
);
const negativePool = previewAttackPool({
  ...statusContext(false),
  attackerBonuses: { rangedAttackBonus: -2 },
});
expect(
  negativePool.attack === 0,
  '«Гомункул-помощник» позволил пулу Атаки уйти ниже нуля',
);

// Активационные броски новых способностей.
const runActivation = (
  ability: { name: string; text: string },
  random: number,
  initialTime = 0,
): Unit => {
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
  const current = store.getState();
  const allies = current.units.filter(unit => unit.player === 'player1');
  const enemies = current.units.filter(unit => unit.player === 'player2');
  const hero = ready(allies[0]!, {
    abilities: [ability],
    timeMarkers: initialTime,
  });
  const enemy = ready(enemies[0]!, { position: neighbor });
  store.setState({
    units: [hero, enemy],
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingActivationGroupId: null,
    pendingOfficerActivation: null,
    pendingAbilityChoice: null,
    pendingGodCard: null,
    godReactionWindow: null,
    matchFinished: false,
  });
  const originalRandom = Math.random;
  Math.random = () => random;
  try {
    store.getState().beginActivation(hero.id);
  } finally {
    Math.random = originalRandom;
  }
  return store.getState().units.find(unit => unit.id === hero.id)!;
};

const commandWork = {
  name: 'КОМАНДНАЯ РАБОТА',
  text: 'В начале активации совершите бросок 1 Кубика Атаки: при выпадении любого успеха миниатюра получает 1 дополнительный Маркер Времени.',
};
const commandHero = runActivation(commandWork, 0);
expect(
  commandHero.timeMarkers === 3,
  `«Командная работа» не дала Маркер Времени: ${commandHero.timeMarkers}`,
);
const commandFail = runActivation(commandWork, 0.99);
expect(
  commandFail.timeMarkers === 2,
  `«Командная работа» дала Маркер при провале: ${commandFail.timeMarkers}`,
);
const commandAboveCap = runActivation(commandWork, 0, 3);
expect(
  commandAboveCap.timeMarkers === 4,
  `«Командная работа» не подняла лимит до 4: ${commandAboveCap.timeMarkers}`,
);

const helper = {
  name: 'ГОМУНКУЛ-ПОМОЩНИК',
  text: 'В начале активации совершите бросок 1 красного кубика.',
};
const helperCrit = runActivation(helper, 0);
expect(
  helperCrit.rangedAttackBonusUntilActivation === 1,
  '«Гомункул-помощник» не дал +1 кубик при крите',
);
const helperBlank = runActivation(helper, 0.99);
expect(
  helperBlank.rangedAttackBonusUntilActivation === -1,
  '«Гомункул-помощник» не дал −1 кубик при «Ничего»',
);

console.log('krigmark-machines-smoke: ok');
