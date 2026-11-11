/** «Связан в Ближнем Бою» определяется смежным Гексом, а не Гексоном. */
import { generateHexsonGrid, hexKey, hexsonOf } from '../src/lib/hex';
import { unitsAdjacent } from '../src/lib/footprint';
import type { Unit } from '../src/types/game';

const grid = generateHexsonGrid(7);
const centers = new Set(grid.hexsonCenters);
const unit = (
  size: Unit['size'],
  position: { q: number; r: number },
): Unit =>
  ({
    id: `${size}-${position.q},${position.r}`,
    name: `${size}`,
    size,
    position,
    orientation: 0,
    hp: 5,
    maxHp: 5,
  }) as Unit;

const big = unit('big', { q: 8, r: 2 });
const farButNextHexson = unit('infantry', { q: 6, r: 0 });
if (unitsAdjacent(farButNextHexson, big, centers)) {
  throw new Error(
    'Миниатюра через два Гекса в соседнем Гексоне считается Связанной',
  );
}
const touching = unit('infantry', { q: 7, r: 1 });
if (!unitsAdjacent(touching, big, centers)) {
  throw new Error('Миниатюра в смежном Гексе не считается Связанной');
}
const otherBig = unit('big', { q: 9, r: 4 });
if (!unitsAdjacent(otherBig, big, centers)) {
  throw new Error('Соседние Большие миниатюры должны быть Связаны');
}
if (hexsonOf(farButNextHexson.position, centers).q !== 7) {
  throw new Error('Проверка должна использовать соседний Гексон');
}

console.log('OK: смежность Больших миниатюр считается по Гексам');
