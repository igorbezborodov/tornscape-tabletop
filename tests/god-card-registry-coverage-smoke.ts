/**
 * Реестр Карт Богов должен покрывать весь каталог заклинаний: каждая карта
 * либо поддержана движком, либо у неё есть эффект — иначе она молча
 * выпадает из self-play и окна.
 */
import { readFileSync } from 'node:fs';
import { SIMPLE_GOD_CARD_EFFECTS } from '../src/lib/godCardEffects';
import { SUPPORTED_GOD_CARDS } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

const catalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const spells = catalog.filter(card => card.kind === 'spell');

const missingSupport = spells
  .filter(card => !SUPPORTED_GOD_CARDS.has(card.slug))
  .map(card => card.slug);
const missingEffects = spells
  .filter(card => (SIMPLE_GOD_CARD_EFFECTS[card.slug]?.length ?? 0) === 0)
  .map(card => card.slug);

if (missingSupport.length > 0) {
  throw new Error(
    `В SUPPORTED_GOD_CARDS нет ${missingSupport.length} карт: ${missingSupport.join(', ')}`,
  );
}
if (missingEffects.length > 0) {
  throw new Error(
    `Нет эффекта для ${missingEffects.length} карт: ${missingEffects.join(', ')}`,
  );
}

console.log(
  `OK: реестр покрывает все ${spells.length} заклинаний каталога`,
);
