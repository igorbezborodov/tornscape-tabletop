/**
 * «Ядовитое облако» для Крупной Пехоты/Огромной не обязано появляться в
 * якорном Гексоне: законен любой Гексон её следа. Выбираем ближайшую к
 * атакующему часть следа вне Вихря, чтобы газ не оказался в скрытой части.
 */
import { poisonCloudCenterFor } from '../src/store/gameStore';
import { unitFootprint } from '../src/lib/footprint';
import { generateHexsonGrid, hexKey, hexsonOf } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import type { HexCoord, Unit } from '../src/types/game';

const { hexsonCenters } = generateHexsonGrid(30);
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
  }) as Unit;

const makeState = (whirlwindPosition: HexCoord) => ({
  hexsonCenters,
  whirlwinds: [createWhirlwind(whirlwindPosition, { domain: 'torgvar' })],
});

// Айрис: якорь 11,1, видимая часть 14,0, Вихрь 13,-2.
const first = poisonCloudCenterFor(
  makeState({ q: 13, r: -2 }),
  unit('Стрелок', 'infantry', { q: 16, r: -2 }),
  unit('Цель', 'largeInfantry', { q: 12, r: 0 }),
);
if (hexKey(first) !== '14,0') {
  throw new Error(`Облако у Айрис попало в ${hexKey(first)}, ожидалось 14,0`);
}

// Сервидим: якорь 17,-1, видимая часть 20,-2, Вихрь 19,-4.
const second = poisonCloudCenterFor(
  makeState({ q: 19, r: -4 }),
  unit('Стрелок', 'infantry', { q: 14, r: -5 }),
  unit('Цель', 'largeInfantry', { q: 18, r: -2 }),
);
if (hexKey(second) !== '20,-2') {
  throw new Error(`Облако у Сервидима попало в ${hexKey(second)}, ожидалось 20,-2`);
}

const target = unit('Пехота', 'infantry', { q: 12, r: 0 });
const infantry = poisonCloudCenterFor(
  makeState({ q: 19, r: -4 }),
  unit('Стрелок', 'infantry', { q: 14, r: -5 }),
  target,
);
if (
  hexKey(infantry) !== hexKey(hexsonOf(target.position, hexsonCenters))
) {
  throw new Error('У Пехотной цели облако должно остаться в её Гексоне');
}

const chosenFootprint = unitFootprint(
  unit('Цель', 'largeInfantry', { q: 18, r: -2 }),
  hexsonCenters,
).hexsons.map(hexKey);
if (!chosenFootprint.includes(hexKey(second))) {
  throw new Error('Выбранный Гексон не принадлежит следу цели');
}

console.log('OK: Ядовитое облако ставится на видимую часть следа цели');
