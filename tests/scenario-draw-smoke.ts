import assert from 'node:assert/strict';
import { ETHEREAL_DECK } from '../src/lib/etherealPhenomena';
import { drawScenario, SCENARIO_BY_CARD } from '../src/lib/scenarioDraw';
import { SCENARIOS, SCENARIO_LIST } from '../src/lib/scenarios';
import { shuffle } from '../src/lib/shuffle';

// Номера из таблицы книги правил в порядке карт исходной колоды.
const original = [...ETHEREAL_DECK];
assert.equal(SCENARIO_LIST.length, 20);
assert.deepEqual(
  original.map(card => SCENARIOS[SCENARIO_BY_CARD[card]].number),
  [4, 1, 11, 6, 14, 9, 10, 13, 7, 5, 16, 3, 12, 15, 2, 8],
);
assert.deepEqual(drawScenario(() => 0), { scenario: 'meetingEngagement', cardName: 'Воздуховорот' });
assert.deepEqual(drawScenario(() => 0.999), { scenario: 'bloodAndFlame', cardName: 'Блуждающий Огонь' });
assert.deepEqual(ETHEREAL_DECK, original);

// Все 4 × 3 × 2 равновероятных ветви для четырёх маркеров реликвии.
const outcomes = new Set<string>();
for (let a = 0; a < 4; a++) {
  for (let b = 0; b < 3; b++) {
    for (let c = 0; c < 2; c++) {
      const rolls = [a / 4, b / 3, c / 2];
      outcomes.add(shuffle([1, 2, 3, 4], () => rolls.shift()!).join(''));
      assert.equal(rolls.length, 0);
    }
  }
}
assert.equal(outcomes.size, 24);
assert.deepEqual(shuffle([]), []);
assert.deepEqual(shuffle([1]), [1]);
assert.deepEqual(shuffle([1, 2, 2], () => 0), [2, 2, 1]);
