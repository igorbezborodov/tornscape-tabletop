import { cardActionToTile } from '../src/lib/rosterRules';
import type { RosterUnitAction } from '../src/lib/rosterRules';

const cardAction = (
  name: string,
  kind: string,
  damage: number | null,
  text: string,
): RosterUnitAction => ({
  id: `test-${name}`,
  source: 'back',
  row: 1,
  sortOrder: 1,
  name,
  kind,
  timeCost: 1,
  range: null,
  damage,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [],
  text,
});

const rush = cardActionToTile(
  cardAction(
    'ЯРОСТНЫЙ РЫВОК',
    'action',
    null,
    'Может совершить движение на дистанцию 6 Гексов, после чего использовать Действие Удар Топором.',
  ),
);
if (rush.kind !== 'rush' || rush.range !== 6) {
  throw new Error(
    `Яростный Рывок получил вид ${rush.kind}, дистанцию ${rush.range}`,
  );
}
if (rush.rushAttackNames?.join('|') !== 'Удар Топором') {
  throw new Error(
    `Яростный Рывок потерял разрешённую Атаку: ${rush.rushAttackNames?.join('|')}`,
  );
}

const take = cardActionToTile(
  cardAction('ВЗЯТЬ', 'action', null, 'Возьмите или бросьте Маркер'),
);
if (take.kind !== 'takeItem') {
  throw new Error(`«ВЗЯТЬ» получило вид ${take.kind}, ожидался takeItem`);
}

const investigate = cardActionToTile(
  cardAction('ИССЛЕДОВАТЬ', 'action', null, 'Исследовать Эфирный Вихрь.'),
);
if (investigate.kind !== 'investigate') {
  throw new Error('Настоящее Исследование потеряло свой вид');
}

console.log('OK: особые действия не выдаются за Исследование');
