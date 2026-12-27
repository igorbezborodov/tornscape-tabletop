/**
 * Сценарный план на несколько Ходов: какие миниатюры назначаются на какие
 * Порталы. План пересчитывается из состояния, поэтому не теряется между
 * решениями и не требует отдельного хранилища.
 */
import { rearSupport } from './support';
import { hexDistance, hexsonOf } from '../lib/hex';
import type { GameState } from '../store/gameStore';
import type { HexCoord, PlayerId, Unit } from '../types/game';

export type PortalAssignment = {
  unitId: string;
  portal: HexCoord;
};

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

/**
 * Назначает до maxCampers миниатюр на разные Порталы. Сначала закрываются
 * Порталы, которые уже занимает враг или где нет своих; затем — ближайшие.
 * Остальные миниатюры остаются бойцами и не сбиваются к Порталам.
 */
export const portalAssignments = (
  state: GameState,
  player: PlayerId,
  maxCampers: number,
): PortalAssignment[] => {
  if (state.scenario !== 'portals') return [];
  const portals = state.scenarioMarkers
    .filter(marker => marker.isPortal)
    .map(marker => marker.position);
  if (portals.length === 0 || maxCampers <= 0) return [];
  const own = state.units.filter(unit => unit.player === player && alive(unit) && !unit.isItem);
  if (own.length === 0) return [];
  const enemies = state.units.filter(
    unit => unit.player !== player && alive(unit),
  );
  const occupants = (position: HexCoord) => {
    const occupiedBy = (units: Unit[]) =>
      units.filter(unit =>
        hexsonOf(unit.position, state.hexsonCenters).q === position.q &&
        hexsonOf(unit.position, state.hexsonCenters).r === position.r,
      ).length;
    return { own: occupiedBy(own), enemy: occupiedBy(enemies) };
  };
  const portalScore = (position: HexCoord): number => {
    const { own: ownCount, enemy } = occupants(position);
    return enemy * 3 - ownCount * 2;
  };
  const orderedPortals = [...portals].sort(
    (a, b) => portalScore(b) - portalScore(a),
  );
  const usedUnits = new Set<string>();
  const assignments: PortalAssignment[] = [];
  for (const portal of orderedPortals) {
    if (assignments.length >= maxCampers) break;
    const candidates = own
      .filter(unit => !usedUnits.has(unit.id))
      .sort(
        (a, b) =>
          3 * (Number(rearSupport(a)) - Number(rearSupport(b))) + hexDistance(
            hexsonOf(a.position, state.hexsonCenters),
            portal,
          ) -
          hexDistance(
            hexsonOf(b.position, state.hexsonCenters),
            portal,
          ),
      );
    const unit = candidates[0];
    if (!unit) break;
    usedUnits.add(unit.id);
    assignments.push({ unitId: unit.id, portal });
  }
  return assignments;
};
