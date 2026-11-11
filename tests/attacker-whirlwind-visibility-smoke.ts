/**
 * Если активная миниатюра стоит вплотную к Укрывающему Вихрю, её
 * собственная Слепая Зона тоже скрывает цель. Видимость взаимна.
 */
import { generateHexsonGrid, hexKey } from '../src/lib/hex';
import { canSee } from '../src/lib/visibility';
import type { Unit } from '../src/types/game';

const { hexsonCenters } = generateHexsonGrid(12);
const unit = (id: string, position: { q: number; r: number }): Unit =>
  ({
    id,
    name: id,
    player: 'player1',
    position,
    size: 'infantry',
    hp: 5,
    maxHp: 5,
    dead: false,
    deployed: true,
    reserve: false,
  }) as Unit;

const cover = { q: 0, r: 0 };
const attacker = unit('Стрелок у Вихря', { q: 2, r: -2 });
const target = unit('Цель', { q: 2, r: 4 });
for (const position of [cover, { q: 2, r: -3 }, { q: 2, r: 4 }]) {
  if (!hexsonCenters.has(hexKey(position))) {
    throw new Error(`Тестовая точка ${hexKey(position)} вне поля`);
  }
}

const result = canSee(
  attacker,
  target,
  new Map(),
  hexsonCenters,
  new Set([hexKey(cover)]),
);
if (result.visible || !result.hidden) {
  throw new Error(
    `Стрелок у Вихря видит цель: ${JSON.stringify(result)}`,
  );
}

const largeAttacker: Unit = {
  ...unit('Айрис', { q: 9, r: -7 }),
  size: 'largeInfantry',
  orientation: 0,
};
const largeTarget = unit('Готфрид', { q: 14, r: -6 });
const largeCover = { q: 11, r: -6 };
for (const position of [largeAttacker.position, largeTarget.position, largeCover]) {
  const center = [position, { q: 10, r: -8 }, { q: 14, r: -7 }].find(
    candidate => hexsonCenters.has(hexKey(candidate)),
  );
  if (!center) {
    throw new Error(`Точка ${hexKey(position)} вне поля`);
  }
}
const largeResult = canSee(
  largeAttacker,
  largeTarget,
  new Map(),
  hexsonCenters,
  new Set([hexKey(largeCover)]),
);
if (largeResult.visible || !largeResult.hidden) {
  throw new Error(
    `Крупная Пехота у Вихря видит цель: ${JSON.stringify(largeResult)}`,
  );
}

// Айрис стоит в самом Вихре: это не цель «за Укрытием», её можно выбрать.
const insideCoverAttacker = unit('Фельдфебель', { q: 13, r: -6 });
const insideCoverTarget: Unit = {
  ...unit('Айрис', { q: 11, r: -6 }),
  size: 'largeInfantry',
  orientation: 0,
};
const insideCover = { q: 11, r: -6 };
const insideResult = canSee(
  insideCoverAttacker,
  insideCoverTarget,
  new Map(),
  hexsonCenters,
  new Set([hexKey(insideCover)]),
);
if (!insideResult.visible) {
  throw new Error(
    `Цель в самом Вихре ошибочно скрыта: ${JSON.stringify(insideResult)}`,
  );
}

console.log('OK: Слепая Зона стрелка у Вихря скрывает цель');
