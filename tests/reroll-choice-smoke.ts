/** Игрок сам выбирает кубики для переброса Ловкостью и Кристаллом Эфира. */
import { advanceStagedAttack, spendCrystalReroll } from '../src/lib/combat';
import type { ActionTile, AttackContext, DieResult, StagedAttack } from '../src/lib/combat';
import type { DieFace, DieType } from '../src/types/game';

const originalRandom = Math.random;
Math.random = () => 0; // красный кубик выпадает Критическим Успехом.
try {
  const action: ActionTile = {
    id: 'test', name: 'Атака', kind: 'meleeAttack', timeCost: 1,
    range: 1, damage: 2, damageType: 'physical',
    pool: { attack: 3, mastery: 0, agility: 1 },
  };
  const die = (id: string, type: DieType, face: DieFace): DieResult => ({ id, type, face });
  const ctx = {
    action,
    kind: 'melee',
    defender: {
      name: 'Цель',
      size: 'infantry',
      defensePool: { defense: 1, agility: 1 },
      maxHp: 5,
    },
  } as AttackContext;
  const staged = {
    ctx,
    targetName: 'Цель',
    steps: [],
    attackDice: [
      die('success', 'attack', 'success'),
      die('blank', 'attack', 'blank'),
      die('agility', 'agility', 'success'),
    ],
    attackAfterAgility: [],
    defenseDice: [],
    phase: 'attackAgility',
    attackerStep4: 0,
    defenderStep5: 0,
    defenderStep8: 0,
    attackerStep9: 0,
    attackCrystalUsed: false,
    defenseCrystalUsed: false,
  } as StagedAttack;

  const advanced = advanceStagedAttack(staged, {
    agilityRerollIds: ['success'],
  });
  const rerolled = advanced.state.attackDice.find(item => item.id === 'success')!;
  const untouched = advanced.state.attackDice.find(item => item.id === 'blank')!;
  if (rerolled.face !== 'critical') {
    throw new Error('Выбранный успех не был переброшен Ловкостью');
  }
  if (untouched.face !== 'blank') {
    throw new Error('Невыбранный пустой кубик был переброшен без разрешения');
  }

  const crystal = spendCrystalReroll(
    {
      ...advanced.state,
      phase: 'attackerReroll',
      attackDice: [
        die('success2', 'attack', 'success'),
        die('blank2', 'attack', 'blank'),
      ],
    },
    'attack',
    ['success2'],
  );
  const crystalPicked = crystal.attackDice.find(item => item.id === 'success2')!;
  const crystalOther = crystal.attackDice.find(item => item.id === 'blank2')!;
  if (crystalPicked.face !== 'critical') {
    throw new Error('Кристалл не перебросил выбранный кубик');
  }
  if (crystalOther.face !== 'blank') {
    throw new Error('Кристалл перебросил невыбранный кубик');
  }
  if (!crystal.attackCrystalUsed) {
    throw new Error('Кристалл не отмечен использованным');
  }
  const multi = spendCrystalReroll(
    {
      ...advanced.state,
      phase: 'attackerReroll',
      attackDice: [
        die('multi-a', 'attack', 'success'),
        die('multi-b', 'attack', 'blank'),
      ],
      attackCrystalUsed: false,
    },
    'attack',
    ['multi-a', 'multi-b'],
  );
  if (
    multi.attackDice.find(item => item.id === 'multi-a')!.face !== 'critical' ||
    multi.attackDice.find(item => item.id === 'multi-b')!.face !== 'critical'
  ) {
    throw new Error('За несколько Кристаллов переброшены не все выбранные кубики');
  }

  // Переброс за способность на Шаге 4: выбран только второй кубик.
  const ability = advanceStagedAttack(
    {
      ...staged,
      phase: 'attackerReroll',
      attackDice: [
        die('ability-a', 'attack', 'blank'),
        die('ability-b', 'attack', 'blank'),
      ],
      attackerStep4: 1,
    },
    { abilityRerollIds: ['ability-b'] },
  );
  const abilityPicked = ability.state.attackDice.find(
    item => item.id === 'ability-b',
  )!;
  const abilityOther = ability.state.attackDice.find(
    item => item.id === 'ability-a',
  )!;
  if (abilityPicked.face !== 'critical') {
    throw new Error('Способность не перебросила выбранный кубик');
  }
  if (abilityOther.face !== 'blank') {
    throw new Error('Способность перебросила невыбранный кубик');
  }

  // Отказ от переброса: передан пустой список.
  const declined = advanceStagedAttack(
    {
      ...staged,
      phase: 'attackerReroll',
      attackDice: [die('skip-a', 'attack', 'blank')],
      attackerStep4: 1,
    },
    { abilityRerollIds: [] },
  );
  if (declined.state.attackDice[0]!.face !== 'blank') {
    throw new Error('Пустой список должен означать отказ от переброса');
  }
} finally {
  Math.random = originalRandom;
}

console.log('reroll-choice-smoke: ok');
