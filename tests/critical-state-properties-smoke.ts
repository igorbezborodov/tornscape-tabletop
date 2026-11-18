/**
 * Все значки состояний с карточек должны попадать в плитки Действий,
 * а при критическом уроне применяться все сразу (их может быть несколько).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  cardActionToTile,
  type RosterUnitAction,
} from '../src/lib/rosterRules';
import { resolveAttack } from '../src/lib/combat';
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, DieResult, RosterUnitInput } from '../src/types/game';

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};
const units = JSON.parse(readFileSync('data/unit-cards.json', 'utf8')).units as Array<{
  slug: string;
  actions: RosterUnitAction[];
  notes?: string[];
}>;
const heroes = JSON.parse(readFileSync('data/hero-cards.json', 'utf8')).units as Array<{
  slug: string;
  actions: RosterUnitAction[];
}>;
const findCard = (slug: string) =>
  units.find(card => card.slug === slug) ?? heroes.find(card => card.slug === slug);
const findAction = (slug: string, name: string) => {
  const card = findCard(slug);
  expect(Boolean(card), `Нет карты ${slug}`);
  const action = card!.actions.find(item => item.name === name);
  expect(Boolean(action), `Нет действия ${name} у ${slug}`);
  return cardActionToTile(action!);
};

const wolf = findAction('twins_wolf', 'УДАР КОГТЯМИ');
expect(
  wolf.effectsOnCritical?.includes('bleeding') === true,
  'Удар когтями Вольфа не накладывает Кровотечение',
);
const shieldman = findAction('shieldman', 'УДАР МОЛОТОМ');
expect(
  shieldman.effectsOnCritical?.includes('stunned') === true,
  'Удар молотом Стража не накладывает Оглушение',
);
expect(
  !shieldman.fastAttack,
  'Молния ошибочно считается Быстрой Атакой у Удара молотом',
);
const stoss = findAction('stosskrieger_1', 'УДАР БУЛАВОЙ');
expect(
  stoss.effectsOnCritical?.includes('stunned') === true &&
    stoss.effectsOnCritical?.includes('poisoned') === true,
  `Удар булавой Штосскригера должен накладывать Оглушение и Отравление, получено ${JSON.stringify(stoss.effectsOnCritical)}`,
);
expect(
  !stoss.fastAttack,
  'Молния ошибочно считается Быстрой Атакой у Удара булавой',
);
const huntress = findAction('huntress_krea', 'ЗАМЕДЛЯЮЩИЕ СТРЕЛЫ');
expect(
  huntress.effectsOnCritical?.includes('slowed') === true,
  'Замедляющие стрелы не накладывают Замедление',
);
const musketeer = findAction('guardsman_musketeer', 'ВЫСТРЕЛ ЗАЖИГАТЕЛЬНЫЙ');
expect(
  musketeer.effectsOnCritical?.includes('burning') === true,
  'Зажигательный выстрел не накладывает Горение',
);
const verena = findAction('twins_verena', 'ПОДАВЛЯЮЩИЙ ОГОНЬ');
expect(
  verena.effectsOnCritical?.includes('panic') === true,
  'Подавляющий огонь Верены не накладывает Панику',
);

const dbCheck = createRequire(import.meta.url)('better-sqlite3') as new (
  path: string,
  options?: { readonly?: boolean },
) => {
  prepare: (sql: string) => {
    get: (...args: unknown[]) => { propertiesJson: string } | undefined;
  };
  close: () => void;
};
const db = new dbCheck('prisma/dev.db', { readonly: true });
try {
  const row = db
    .prepare(
      `SELECT ua.propertiesJson AS propertiesJson
         FROM unit_actions ua JOIN units u ON u.id = ua.unitId
        WHERE u.slug = 'stosskrieger_1' AND ua.name = 'УДАР БУЛАВОЙ'`,
    )
    .get();
  expect(Boolean(row), 'В БД нет действия Штосскригера');
  const dbProps = JSON.parse(row!.propertiesJson) as string[];
  expect(
    dbProps.includes('Оглушение') && dbProps.includes('Отравление'),
    `В БД у Штосскригера нет обоих состояний: ${row!.propertiesJson}`,
  );
} finally {
  db.close();
}

const multiTile: ActionTile = {
  id: 'double-state-test',
  name: 'Двойной эффект',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
  effectsOnCritical: ['bleeding', 'poisoned'],
};
const crit: DieResult = { id: 'crit-1', type: 'attack', face: 'critical' };
const result = resolveAttack(
  {
    action: multiTile,
    kind: 'melee',
    initialAttackDice: [crit],
    attackDiceReady: true,
    initialDefenseDice: [],
    defenseDiceReady: true,
    defenderKeywords: [],
    defenderWounded: false,
    defenderStatuses: [],
    defender: {
      name: 'Цель',
      size: 'infantry',
      defensePool: { defense: 0, agility: 0 },
      maxHp: 10,
    },
  },
  'Цель',
);
expect(result.stateMarker === 'bleeding', `Первый маркер: ${result.stateMarker}`);
expect(
  result.effectMarkers.includes('poisoned'),
  `Второй маркер не попал в эффекты: ${JSON.stringify(result.effectMarkers)}`,
);


// Старое сохранение: у плитки ещё нет новых полей, но её нужно обновить
// по таблице значков карточек.
const legacyTile: ActionTile = {
  id: 'legacy-stoss',
  name: 'УДАР БУЛАВОЙ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
  fastAttack: true,
};
const legacyUnit = (id: string, name: string): RosterUnitInput => ({
  id, name, size: 'infantry', maxHp: 10, movement: 3, runMovement: 6,
  canStep: true, canRun: true, defensePool: { defense: 1, agility: 0 },
  attackTiles: [legacyTile], points: 60, isLeader: true, keywords: [], abilities: [], equipment: [],
});
const buildRoster = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: 'Шмосскригер с булавой', points: 60,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0`,
  });
  selection.heroName = tag;
  return selection;
};
useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(buildRoster('p1')),
  expandUnitsForBattle(buildRoster('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
useGameStore.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === active.id
      ? { ...unit, name: 'Шмосскригер с булавой', attackTiles: [legacyTile] }
      : unit,
  ),
  matchFinished: false,
});
const snapshot = Object.fromEntries(
  Object.entries(useGameStore.getState()).filter(([, value]) => typeof value !== 'function'),
) as Record<string, unknown>;
useGameStore.getState().hydrateGame(snapshot);
const migrated = useGameStore.getState().units.find(unit => unit.id === active.id)!
  .attackTiles.find(tile => tile.name === 'УДАР БУЛАВОЙ');
expect(
  migrated?.effectsOnCritical?.includes('stunned') === true &&
    migrated?.effectsOnCritical?.includes('poisoned') === true,
  `Старое сохранение не получило оба состояния: ${JSON.stringify(migrated?.effectsOnCritical)}`,
);
expect(migrated?.fastAttack === false, 'Старая «Быстрая Атака» от молнии не снята');

console.log('OK: состояния с карточек и мультиэффекты при крите');

