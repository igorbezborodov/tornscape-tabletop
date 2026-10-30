/**
 * Пулы кубиков всех карточек: белый кубик Защиты может отсутствовать
 * (defenseDice: null), но это не отменяет напечатанные зелёные кубики
 * Ловкости и не заменяет весь профиль расчётным значением.
 */
import cards from '../data/unit-cards.json';
import {
  cardActionToTile,
  cardCombatStats,
  deriveCombatStats,
  type RosterUnitOption,
} from '../src/lib/rosterRules';

const units = Object.values(cards.units) as Array<
  Record<string, unknown> & {
    slug: string;
    name: string;
    health: number | null;
    defenseDice: number | null;
    agilityDice: number | null;
    actions: Array<{
      id?: string;
      name: string;
      pool: { attack: number; mastery: number; agility: number };
    }>;
  }
>;

let checkedProfiles = 0;
let checkedActions = 0;
let nullWhiteProfiles = 0;
for (const unit of units) {
  const option = {
    ...unit,
    optionId: `test-${unit.slug}`,
    unitId: `test-${unit.slug}`,
    points: 50,
    actions: unit.actions ?? [],
  } as unknown as RosterUnitOption;
  const stats = cardCombatStats(option, deriveCombatStats(50));
  if (!stats) throw new Error(`${unit.slug}: карточка не распознана`);
  if (unit.defenseDice !== null || unit.agilityDice !== null) {
    const expected = {
      defense: unit.defenseDice ?? 0,
      agility: unit.agilityDice ?? 0,
    };
    if (
      stats.defensePool.defense !== expected.defense ||
      stats.defensePool.agility !== expected.agility
    ) {
      throw new Error(
        `${unit.slug}: защита ${stats.defensePool.defense}/${stats.defensePool.agility}, ` +
          `на карте ${expected.defense}/${expected.agility}`,
      );
    }
    checkedProfiles += 1;
    if (unit.defenseDice === null) nullWhiteProfiles += 1;
  }
  for (const action of unit.actions ?? []) {
    const tile = cardActionToTile(action as never);
    const pool = action.pool;
    if (
      (!tile.pool && pool.attack + pool.mastery + pool.agility > 0) ||
      (tile.pool &&
        (tile.pool.attack !== pool.attack ||
          tile.pool.mastery !== pool.mastery ||
          tile.pool.agility !== pool.agility))
    ) {
      throw new Error(
        `${unit.slug} / ${action.name}: пул ${JSON.stringify(
          tile.pool,
        )}, на карте ${JSON.stringify(pool)}`,
      );
    }
    checkedActions += 1;
  }
}

if (nullWhiteProfiles === 0) {
  throw new Error('Не найдено ни одной карточки без белого кубика Защиты');
}

const findUnit = (slug: string) => {
  const unit = units.find(item => item.slug === slug);
  if (!unit) throw new Error(`Нет карточки ${slug}`);
  return unit;
};
const expects: Array<[string, number, number]> = [
  ['sharifa', 0, 2],
  ['gahai_boomerang', 0, 2],
  ['alraune_blackthorn', 0, 1],
  ['homunculus', 0, 1],
  ['tormentor_krea', 1, 2],
  ['dalmar_shultz_unit', 1, 1],
];
for (const [slug, defense, agility] of expects) {
  const unit = findUnit(slug);
  const option = {
    ...unit,
    optionId: `test-${slug}`,
    unitId: `test-${slug}`,
    points: 50,
  } as unknown as RosterUnitOption;
  const stats = cardCombatStats(option, deriveCombatStats(50))!;
  if (
    stats.defensePool.defense !== defense ||
    stats.defensePool.agility !== agility
  ) {
    throw new Error(
      `${slug}: ожидалось ${defense}/${agility}, получено ` +
        `${stats.defensePool.defense}/${stats.defensePool.agility}`,
    );
  }
}

const dalmar = findUnit('dalmar_shultz_unit');
const shot = dalmar.actions!.find(action => action.name === 'ВЫСТРЕЛ')!;
const shotPool = shot.pool;
if (
  shotPool.attack !== 4 ||
  shotPool.mastery !== 2 ||
  shotPool.agility !== 1
) {
  throw new Error(`Дальмар: ВЫСТРЕЛ ${JSON.stringify(shotPool)}`);
}

console.log(
  `Проверено профилей: ${checkedProfiles}, из них без белой Защиты: ${nullWhiteProfiles}; действий: ${checkedActions}.`,
);
