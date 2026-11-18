/**
 * «Меткий выстрел» Верены Бальдауф печатает на карте эффект «Отравление»
 * при критическом уроне. Проверяем данные карты, БД и миграцию старых
 * сохранений, где плитка осталась без этого эффекта.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
  type RosterUnitAction,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  path: string,
  options?: { readonly?: boolean },
) => {
  prepare: (sql: string) => { get: () => { propertiesJson: string } | undefined };
  close: () => void;
};

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const cards = JSON.parse(readFileSync('data/unit-cards.json', 'utf8')) as {
  units: Array<{ slug: string; actions: RosterUnitAction[] }>;
};
const verena = cards.units.find(unit => unit.slug === 'twins_verena');
expect(Boolean(verena), 'В data/unit-cards.json нет Верены Бальдауф');
const cardAction = verena!.actions.find(
  action => action.name === 'МЕТКИЙ ВЫСТРЕЛ',
);
expect(Boolean(cardAction), 'У Верены нет действия «Меткий выстрел»');

const tile = cardActionToTile(cardAction!);
expect(
  tile.damageType === 'poison',
  `Меткий выстрел должен быть Ядовитым уроном, получено ${tile.damageType}`,
);
expect(
  tile.effectOnCritical === 'poisoned',
  `Меткий выстрел должен накладывать Отравление при крите, получено ${tile.effectOnCritical}`,
);

const db = new Database('prisma/dev.db', { readonly: true });
try {
  const row = db
    .prepare(
      `SELECT ua.propertiesJson AS propertiesJson
         FROM unit_actions ua
         JOIN units u ON u.id = ua.unitId
        WHERE u.slug = 'twins_verena' AND ua.name = 'МЕТКИЙ ВЫСТРЕЛ'`,
    )
    .get();
  expect(Boolean(row), 'В БД нет плитки «МЕТКИЙ ВЫСТРЕЛ» Верены');
  expect(
    JSON.parse(row!.propertiesJson).includes('Отравление'),
    'В БД у «Меткого выстрела» не записан эффект «Отравление»',
  );
} finally {
  db.close();
}

const legacyTile: ActionTile = {
  id: 'verena-legacy',
  name: 'МЕТКИЙ ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 3,
  damageType: 'poison',
  pool: { attack: 2, mastery: 2, agility: 1 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  name,
  size: 'infantry',
  maxHp: 7,
  movement: 4,
  runMovement: 7,
  canStep: true,
  canRun: true,
  defensePool: { defense: 3, agility: 0 },
  attackTiles: [legacyTile],
  points: 60,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
});
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: 'Верена',
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-0`,
  });
  selection.heroName = tag;
  return selection;
};

useGameStore
  .getState()
  .startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const verenaUnit = base.units.find(item => item.player === 'player1')!;
useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === verenaUnit.id
      ? {
          ...item,
          name: 'Верена Бальдауф Эксперимент №13.2',
          attackTiles: [legacyTile],
        }
      : item,
  ),
  matchFinished: false,
});
const snapshot = Object.fromEntries(
  Object.entries(useGameStore.getState()).filter(
    ([, value]) => typeof value !== 'function',
  ),
) as Record<string, unknown>;
useGameStore.getState().hydrateGame(snapshot);
const migrated = useGameStore
  .getState()
  .units.find(item => item.id === verenaUnit.id);
const migratedTile = migrated?.attackTiles.find(
  item => item.name === 'МЕТКИЙ ВЫСТРЕЛ',
);
expect(
  migratedTile?.effectOnCritical === 'poisoned',
  'Старое сохранение Верены не получило эффект «Отравление» при крите',
);

console.log('OK: Меткий выстрел накладывает Отравление при крите');
