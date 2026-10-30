/** Укрытие определяется по любому Гексу Гексона, а не только по центру. */
import { hexKey, hexesOfHexson } from '../src/lib/hex';
import { coverHexsons } from '../src/lib/visibility';
import type { TerrainType } from '../src/types/game';

const center = { q: 6, r: -2 };
const centers = new Set([hexKey(center)]);
const coverHex = hexesOfHexson(center).find(hex => hexKey(hex) !== hexKey(center))!;
const terrain = new Map<string, { type: TerrainType }>([
  [hexKey(coverHex), { type: 'ruins' }],
]);
const covers = coverHexsons(terrain, centers);
if (!covers.has(hexKey(center))) {
  throw new Error('Укрытие на краю Гексона не распознано');
}

console.log('cover-partial-hexson-smoke: ok');
