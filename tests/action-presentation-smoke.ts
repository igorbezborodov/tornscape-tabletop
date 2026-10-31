/** Подписи пулов и дальности: цвета кубиков и гексы/гексоны. */
import {
  formatDicePoolDetailed,
  formatRangeDistance,
} from '../src/lib/actionPresentation';

const pool = formatDicePoolDetailed({
  attack: 2,
  agility: 1,
  mastery: 2,
  defense: 1,
});
if (pool !== '2 красных кубика Атаки · 1 зелёный кубик Ловкости · 2 чёрных кубика Мастерства · 1 белый кубик Защиты') {
  throw new Error(`Неверная подпись пула: ${pool}`);
}

const cases: Array<[number, string, 'infantry' | 'big', string]> = [
  [1, 'meleeAttack', 'infantry', '1 гекс'],
  [2, 'meleeAttack', 'infantry', '2 гекса'],
  [2, 'meleeAttack', 'big', '2 гексона'],
  [2, 'rangedAttack', 'infantry', '2 гексона'],
  [3, 'step', 'big', '3 гексона'],
  [3, 'step', 'infantry', '3 гекса'],
  [5, 'rangedAttack', 'big', '5 гексонов'],
];
for (const [range, kind, size, expected] of cases) {
  const actual = formatRangeDistance(range, kind, size);
  if (actual !== expected) {
    throw new Error(`${kind}/${size}/${range}: получено ${actual}, ожидалось ${expected}`);
  }
}
if (formatRangeDistance(0, 'concentrate', 'infantry') !== null) {
  throw new Error('Нулевая дальность должна скрываться');
}

console.log('action-presentation-smoke: ok');
