import unitCards from '../data/unit-cards.json';
import heroCards from '../data/hero-cards.json';
import { cardActionToTile } from '../src/lib/rosterRules';
import { specialActionCategory } from '../src/store/gameStore';

const unmapped = new Set<string>();
let checked = 0;
for (const cards of [unitCards, heroCards]) {
  for (const unit of cards.units) {
    for (const action of unit.actions ?? []) {
      const tile = cardActionToTile({
        ...action,
        source: 'front',
        row: 1,
        sortOrder: 0,
      } as never);
      if (tile.kind !== 'special') continue;
      checked += 1;
      // Котельные действия разыгрываются отдельным механизмом предмета.
      if (/ОПУСТОШИТЬ КОТЕЛ/i.test(tile.name)) continue;
      if (!specialActionCategory(tile)) unmapped.add(tile.name);
    }
  }
}

if (unmapped.size > 0) {
  throw new Error(
    `Особые действия без обработчика: ${[...unmapped].join(', ')}`,
  );
}

console.log(`OK: ${checked} special-плиток покрыты обработчиками`);
