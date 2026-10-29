import { anchorPathBetween } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';

const start = { q: 0, r: 0 };
const forbidden = { q: 1, r: 0 };
const goal = { q: 2, r: 0 };

// Есть обход через (1,-1): (0,0) → (1,-1) → (2,-1) → (2,0).
const path = anchorPathBetween(
  start,
  goal,
  'hex',
  () => true,
  () => true,
  hex => hexKey(hex) === hexKey(forbidden),
);
if (!path) throw new Error('Безопасный обход не найден');
if (path.some(hex => hexKey(hex) === hexKey(forbidden))) {
  throw new Error(`Маршрут всё равно проходит через запрещённый Гекс: ${path.map(hexKey).join(' → ')}`);
}
if (hexKey(path[0]!) !== hexKey(start) || hexKey(path.at(-1)!) !== hexKey(goal)) {
  throw new Error('Обход не соединяет начало и цель');
}

// Если обхода нет, маршрут должен остаться доступным через запрещённый Гекс.
const onlyLine = new Set([hexKey(start), hexKey(forbidden), hexKey(goal)]);
const fallback = anchorPathBetween(
  start,
  goal,
  'hex',
  hex => onlyLine.has(hexKey(hex)),
  () => true,
  hex => hexKey(hex) === hexKey(forbidden),
);
if (!fallback || !fallback.some(hex => hexKey(hex) === hexKey(forbidden))) {
  throw new Error('Без обхода потерялся единственный маршрут');
}

console.log('OK: маршрут обходит Вихрь, если есть безопасный путь');
