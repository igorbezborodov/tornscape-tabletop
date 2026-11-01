import { cardActionToTile } from '../src/lib/rosterRules';

const tile = cardActionToTile({
  id: 'knowledge',
  source: 'back',
  row: 3,
  sortOrder: 0,
  name: 'ЗНАНИЕ ОБ ЭФИРЕ',
  kind: 'action',
  timeCost: 1,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [],
  text: 'Совершить движение Эфирного Вихря (по правилам движения Вихрей).',
});
if (tile.range !== 1) {
  throw new Error(`«Знание об эфире» должно иметь дистанцию 1 Гекс, получено ${tile.range}`);
}

console.log('OK: «Знание об эфире» — дистанция 1 Гекс');
