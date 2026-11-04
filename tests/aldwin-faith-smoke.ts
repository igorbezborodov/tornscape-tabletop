/**
 * Алдвин Мортенсон: на карточке напечатаны все четыре приверженности,
 * поэтому обе версии должны сохранять их при исследовании Вихря.
 */
import unitCards from '../data/unit-cards.json';
import { faithDomainsOf } from '../src/lib/rosterRules';

const expected = ['torgvar', 'otraaks', 'rouna', 'noktiis'];
const aldwins = (unitCards as any).units.filter((unit: any) =>
  /^Алдвин Мортенсон/i.test(unit.name),
);
if (aldwins.length !== 2) {
  throw new Error(`Ожидались две версии Алдвина, найдено ${aldwins.length}`);
}
for (const card of aldwins) {
  const domains = faithDomainsOf(card.faith);
  if (
    domains.length !== expected.length ||
    expected.some(domain => !domains.includes(domain as never))
  ) {
    throw new Error(
      `${card.name}: приверженности ${JSON.stringify(card.faith)} → ${JSON.stringify(domains)}`,
    );
  }
}

console.log('OK: у обеих версий Алдвина все четыре приверженности');
