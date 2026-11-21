/**
 * Аудит карточных свойств: маркеры «Цель получает…», стоимости Веры,
 * Однозарядный, Последний удар, Реликт, Кавалерийский натиск, 2 Успеха,
 * Наступление, ментальный иммунитет и физическая защита.
 */
import fs from 'node:fs';
import { isPanicImmune } from '../src/lib/abilities';
import { resolveAttack, type AttackContext } from '../src/lib/combat';
import { isMarkerBlockedByAttack, unitProperties } from '../src/lib/effects';
import { cardActionToTile, type RosterUnitAction } from '../src/lib/rosterRules';
import { specialActionCost } from '../src/lib/specialActions';
import { unitFromRoster } from '../src/lib/unitFactory';
import type {
  ActionTile,
  DieFace,
  DieResult,
  DieType,
  Unit,
} from '../src/types/game';

const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

const units = [
  ...(JSON.parse(fs.readFileSync('data/unit-cards.json', 'utf8')) as { units: Array<any> }).units,
  ...(JSON.parse(fs.readFileSync('data/hero-cards.json', 'utf8')) as { units: Array<any> }).units,
];
const card = (slug: string) => units.find(unit => unit.slug === slug)!;
const tile = (slug: string, name: string) => {
  const action = card(slug).actions!.find(item => item.name === name)!;
  return cardActionToTile(
    { ...action, id: `${slug}:${name}` },
    { faith: ['destruction'] },
  );
};

expect(
  tile('ferran_infantry_unit', 'УДАР БУЛАВОЙ').targetMarkers?.includes('burning'),
  'У «Удара булавой» Горение не вынесено в маркеры независимо от успеха',
);
expect(
  tile('ferran_infantry_unit', 'УДАР БУЛАВОЙ').effectsOnCritical?.includes('stunned'),
  'У «Удара булавой» потеряно Оглушение при критическом успехе',
);
expect(
  tile('stosskrieger_2', 'ЗАЛИП').oneShot === true,
  '«Залип» не получил свойство Однозарядный',
);
expect(
  tile('sild_protector', 'УДАР БУЛАВОЙ').lastStrike === true,
  'У Сальда не распознан Последний удар',
);
expect(
  tile('arrag_nalk', 'УДАР ПОСОХОМ').relic === true,
  'У Арраг-Налка не распознан Реликт',
);
expect(
  tile('gahai_boomerang', 'БРОСОК БУМЕРАНГА').ricochet === true,
  'У Гахая не распознан Рикошет',
);
expect(
  tile('felidarn_spear', 'УДАР КОПЬЁМ').cavalryCharge === true,
  'У Фелидарна не распознан Кавалерийский натиск',
);
expect(
  tile('barkbeast', 'ПРОГЛОТИТЬ').executeSuccesses === 2,
  'У Зверя Подлеска не распознано «2 Успеха: цель умирает»',
);
expect(
  tile('thunder_guardian_fist', 'УДАР КУЛАКАМИ').advanceLevel === 2,
  'У Громового Стража не распознано Наступление Ур.2',
);
expect(
  tile('garkrand', 'ЗНАК ОГНЯ').faithCost?.amount === 3,
  'Стоимость Веры «Знака Огня» не перенесена в плитку',
);
expect(
  tile('drago_mort', 'ЖУТКИЙ КРИК').faithCosts?.rouna === 3 &&
    tile('drago_mort', 'ЖУТКИЙ КРИК').faithCosts?.noktiis === 3,
  'Двойная стоимость «Жуткого крика» не распознана',
);
expect(
  tile('torquemad_zealot_unit', 'СТОЛП ОГНЯ').attackWithoutVisibility === true,
  'У «Столпа Огня» не распознана Атака без видимости',
);
expect(
  tile('servidim_shooter', 'ЗАЛП МОЛНИЙ').chain === 'small' &&
    tile('thunder_guardian_sword', 'УДАР МОЛНИИ').chain === 'small' &&
    tile('breylon', 'РАЗРЯД МОЛНИИ').chain === 'small' &&
    tile('exonaut_sword_breylon', 'УДАР МОЛНИИ').chain === 'small' &&
    tile('exonaut_spear_breylon', 'УДАР МОЛНИИ').chain === 'small' &&
    tile('ayris', 'ЗАЛП МОЛНИИ').chain === 'small',
  '«Атака по цепи» с отдельной строкой «Малая» не распознана',
);
expect(
  tile('sharifa', 'КОПЬЁ СВЕТА').cleave === true,
  'Свойство «Луч» не даёт дополнительные Кубики Атаки за криты',
);
const naPristupAction = card('hoakin_de_esperando_rebel').actions!.find(
  action => action.name === 'НА ПРИСТУП!',
)!;
const naPristupCost = specialActionCost(
  cardActionToTile({ ...naPristupAction, id: 'hoakin:na-pristup' }),
);
expect(
  naPristupCost?.amount === 2 && naPristupCost.domain === 'torgvar',
  'Стоимость «2 золотой ромб» у «НА ПРИСТУП!» не распознана',
);

const mentalUnit = unitFromRoster(
  {
    id: 'mental',
    name: 'Ментально иммунный',
    size: 'infantry',
    maxHp: 5,
    movement: 3,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [],
    abilities: [
      { name: 'ИММУНИТЕТ К МЕНТАЛЬНЫМ ИСТОЧНИКАМ', text: '' },
    ],
    points: 10,
  },
  'player1',
  { q: 0, r: 0 },
  1,
);
expect(isPanicImmune(mentalUnit), 'Ментальный иммунитет не защищает от Паники');
expect(
  isMarkerBlockedByAttack(
    unitProperties(mentalUnit),
    'panic',
    ['mental'],
  ),
  'Паника от ментального источника не блокируется',
);

const physicalDefense = unitFromRoster(
  {
    id: 'phys-def',
    name: 'Физическая защита',
    size: 'infantry',
    maxHp: 5,
    movement: 3,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [],
    abilities: [
      {
        name: 'ЗАЩИТА ОТ ФИЗИЧЕСКОГО УРОНА УРОВЕНЬ 1',
        text: 'Не получает Маркер Эффекта от Физических Атак.',
      },
    ],
    points: 10,
  },
  'player1',
  { q: 0, r: 0 },
  2,
);
expect(
  isMarkerBlockedByAttack(
    unitProperties(physicalDefense),
    'burning',
    ['physical'],
  ),
  'Физическая защита не блокирует произвольный Маркер физической атаки',
);

const die = (type: DieType, face: DieFace, id: number): DieResult => ({
  id: `audit-die-${id}`,
  type,
  face,
});
const markerAction: ActionTile = {
  id: 'audit-marker',
  name: 'АУДИТ: ЦЕЛЬ ПОЛУЧАЕТ МАРКЕР',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  damageType: 'physical',
  targetMarkers: ['burning'],
  pool: { attack: 1, mastery: 0, agility: 0 },
};
const markerContext = (): AttackContext => ({
  action: markerAction,
  kind: 'ranged',
  attackDiceReady: true,
  initialAttackDice: [die('attack', 'success', 1)],
  defenseDiceReady: true,
  initialDefenseDice: [die('defense', 'success', 2)],
  defender: {
    name: 'Цель',
    size: 'infantry',
    defensePool: { defense: 1, agility: 0 },
    maxHp: 5,
    properties: { defenses: [], vulnerabilities: [], immunities: [] },
  },
});
const markerResult = resolveAttack(markerContext(), 'Цель');
expect(
  markerResult.effectMarkers.includes('burning'),
  'Маркер «Цель получает…» не применён при отменённом успехе атаки',
);

const relicAction: ActionTile = {
  ...markerAction,
  id: 'audit-relic',
  targetMarkers: undefined,
  relic: true,
};
const relicResult = resolveAttack(
  {
    ...markerContext(),
    action: relicAction,
    initialAttackDice: [die('attack', 'critical', 3)],
    initialDefenseDice: [die('defense', 'critical', 4)],
  },
  'Цель',
);
expect(
  relicResult.damageToDefender > 0,
  'Реликт не защитил Критический Успех Атаки от Крита Защиты',
);

console.log('card-rules-audit-smoke: ok');
