/**
 * У каждого юнита каталога должна быть карточка: своя или базовая
 * (варианты Хронка, Чазза и Айрис используют те же карты, что и база).
 */
import catalog from '../data/torn-catalog.json';
import cards from '../data/unit-cards.json';
import {
  CARD_SLUG_ALIASES,
  cardSlugForUnit,
} from '../src/lib/cardAliases';

const cardUnits = Object.values(cards.units) as Array<{ slug: string }>;
const cardSlugs = new Set(cardUnits.map(card => card.slug));
const catalogSlugs = new Set<string>();
for (const domain of catalog.domains) {
  for (const faction of domain.factions) {
    for (const hero of faction.heroes) {
      for (const unit of hero.units ?? []) {
        catalogSlugs.add(unit.techName);
        for (const requirement of unit.requires ?? []) {
          catalogSlugs.add(requirement.techName);
        }
      }
    }
  }
}

let direct = 0;
let aliased = 0;
for (const slug of catalogSlugs) {
  const source = cardSlugForUnit(slug);
  if (!cardSlugs.has(source)) {
    throw new Error(`Нет карточки для «${slug}» (искали ${source})`);
  }
  if (source === slug) direct += 1;
  else aliased += 1;
}

const extraAliases = Object.keys(CARD_SLUG_ALIASES).filter(
  slug => !catalogSlugs.has(slug),
);
if (extraAliases.length > 0) {
  throw new Error(`Алиасы для отсутствующих юнитов: ${extraAliases.join(', ')}`);
}
if (aliased !== Object.keys(CARD_SLUG_ALIASES).length) {
  throw new Error(
    `Использовано алиасов ${aliased}, объявлено ${Object.keys(CARD_SLUG_ALIASES).length}`,
  );
}
if (direct + aliased !== 278) {
  throw new Error(
    `Ожидалось 278 юнитов каталога, получено ${direct + aliased}`,
  );
}

console.log(
  `Карточные данные: ${direct} собственных + ${aliased} алиасов = ${direct + aliased} юнитов.`,
);
