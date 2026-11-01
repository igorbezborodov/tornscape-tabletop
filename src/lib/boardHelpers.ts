/**
 * Базовые помощники поля, общие для стора и правил движения.
 *
 * Вынесены из gameStore, чтобы чанк game-store не разрастался и чтобы
 * чистые правила движения могли импортировать их без цикла со стором.
 */
import { generateHexsonGrid, hexKey } from './hex';
import type { HexCoord, TerrainData } from '../types/game';

export const ROWS = 7;
export const { hexes: initialHexes, hexsonCenters: initialHexsonCenters } =
  generateHexsonGrid(ROWS);

export const inBounds = (h: HexCoord) =>
  initialHexes.some(hex => hex.q === h.q && hex.r === h.r);

export const terrainAt = (
  terrain: Map<string, TerrainData>,
  position: HexCoord,
): TerrainData | undefined => terrain.get(hexKey(position));

export const isCoverCell = (
  terrain: Map<string, TerrainData>,
  hex: HexCoord,
): boolean => {
  const cell = terrain.get(hexKey(hex));
  return cell ? cell.type === 'ruins' || cell.type === 'etherCrystals' : false;
};
