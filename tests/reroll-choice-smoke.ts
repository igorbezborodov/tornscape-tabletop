/** Игрок сам выбирает кубики для переброса Ловкостью и Кристаллом Эфира. */
import {
  advanceStagedAttack,
  spendAgilityReroll,
  spendCrystalReroll,
} from '../src/lib/combat';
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

  // Два успеха Ловкости можно потратить на один и тот же белый кубик:
  // первый переброс оставляет «Ничего», второй — «Успех». Успехи
  // расходуются по одному, с возможностью увидеть промежуточный результат.
  const defenseStaged = {
    ...staged,
    attackDice: [die('attack', 'attack', 'success')],
    defenseDice: [
      die('white', 'defense', 'blank'),
      die('green-1', 'agility', 'success'),
      die('green-2', 'agility', 'success'),
    ],
    phase: 'defenseAgility',
  } as StagedAttack;
  Math.random = () => 0.99;
  const afterFirst = spendAgilityReroll(defenseStaged, ['white']);
  const whiteFirst = afterFirst.defenseDice.find(
    item => item.id === 'white',
  )!;
  if (
    whiteFirst.face !== 'blank' ||
    (afterFirst.defenseAgilityUsed ?? 0) !== 1
  ) {
    throw new Error('Первый успех Ловкости не был потрачен отдельно');
  }
  Math.random = () => 0.2;
  const afterSecond = spendAgilityReroll(afterFirst, ['white']);
  const whiteSecond = afterSecond.defenseDice.find(
    item => item.id === 'white',
  )!;
  if (
    whiteSecond.face !== 'success' ||
    (afterSecond.defenseAgilityUsed ?? 0) !== 2
  ) {
    throw new Error('Второй успех Ловкости не перебросил тот же кубик');
  }
  if (spendAgilityReroll(afterSecond, ['white']) !== afterSecond) {
    throw new Error('Ловкость потратила больше успехов, чем было');
  }
  Math.random = () => 0;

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

  // Кристалл Эфира также может перебросить чёрный Кубик Мастерства.
  const crystalMastery = spendCrystalReroll(
    {
      ...advanced.state,
      phase: 'attackerReroll',
      attackDice: [
        die('crystal-mastery', 'mastery', 'blank'),
        die('crystal-red', 'attack', 'blank'),
      ],
      attackCrystalUsed: false,
    },
    'attack',
    ['crystal-mastery'],
  );
  if (
    crystalMastery.attackDice.find(item => item.id === 'crystal-mastery')!
      .face !== 'success'
  ) {
    throw new Error('Кристалл не перебросил выбранный чёрный кубик');
  }
  if (
    crystalMastery.attackDice.find(item => item.id === 'crystal-red')!.face !==
    'blank'
  ) {
    throw new Error('Кристалл затронул невыбранный красный кубик');
  }

  // Кристалл Эфира может перебросить и зелёный Кубик Ловкости —
  // как в броске атакующего, так и в броске защищающегося.
  const crystalAgility = spendCrystalReroll(
    {
      ...advanced.state,
      phase: 'attackerReroll',
      attackDice: [
        die('crystal-agility', 'agility', 'blank'),
        die('crystal-agility-red', 'attack', 'blank'),
      ],
      attackCrystalUsed: false,
    },
    'attack',
    ['crystal-agility'],
  );
  if (
    crystalAgility.attackDice.find(item => item.id === 'crystal-agility')!
      .face !== 'success'
  ) {
    throw new Error('Кристалл не перебросил выбранный зелёный кубик атакующего');
  }
  if (
    crystalAgility.attackDice.find(
      item => item.id === 'crystal-agility-red',
    )!.face !== 'blank'
  ) {
    throw new Error('Кристалл затронул невыбранный красный кубик рядом с зелёным');
  }
  const crystalDefenseAgility = spendCrystalReroll(
    {
      ...advanced.state,
      phase: 'defenderDefenseReroll',
      defenseDice: [
        die('crystal-defense-agility', 'agility', 'blank'),
        die('crystal-defense-white', 'defense', 'blank'),
      ],
      defenseCrystalUsed: false,
    },
    'defense',
    ['crystal-defense-agility'],
  );
  if (
    crystalDefenseAgility.defenseDice.find(
      item => item.id === 'crystal-defense-agility',
    )!.face !== 'success'
  ) {
    throw new Error('Кристалл не перебросил зелёный кубик защищающегося');
  }
  if (
    crystalDefenseAgility.defenseDice.find(
      item => item.id === 'crystal-defense-white',
    )!.face !== 'blank'
  ) {
    throw new Error('Кристалл затронул невыбранный белый кубик рядом с зелёным');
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

  // Чёрный Кубик Мастерства тоже входит в пул переброса за способности.
  const mastery = advanceStagedAttack(
    {
      ...staged,
      phase: 'attackerReroll',
      attackDice: [
        die('ability-mastery', 'mastery', 'blank'),
        die('ability-red', 'attack', 'blank'),
      ],
      attackerStep4: 1,
    },
    { abilityRerollIds: ['ability-mastery'] },
  );
  if (
    mastery.state.attackDice.find(item => item.id === 'ability-mastery')!
      .face !== 'success'
  ) {
    throw new Error('Способность не перебросила выбранный чёрный кубик');
  }
  if (
    mastery.state.attackDice.find(item => item.id === 'ability-red')!.face !==
    'blank'
  ) {
    throw new Error('Переброс за способность затронул невыбранный красный кубик');
  }

  // На Шаге 5 защищающийся также может выбрать чёрный кубик.
  const defenderMastery = advanceStagedAttack(
    {
      ...staged,
      phase: 'defenderReroll',
      attackDice: [
        die('defense-mastery', 'mastery', 'success'),
        die('defense-red', 'attack', 'success'),
      ],
      defenderStep5: 1,
    },
    { abilityRerollIds: ['defense-mastery'] },
  );
  if (
    defenderMastery.state.attackDice.find(
      item => item.id === 'defense-mastery',
    )!.face !== 'success'
  ) {
    throw new Error('Защищающийся не перебросил выбранный чёрный кубик');
  }
  if (
    defenderMastery.state.attackDice.find(item => item.id === 'defense-red')!
      .face !== 'success'
  ) {
    throw new Error('Переброс защищающегося затронул невыбранный красный кубик');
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
