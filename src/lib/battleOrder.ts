import type { RosterUnitInput } from '../types/game';

// Индекс при создании армии входит в id и определяет порядок обхода
// при равных оценках. Не меняем исходный выбор и связи между копиями.
export function stableBattleOrder(units: readonly RosterUnitInput[]): RosterUnitInput[] {
  const rank = (u: RosterUnitInput) => u.isLeader ? 0 :
    u.compositeRole === 'tail' || u.linkRole === 'member' || u.id.startsWith('companion:') ? 2 : 1;
  return units.map(unit => ({ unit, rank: rank(unit), key: unit.slug ?? unit.id,
    detail: JSON.stringify(unit) })).sort((a, b) => a.rank - b.rank ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : a.detail < b.detail ? -1 : a.detail > b.detail ? 1 : 0))
    .map(entry => entry.unit);
}
