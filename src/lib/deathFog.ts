import { hexsonDistance, hexsonOf, hexKey } from './hex';
import { unitFootprint } from './footprint';
import type { DeploymentZone, HexCoord, Unit } from '../types/game';

/** Радиус Смертоносного Тумана в Гексонах на конец указанного Хода. */
export const deathFogRadiusForTurn = (turn: number): number => {
  if (turn < 2) return 0;
  if (turn <= 3) return 1;
  if (turn <= 5) return 2;
  return 3;
};

/** Гексоны у длинных краёв: зоны расстановки Верх/Низ. */
export const deathFogEdgeHexsons = (
  zones: DeploymentZone[],
): HexCoord[] => {
  const seen = new Map<string, HexCoord>();
  for (const zone of zones) {
    for (const center of zone.hexsons) {
      seen.set(hexKey(center), center);
    }
  }
  return [...seen.values()];
};

const withinRadius = (
  center: HexCoord,
  edgeHexsons: HexCoord[],
  radius: number,
): boolean =>
  edgeHexsons.some(edge => hexsonDistance(center, edge) <= radius);

/** Все Гексы поля, попадающие в текущую зону Тумана. */
export const deathFogHexKeysFor = (
  grid: HexCoord[],
  zones: DeploymentZone[],
  radius: number,
  hexsonCenters: Set<string>,
): Set<string> => {
  const keys = new Set<string>();
  if (radius <= 0) return keys;
  const edges = deathFogEdgeHexsons(zones);
  if (edges.length === 0) return keys;
  for (const hex of grid) {
    if (withinRadius(hexsonOf(hex, hexsonCenters), edges, radius)) {
      keys.add(hexKey(hex));
    }
  }
  return keys;
};

export const isPositionInDeathFog = (
  position: HexCoord,
  zones: DeploymentZone[],
  radius: number,
  hexsonCenters: Set<string>,
): boolean => {
  if (radius <= 0) return false;
  const edges = deathFogEdgeHexsons(zones);
  return (
    edges.length > 0 &&
    withinRadius(hexsonOf(position, hexsonCenters), edges, radius)
  );
};

export const isUnitInDeathFog = (
  unit: Unit,
  zones: DeploymentZone[],
  radius: number,
  hexsonCenters: Set<string>,
): boolean => {
  if (radius <= 0) return false;
  const edges = deathFogEdgeHexsons(zones);
  if (edges.length === 0) return false;
  return unitFootprint(unit, hexsonCenters).hexsons.some(center =>
    withinRadius(center, edges, radius),
  );
};
