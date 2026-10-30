/**
 * Критический Успех Защиты гасится любым Успехом Атаки: сначала критическим,
 * затем обычным. Только непогашенный Крит Защиты наносит ответный урон.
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
  },
});

// Атака: Успех + Крит. Защита: два Крита + пустая Ловкость.
// Крит атаки гасит первый Крит Защиты, успех — второй. Урона нет никому.
const bothCanceled = resolveAttack(
  context(
    [die('attack', 'success', 1), die('attack', 'critical', 2)],
    [die('agility', 'blank', 3), die('defense', 'critical', 4), die('defense', 'critical', 5)],
  ),
  'Защитник',
);
console.log('both canceled', bothCanceled.damageToDefender, bothCanceled.damageToAttacker);
if (bothCanceled.damageToDefender !== 0) {
  throw new Error('Защитник получил урон, хотя его Криты погашены');
}
if (bothCanceled.damageToAttacker !== 0) {
  throw new Error('Защитник ударил в ответ, хотя его Криты погашены');
}

// Атака: один обычный Успех, Защита: один Крит. Обычный успех гасит Крит.
const successCancelsCrit = resolveAttack(
  context(
    [die('attack', 'success', 6)],
    [die('defense', 'critical', 7)],
  ),
  'Защитник',
);
if (successCancelsCrit.damageToDefender !== 0 || successCancelsCrit.damageToAttacker !== 0) {
  throw new Error('Обычный Успех Атаки не погасил Крит Защиты без ответного урона');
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

console.log('critical-defense-smoke: ok');
