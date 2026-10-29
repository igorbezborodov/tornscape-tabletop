import { canSee } from '../src/lib/visibility';
import { createWhirlwind, poorVisibilityHexsons } from '../src/lib/whirlwinds';
import { hexKey } from '../src/lib/hex';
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

const centers = new Set(
  [
    { q: 0, r: 0 },
    { q: 3, r: -1 },
    { q: 6, r: -2 },
    { q: 2, r: -3 },
    { q: 9, r: -3 },
    { q: 10, r: -1 },
    { q: 12, r: -4 },
  ].map(hexKey),
);
const terrain = new Map([
  [hexKey({ q: 3, r: -1 }), { type: 'ruins' as const }],
  [hexKey({ q: 4, r: -1 }), { type: 'ruins' as const }],
]);

// Цель стоит в Гексе, который действительно смежен с укрытием.
const target = unit('target', { q: 5, r: -1 });

// Атакующий на той же Линии Гексонов, что и цель, видит её, даже если
// формально находится в секторе Слепой Зоны или рядом с укрытием.
const sameLine = unit('same-line', { q: 0, r: 0 });
if (!canSee(sameLine, target, terrain, centers).visible) {
  throw new Error('Цель на одной Линии Гексонов не должна быть скрыта');
}

// Атакующий с противоположной от укрытия стороны — в Слепой Зоне.
const behindCover = unit('behind-cover', { q: 2, r: -3 });
if (canSee(behindCover, target, terrain, centers).visible) {
  throw new Error('Цель за укрытием должна быть скрыта со стороны Слепой Зоны');
}

// Та же соседняя группа Гексонов, но конкретный Гекс цели не касается
// укрытия — цель видна.
const farInAdjacentHexson = unit('far', { q: 7, r: -2 });
if (!canSee(behindCover, farInAdjacentHexson, terrain, centers).visible) {
  throw new Error(
    'Цель в соседнем Гексоне, но не в смежном с укрытием Гексе должна быть видна',
  );
}

// Если укрытие у самого стрелка, его Слепая Зона тоже скрывает цель.
if (canSee(target, behindCover, terrain, centers).visible) {
  throw new Error('Стрелок у укрытия не должен видеть цель в своей Слепой Зоне');
}

if (!canSee(sameLine, target, terrain, centers).visible) {
  throw new Error('Проверка линии видимости нестабильна');
}

const vortex = createWhirlwind({ q: 0, r: 0 });
const poorZones = poorVisibilityHexsons(vortex);
if (poorZones.length !== 1 || poorZones[0] !== hexKey({ q: 0, r: 0 })) {
  throw new Error('Плохая Видимость должна быть только в Гексоне Вихря');
}

console.log('OK: линия видимости, укрытие и Плохая Видимость');
