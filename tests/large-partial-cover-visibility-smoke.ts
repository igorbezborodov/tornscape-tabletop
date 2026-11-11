/**
 * Крупная Пехота, один Гексон следа которой совпадает с Укрытием, не
 * становится невидимой целиком: Гексон в Укрытии не участвует в построении
 * Слепой Зоны. Атакующий, который видит остальные Гексоны, может стрелять.
 */
import { canSee } from '../src/lib/visibility';
import { unitFootprint } from '../src/lib/footprint';
import { generateHexsonGrid, hexKey } from '../src/lib/hex';
import type { HexCoord, Unit } from '../src/types/game';

const { hexsonCenters } = generateHexsonGrid(30);
const terrain = new Map();
const coverCenter: HexCoord = { q: 19, r: -4 };
const extraCovers = new Set([hexKey(coverCenter)]);

const unit = (
  id: string,
  size: Unit['size'],
  position: HexCoord,
): Unit =>
  ({
    id,
    name: id,
    player: 'player1',
    position,
    size,
    orientation: 0,
    hp: 10,
    maxHp: 10,
    dead: false,
    deployed: true,
    reserve: false,
    attackTiles: [],
    specialAttackTiles: [],
    temporaryActionTiles: [],
    statuses: [],
    stateMarkers: [],
  }) as Unit;

// Как в текущей партии: след цели занимает (18,-2), (19,-2), (19,-3),
// поэтому один его Гексон попадает в Гексон Вихря (19,-4).
const target = unit('Цель', 'largeInfantry', { q: 18, r: -2 });
const visibleAttacker = unit('Видит', 'infantry', { q: 14, r: -5 });
const hiddenAttacker = unit('Не видит', 'infantry', { q: 18, r: -6 });

const targetHexsons = unitFootprint(target, hexsonCenters).hexsons.map(hexKey);
if (!targetHexsons.includes(hexKey(coverCenter))) {
  throw new Error('Тестовая цель не заходит одним Гексоном в Укрытие');
}

const visible = canSee(
  visibleAttacker,
  target,
  terrain,
  hexsonCenters,
  extraCovers,
);
if (!visible.visible) {
  throw new Error(
    'Крупная Пехота частично в Укрытии ошибочно скрыта от видимого атакующего',
  );
}

// Из-за Укрытия, находящегося между миниатюрами, цель по-прежнему скрыта.
const hidden = canSee(
  hiddenAttacker,
  target,
  terrain,
  hexsonCenters,
  extraCovers,
);
if (hidden.visible) {
  throw new Error('Цель за Укрытием должна оставаться скрытой');
}

console.log('OK: частичное Укрытие Крупной Пехоты не скрывает её целиком');
