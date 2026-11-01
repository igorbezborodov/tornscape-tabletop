/**
 * Крит Защиты отменяет Крит Атаки; на обычный Успех Атаки он может ответить
 * уроном (и отменить этот Успех). Ответный урон — только в дистанции
 * Действия Ближнего Боя защищающегося.
 */
import { resolveAttack, type AttackContext } from '../src/lib/combat';
import type { ActionTile, DieResult, DieFace, DieType } from '../src/types/game';

const action: ActionTile = {
  id: 'crit-test', name: 'Удар', kind: 'meleeAttack', timeCost: 1,
  range: 1, damage: 3, damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const die = (type: DieType, face: DieFace, index: number): DieResult => ({
  id: `die-${index}`, type, face,
});
const context = (
  attack: DieResult[],
  defense: DieResult[],
  distanceToAttacker?: number,
): AttackContext => ({
  action,
  kind: 'melee',
  attackDiceReady: true,
  initialAttackDice: attack,
  defenseDiceReady: true,
  initialDefenseDice: defense,
  defender: {
    name: 'Защитник',
    size: 'infantry',
    defensePool: { defense: 2, agility: 1 },
    maxHp: 10,
    meleeAction: {
      id: 'counter', name: 'Удар клинком', kind: 'meleeAttack',
      timeCost: 1, range: 1, damage: 3,
      pool: { attack: 2, agility: 0, mastery: 0 },
    },
    frontArc: true,
    distanceToAttacker,
  },
});

// Атака: Успех + Крит. Защита: два Крита + пустая Ловкость.
// Первый Крит Защиты гасит Крит Атаки, второй отменяет обычный Успех
// и наносит ответный урон.
const bothApplied = resolveAttack(
  context(
    [die('attack', 'success', 1), die('attack', 'critical', 2)],
    [die('agility', 'blank', 3), die('defense', 'critical', 4), die('defense', 'critical', 5)],
  ),
  'Защитник',
);
console.log('both applied', bothApplied.damageToDefender, bothApplied.damageToAttacker);
if (bothApplied.damageToDefender !== 0) {
  throw new Error('Защитник получил урон, хотя его Криты погашены');
}
if (bothApplied.damageToAttacker !== 3) {
  throw new Error('Крит Защиты не нанёс ответный урон после отмены обычного Успеха');
}

// Атака: один обычный Успех, Защита: один Крит.
// Крит отменяет Успех и бьёт в ответ (пример из правил, Шаг 10).
const critCancelsSuccess = resolveAttack(
  context(
    [die('attack', 'success', 6)],
    [die('defense', 'critical', 7)],
  ),
  'Защитник',
);
if (
  critCancelsSuccess.damageToDefender !== 0 ||
  critCancelsSuccess.damageToAttacker !== 3
) {
  throw new Error('Крит Защиты должен отменить обычный Успех и нанести ответный урон');
}

// Атака: один Крит, Защита: три Крита. Первый погашен, два бьют в ответ.
const survivingCrits = resolveAttack(
  context(
    [die('attack', 'critical', 8)],
    [
      die('defense', 'critical', 9),
      die('defense', 'critical', 10),
      die('defense', 'critical', 11),
    ],
  ),
  'Защитник',
);
if (survivingCrits.damageToDefender !== 0) {
  throw new Error('Крит Атаки не был погашен Критом Защиты');
}
if (survivingCrits.damageToAttacker !== 6) {
  throw new Error(`Ожидался ответ на 6 урона, получено ${survivingCrits.damageToAttacker}`);
}

// Ответный урон возможен только в пределах дистанции Действия Ближнего Боя
// защищающегося. С дистанции 2 удар с дальностью 1 не бьёт в ответ.
const outOfCounterRange = resolveAttack(
  context(
    [die('attack', 'success', 12)],
    [die('defense', 'critical', 13)],
    2,
  ),
  'Защитник',
);
if (
  outOfCounterRange.damageToDefender !== 0 ||
  outOfCounterRange.damageToAttacker !== 0
) {
  throw new Error('Крит Защиты нанёс ответный урон вне дистанции своего действия');
}

console.log('critical-defense-smoke: ok');
