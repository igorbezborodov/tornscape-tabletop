import { rerollDie } from './dice';
import type { DieResult } from '../types/game';

/** Сколько успехов Ловкости доступно для переброса других кубиков. */
export const actionRollAgilityBudget = (dice: DieResult[]): number =>
  dice.filter(die => die.type === 'agility' && die.face === 'success')
    .length;

/**
 * Переброс выбранных кубиков действием. Ловкость не может перебрасывать
 * зелёные Кубики Ловкости, эфир — любые выпавшие кубики.
 */
export const rerollActionRollDice = (
  dice: DieResult[],
  selectedIds: string[],
  limit: number,
  source: 'agility' | 'ether',
): { dice: DieResult[]; count: number } => {
  const result = [...dice];
  let remaining = Math.max(0, limit);
  let count = 0;
  for (const id of selectedIds) {
    if (remaining <= 0) break;
    const index = result.findIndex(die => die.id === id);
    if (index < 0) continue;
    const die = result[index]!;
    if (source === 'agility' && die.type === 'agility') continue;
    result[index] = rerollDie(die);
    remaining -= 1;
    count += 1;
  }
  return { dice: result, count };
};
