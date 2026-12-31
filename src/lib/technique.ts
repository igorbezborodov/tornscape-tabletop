/**
 * «Техника»: арки защиты машин.
 *
 * Большая/Огромная миниатюра с «Техникой» имеет переднюю, две боковые и
 * заднюю арки. Передняя арка направлена на два соседних Гексона; защита
 * выбирается по Гексону, который занимает атакующая миниатюра.
 *
 * Пока арки заданы для распознанных Больших машин; для остальных
 * миниатюр используется обычный единый пул Защиты.
 */

import { hasKeyword } from './abilities';
import type { DefenseArc, Unit } from '../types/game';
import { hexsonOf, hexToPixel, HEXSON_DIRS } from './hex';

/** Биссектриса двух передних направлений в координатах поля. */
export const machineFrontAngle = (unit: Unit): number | null => {
  if (!unit.defenseArcs || !hasKeyword(unit, 'Машина')) return null;
  const n = HEXSON_DIRS.length;
  const index = ((unit.orientation ?? 0) % n + n) % n;
  const a = hexToPixel(HEXSON_DIRS[index]!);
  const b = hexToPixel(HEXSON_DIRS[(index + 1) % n]!);
  return Math.atan2(a.y + b.y, a.x + b.x) * 180 / Math.PI;
};

const directionIndexFor = (defender: Unit, attacker: Unit, centers: Set<string>): number => {
  const from = hexsonOf(defender.position, centers);
  const to = hexsonOf(attacker.position, centers);
  const delta = { q: to.q - from.q, r: to.r - from.r };
  const point = hexToPixel(delta);
  if (Math.abs(point.x) < 1e-6 && Math.abs(point.y) < 1e-6) return -1;
  const length = Math.hypot(point.x, point.y);
  let best = 0;
  let bestDot = -Infinity;
  HEXSON_DIRS.forEach((dir, index) => {
    const vector = hexToPixel(dir);
    const dot = (vector.x * point.x + vector.y * point.y) / (Math.hypot(vector.x, vector.y) * length);
    if (dot > bestDot) {
      bestDot = dot;
      best = index;
    }
  });
  return best;
};

/** Арка атакующего относительно передней стороны защищающегося. */
export const defenseArcFor = (
  defender: Unit,
  attacker: Unit,
  hexsonCenters: Set<string>,
): DefenseArc => {
  if (!defender.defenseArcs) return 'front';
  if (defender.size !== 'big') return 'front';
  const direction = directionIndexFor(defender, attacker, hexsonCenters);
  if (direction < 0) return 'front';
  const relative =
    (direction - (defender.orientation ?? 0) + HEXSON_DIRS.length) %
    HEXSON_DIRS.length;
  if (relative === 0 || relative === 1) return 'front';
  if (relative === 2) return 'right';
  if (relative === 5) return 'left';
  return 'rear';
};

/** Количество Кубиков Защиты по арке; без арок — обычный пул. */
export const defenseDiceForArc = (unit: Unit, arc: DefenseArc): number =>
  unit.defenseArcs?.[arc] ?? unit.defensePool.defense;

/** Для Карт Богов и атак по полю защищающийся использует переднюю арку. */
export const frontArcDice = (unit: Unit): number =>
  defenseDiceForArc(unit, 'front');

/** Поворот машины: шесть направлений передней арки. */
export const nextTechniqueOrientation = (unit: Unit): number =>
  ((unit.orientation ?? 0) + 1) % 6;
