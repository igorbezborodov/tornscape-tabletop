/**
 * Каждая карта каталога должна попадать хотя бы в один момент движка:
 * иначе у неё есть эффект, но нет окна розыгрыша. Тест также следит,
 * чтобы ни один класс моментов не остался без карт (признак дрейфа).
 */
import { readFileSync } from 'node:fs';
import {
  GOD_CARD_TIMING_LABEL,
  godCardTimingsFor,
  type GodCardTiming,
} from '../src/lib/godCardWindowMatrix';
import type { GodCardInput } from '../src/types/game';

const catalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const spells = catalog.filter(card => card.kind === 'spell');

const unclassified: string[] = [];
const counts = new Map<GodCardTiming, number>();
for (const card of spells) {
  const timings = godCardTimingsFor(card);
  if (timings.length === 0) {
    unclassified.push(`${card.slug} (${card.conditionText ?? '—'})`);
    continue;
  }
  for (const timing of timings) {
    counts.set(timing, (counts.get(timing) ?? 0) + 1);
  }
}

if (unclassified.length > 0) {
  throw new Error(
    `Карты без окна розыгрыша (${unclassified.length}): ${unclassified.join('; ')}`,
  );
}
const expectedTimings = Object.keys(GOD_CARD_TIMING_LABEL) as GodCardTiming[];
const unused = expectedTimings.filter(timing => !counts.has(timing));
if (unused.length > 0) {
  throw new Error(
    `Моменты без карт (проверьте матрицу): ${unused
      .map(timing => `${timing} — ${GOD_CARD_TIMING_LABEL[timing]}`)
      .join('; ')}`,
  );
}

console.log(`OK: матрица окон покрывает ${spells.length} карт`);
for (const timing of expectedTimings) {
  console.log(`  ${GOD_CARD_TIMING_LABEL[timing]}: ${counts.get(timing)}`);
}
