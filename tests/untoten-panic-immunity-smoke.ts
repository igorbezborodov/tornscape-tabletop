/**
 * «Возвратившийся Мод.1» имеет карточный «Иммунитет к ментальным
 * источникам», который прямо запрещает Маркер Паники.
 */
import { isPanicImmune } from '../src/lib/abilities';
import { addStateMarker } from '../src/lib/stateMarkers';
import { makeTransformedUnit } from '../src/lib/summons';
import { summonTemplates } from '../src/lib/summonTemplates';
import { unitFromRoster } from '../src/lib/unitFactory';
import type { Unit } from '../src/types/game';

const source = unitFromRoster(
  {
    id: 'source',
    name: 'Пехотинец',
    size: 'infantry',
    maxHp: 6,
    movement: 3,
    runMovement: 6,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [],
    points: 50,
  },
  'player1',
  { q: 0, r: 0 },
  1,
);
const returned: Unit = makeTransformedUnit(
  summonTemplates.untoten,
  source,
  { q: 1, r: 0 },
);

if (!isPanicImmune(returned)) {
  throw new Error('Возвратившийся не получил иммунитет к ментальным источникам');
}
const panic = addStateMarker(returned, 'panic');
if (panic.applied) {
  throw new Error('Возвратившемуся ошибочно применён Маркер Паника');
}
if (!panic.reason?.includes('Паника')) {
  throw new Error(`Нет причины отказа в Панике: ${panic.reason ?? '—'}`);
}
if (returned.stateMarkers.includes('panic')) {
  throw new Error('Паника попала в состояние миниатюры');
}

console.log('untoten-panic-immunity-smoke: ok');
