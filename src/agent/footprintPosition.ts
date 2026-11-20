/**
 * Позиционная модель крупных следов: Большая/Огромная миниатюра занимает
 * несколько Гексонов, поэтому позиция у края/в проходе может оказаться
 * ловушкой без выхода. Оцениваем число соседних якорей, куда след ещё может
 * сместиться, и штрафуем «зажатые» позиции рядом с врагом.
 */
import { reachableAnchors, unitDistance } from '../lib/footprint';
import { movementProfile } from '../lib/movementRules';
import type { GameState } from '../store/gameStore';
import type { HexCoord, Unit } from '../types/game';

const isLargeFootprint = (unit: Unit): boolean =>
  unit.size === 'largeInfantry' || unit.size === 'big';

/** Бонус за мобильность крупного следа; 0 для обычной Пехоты. */
export const footprintMobilityScore = (
  state: GameState,
  unit: Unit,
  position: HexCoord,
): number => {
  if (!isLargeFootprint(unit)) return 0;
  const moved = { ...unit, position };
  const profile = movementProfile(state, moved);
  const exits = reachableAnchors(
    position,
    1,
    profile.step,
    profile.isAnchor,
    profile.canPass,
    profile.canStop,
  ).length;
  const base =
    exits >= 4 ? 0.5 : exits === 3 ? 0.2 : exits === 2 ? -0.4 : -1.2;
  if (exits > 2) return base;
  const enemiesNear = state.units.filter(
    enemy =>
      enemy.player !== unit.player &&
      !enemy.dead &&
      enemy.hp > 0 &&
      enemy.deployed &&
      !enemy.reserve &&
      unitDistance(enemy, moved, state.hexsonCenters) <= 1,
  ).length;
  return base - enemiesNear * 0.6;
};
