import {
  advanceStagedAttack,
  beginStagedAttack,
  previewDefensePool,
  resolveAttack,
  stagedAttackPreview,
  type AttackContext,
} from '../src/lib/combat';
import type { ActionTile } from '../src/types/game';

const randomQueue: number[] = [];
const setRandom = (...values: number[]): void => {
  randomQueue.length = 0;
  randomQueue.push(...values);
  Math.random = () => randomQueue.shift() ?? 0.99;
};

const action = (overrides: Partial<ActionTile> = {}): ActionTile => ({
  id: 'test-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 0, agility: 0, mastery: 0 },
  ...overrides,
});

const context = (
  tile: ActionTile,
  overrides: Partial<AttackContext['defender']> = {},
  ctxOverrides: Partial<AttackContext> = {},
): AttackContext => ({
  action: tile,
  kind: 'melee',
  defender: {
    name: 'Цель',
    size: 'infantry',
    defensePool: { defense: 3, agility: 0 },
    maxHp: 10,
    ...overrides,
  },
  ...ctxOverrides,
});

const defenseCount = (ctx: AttackContext): number =>
  resolveAttack(ctx, 'Цель').defenseDice.filter(die => die.type === 'defense')
    .length;
const agilityCount = (ctx: AttackContext): number =>
  resolveAttack(ctx, 'Цель').defenseDice.filter(die => die.type === 'agility')
    .length;

setRandom(0.99);
console.log('AP2', defenseCount(context(action({ armorPiercing: 2 }))));
if (defenseCount(context(action({ armorPiercing: 2 }))) !== 1) {
  throw new Error('Бронебойность 2 должна оставить 1 Кубик Защиты');
}
if (defenseCount(context(action({ armorPiercing: 1 }))) !== 2) {
  throw new Error('Бронебойность 1 должна оставить 2 Кубика Защиты');
}
// Минимум 1 белый куб: Бронебойность не может убрать последний Кубик Защиты.
if (
  defenseCount(
    context(action({ armorPiercing: 1 }), {
      defensePool: { defense: 1, agility: 0 },
    }),
  ) !== 1
) {
  throw new Error('Бронебойность 1 не должна убирать последний Кубик Защиты');
}
if (
  defenseCount(
    context(action({ armorPiercing: 2 }), {
      defensePool: { defense: 2, agility: 0 },
    }),
  ) !== 1
) {
  throw new Error('Бронебойность 2 не должна убирать последний Кубик Защиты');
}

// «Опутан» повышает Бронебойность до Ур.2 и убирает Кубики Ловкости.
// Предпросмотр должен совпадать с фактическим броском Защиты.
const entangledCtx = context(
  action({ armorPiercing: 1 }),
  { defensePool: { defense: 2, agility: 2 } },
  { defenderStatuses: ['entangled'] },
);
const entangledPreview = previewDefensePool(entangledCtx);
const entangledResult = resolveAttack(entangledCtx, 'Цель');
if (
  entangledPreview.defense !== 1 ||
  entangledPreview.agility !== 0 ||
  entangledResult.defenseDice.filter(die => die.type === 'defense').length !==
    1 ||
  entangledResult.defenseDice.filter(die => die.type === 'agility').length !== 0
) {
  throw new Error(
    `Предпросмотр «Опутанного» не совпал с броском: ${JSON.stringify(entangledPreview)} / ${JSON.stringify(entangledResult.defenseDice)}`,
  );
}
if (
  defenseCount(
    context(action({ armorPiercing: 2 }), { ignoreArmorRules: true }),
  ) !== 3
) {
  throw new Error('«Толстая Шкура» должна игнорировать Бронебойность');
}
if (
  defenseCount(
    context(action({ armorPiercing: 2 }), { ignoreArmorPiercing: true }),
  ) !== 3
) {
  throw new Error('«Укреплённые Пластины» должны игнорировать Бронебойность');
}
if (
  defenseCount(
    context(action({ armorPiercing: 1 }), {}, { ignoreDefenseDice: true }),
  ) !== 0
) {
  throw new Error('Бронебойность не должна возвращать запрещённые Кубики Защиты');
}

setRandom(0.99);
const crushing = resolveAttack(
  context(action({ damage: 5 }), {
    maxHp: 5,
    defensePool: { defense: 3, agility: 2 },
  }),
  'Цель',
);
console.log(
  'crushing',
  crushing.mustEvade,
  crushing.defenseDice.map(die => die.type),
);
if (!crushing.mustEvade) throw new Error('Сокрушительный Урон не включил Уклонение');
if (crushing.defenseDice.some(die => die.type === 'defense')) {
  throw new Error('При Сокрушительном Уроне остались щитовые кубики');
}
if (crushing.defenseDice.length !== 2) {
  throw new Error('При Сокрушительном Уроне должны бросаться только кубики Ловкости');
}

// Правила 1.13: Сокрушительный Урон сравнивает итоговый урон с бонусами
// (например, «Метка Солнца» +1: урон 4 + 1 = 5 при 5 Жизнях → Уклонение).
const bonusCrushing = resolveAttack(
  context(
    action({ damage: 4 }),
    { maxHp: 5, defensePool: { defense: 3, agility: 2 } },
    { damageBonus: 1 },
  ),
  'Цель',
);
if (!bonusCrushing.mustEvade) {
  throw new Error('Сокрушительный Урон не учёл бонус к урону (+1 → 5)');
}
if (bonusCrushing.defenseDice.some(die => die.type === 'defense')) {
  throw new Error('При Сокрушительном Уроне с бонусом остались щитовые кубики');
}
const noBonusCrushing = resolveAttack(
  context(action({ damage: 4 }), {
    maxHp: 5,
    defensePool: { defense: 3, agility: 2 },
  }),
  'Цель',
);
if (noBonusCrushing.mustEvade) {
  throw new Error('Без бонуса урон 4 при 5 Жизнях не включает Сокрушительный Урон');
}

const thickSkin = resolveAttack(
  context(action({ damage: 5 }), {
    maxHp: 5,
    defensePool: { defense: 3, agility: 2 },
    ignoreArmorRules: true,
  }),
  'Цель',
);
console.log('thick skin crushing', thickSkin.mustEvade, agilityCount(context(
  action({ damage: 5 }),
  { maxHp: 5, defensePool: { defense: 3, agility: 2 }, ignoreArmorRules: true },
)));
if (thickSkin.mustEvade) {
  throw new Error('«Толстая Шкура» должна игнорировать Сокрушительный Урон');
}
if (defenseCount(context(
  action({ damage: 5 }),
  { maxHp: 5, defensePool: { defense: 3, agility: 2 }, ignoreArmorRules: true },
)) !== 3) {
  throw new Error('«Толстая Шкура» должна сохранять щитовые кубики');
}

const plates = resolveAttack(
  context(action({ damage: 5 }), {
    maxHp: 5,
    defensePool: { defense: 3, agility: 2 },
    ignoreArmorPiercing: true,
  }),
  'Цель',
);
console.log('plates crushing', plates.mustEvade);
if (!plates.mustEvade) {
  throw new Error('«Укреплённые Пластины» не должны отменять Сокрушительный Урон');
}

// Пробивание: критический успех атаки перебрасывает один успех Защиты.
const breachingAction = action({
  damage: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
  breaching: true,
});
const breachingCtx = context(breachingAction, {
  defensePool: { defense: 2, agility: 0 },
});
setRandom(0, 0.2, 0.2, 0.99);
const breaching = resolveAttack(breachingCtx, 'Цель');
console.log(
  'breaching steps',
  breaching.steps.filter(step => step.title === 'Пробивание').length,
);
if (!breaching.steps.some(step => step.title === 'Пробивание')) {
  throw new Error('Пробивание не сработало');
}
setRandom(0, 0.2, 0.2);
const noBreachingThickSkin = resolveAttack(
  context(breachingAction, { defensePool: { defense: 2, agility: 0 }, ignoreArmorRules: true }),
  'Цель',
);
if (noBreachingThickSkin.steps.some(step => step.title === 'Пробивание')) {
  throw new Error('«Толстая Шкура» не отменила Пробивание');
}
setRandom(0, 0.2, 0.2);
const noBreachingPlates = resolveAttack(
  context(breachingAction, { defensePool: { defense: 2, agility: 0 }, ignoreArmorPiercing: true }),
  'Цель',
);
if (noBreachingPlates.steps.some(step => step.title === 'Пробивание')) {
  throw new Error('«Укреплённые Пластины» не отменили Пробивание');
}

// Пошаговая атака должна принудительно включать Уклонение до Броска Защиты.
setRandom(0.99);
const stagedCtx = context(action({ damage: 5 }), {
  maxHp: 5,
  defensePool: { defense: 3, agility: 2 },
});
const staged = beginStagedAttack(stagedCtx, 'Цель');
console.log('staged evasion', staged.ctx.evasion, stagedAttackPreview(staged).mustEvade);
if (!staged.ctx.evasion) {
  throw new Error('Пошаговая атака не включила Уклонение при Сокрушительном Уроне');
}
let stagedState = staged;
for (let index = 0; index < 4; index += 1) {
  const advanced = advanceStagedAttack(stagedState, { skipAgility: true });
  stagedState = advanced.state;
}
console.log(
  'staged defense dice',
  stagedState.defenseDice.map(die => die.type),
);
if (stagedState.defenseDice.some(die => die.type === 'defense')) {
  throw new Error('В пошаговой атаке при Сокрушительном Уроне остались щитовые кубики');
}

console.log('OK armor rules');
