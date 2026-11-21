import type { Unit } from '../types/game';
import { hasAbility } from './abilities';

/** Конденсатор Молний: связывание даёт носителю дальнюю атаку. */
export const isCondenserItem = (item: Unit): boolean =>
  Boolean(
    item.isItem &&
      (/Конденсатор Молн/i.test(item.name) ||
        item.abilities?.some(ability => /УДАР МОЛНИИ/i.test(ability.name))),
  );

/**
 * «Генератор Молний»: метка союзника, которого могут выбирать способности
 * Конденсатора Молний. Сама способность ничего не делает — она открывает
 * носителю «Удар молнии» и разрешает «Заряженное оружие».
 */
export const hasLightningGenerator = (unit: Unit): boolean =>
  hasAbility(unit, 'ГЕНЕРАТОР МОЛНИЙ');

/**
 * Насколько предмет добавляет носителю новую возможность, а не дублирует её.
 *
 * Конденсатор Молний работает только у союзников с меткой «Генератор
 * Молний»: он даёт им дальнюю атаку. Пехоте без дальней атаки он полезнее
 * всего; стрелок с уже имеющейся (тем более цепной) дальней атакой получает
 * от него гораздо меньше.
 */
export const itemRoleFit = (item: Unit, unit: Unit): number => {
  if (!item.isItem || item.player !== unit.player || unit.isItem) return 0;
  if (unit.dead || unit.hp <= 0) return 0;
  if (isCondenserItem(item)) {
    if (!hasLightningGenerator(unit)) return 0;
    const ranged = (unit.attackTiles ?? []).filter(
      tile => tile.kind === 'rangedAttack',
    );
    const melee = (unit.attackTiles ?? []).some(
      tile => tile.kind === 'meleeAttack',
    );
    if (melee && ranged.length === 0) return 3.5;
    if (ranged.length > 0) {
      const chain = ranged.some(tile => Boolean(tile.chain));
      return chain ? -2 : 0.6;
    }
    return 0.5;
  }
  return 0;
};
