import { canSee } from '../src/lib/visibility';
import { createWhirlwind, poorVisibilityHexsons } from '../src/lib/whirlwinds';
import {
  generateHexsonGrid,
  hexKey,
  hexesOfHexson,
  hexsonLine,
  HEXSON_DIRS,
} from '../src/lib/hex';
import type { HexCoord, Unit } from '../src/types/game';

const unit = (id: string, position: HexCoord): Unit =>
  ({
    id,
    name: id,
    player: 'player1',
    position,
    size: 'infantry',
    hp: 10,
    maxHp: 10,
    dead: false,
    deployed: true,
    reserve: false,
  }) as Unit;

// Полная сетка Гексонов: важен именно стык Гексонов и Гексов.
const { hexsonCenters } = generateHexsonGrid(9);

// Цель A стоит Гексоне, смежном с Укрытием C. Её позиция — Гекс у края
// Гексона, поэтому между Миниатюрой и Укрывающим Ландшафтом есть настоящее
// соседство Гексов.
const targetCenter: HexCoord = { q: 1, r: 2 };
const coverCenter: HexCoord = { q: 4, r: 1 };
const towardCover = 1; // направление targetCenter -> coverCenter
const targetPosition = hexsonLine(targetCenter, coverCenter)[1];
const target = unit('target', targetPosition);

const terrain = new Map(
  hexesOfHexson(coverCenter).map(hex => [
    hexKey(hex),
    { type: 'ruins' as const },
  ]),
);

// Две точки на границах Слепой Зоны: по правилам Миниатюра, стоящая на
// Линии Гексонов с A, видит A.
const boundaryLeft = unit('boundary-left', {
  q: targetCenter.q + 2 * HEXSON_DIRS[(towardCover + 5) % 6].q,
  r: targetCenter.r + 2 * HEXSON_DIRS[(towardCover + 5) % 6].r,
});
const boundaryRight = unit('boundary-right', {
  q: targetCenter.q + 2 * HEXSON_DIRS[(towardCover + 1) % 6].q,
  r: targetCenter.r + 2 * HEXSON_DIRS[(towardCover + 1) % 6].r,
});
if (!canSee(boundaryLeft, target, terrain, hexsonCenters).visible) {
  throw new Error(
    'Цель на Линии Гексонов с укрывшейся Миниатюрой должна быть видна (левая граница)',
  );
}
if (!canSee(boundaryRight, target, terrain, hexsonCenters).visible) {
  throw new Error(
    'Цель на Линии Гексонов с укрывшейся Миниатюрой должна быть видна (правая граница)',
  );
}

// Точка внутри угла, за Укрытием: не видит.
const inside = unit('inside', {
  q: targetCenter.q + 2 * HEXSON_DIRS[towardCover].q,
  r: targetCenter.r + 2 * HEXSON_DIRS[towardCover].r,
});
const insideResult = canSee(inside, target, terrain, hexsonCenters);
if (insideResult.visible || !insideResult.inBlindZone) {
  throw new Error('Цель за укрытием внутри Слепой Зоны должна быть скрыта');
}
if (!insideResult.inDefenderBlindZone) {
  throw new Error('Атакующий внутри Слепой Зоны цели должен быть отмечен отдельно');
}

// Снаружи угла — видит.
const outside = unit('outside', {
  q: targetCenter.q + 2 * HEXSON_DIRS[(towardCover + 3) % 6].q,
  r: targetCenter.r + 2 * HEXSON_DIRS[(towardCover + 3) % 6].r,
});
if (!canSee(outside, target, terrain, hexsonCenters).visible) {
  throw new Error('Миниатюра вне Слепой Зоны должна видеть цель');
}

// Видимость взаимна: из точки внутри Слепой Зоны цель тоже не видит.
const reverseVisibility = canSee(target, inside, terrain, hexsonCenters);
if (reverseVisibility.visible) {
  throw new Error('Стрелок не должен видеть Миниатюру в своей Слепой Зоне');
}
if (reverseVisibility.inDefenderBlindZone) {
  throw new Error('Обратная проверка не должна помечать атакующего в Слепой Зоне цели');
}

const vortex = createWhirlwind({ q: 0, r: 0 });
const poorZones = poorVisibilityHexsons(vortex);
if (poorZones.length !== 1 || poorZones[0] !== hexKey({ q: 0, r: 0 })) {
  throw new Error('Плохая Видимость должна быть только в Гексоне Вихря');
}

console.log('OK: границы Линий Гексонов, Укрытие и Плохая Видимость');
