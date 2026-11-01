import { generateHexsonGrid, hexKey } from '../src/lib/hex';
import { movementProfile } from '../src/lib/movementRules';
import { unitFootprint } from '../src/lib/footprint';
import type { TerrainData, Unit } from '../src/types/game';

const { hexes, hexsonCenters } = generateHexsonGrid(7);
const terrain = new Map<string, TerrainData>([
  ['9,0', { type: 'ruins', coverBonus: 0 }],
  ['9,-1', { type: 'ruins', coverBonus: 0 }],
]);
const baseUnit = {
  id: 'test-large',
  name: 'Крупный',
  player: 'player1',
  size: 'largeInfantry',
  position: { q: 8, r: 0 },
  orientation: 0,
  hp: 10,
  maxHp: 10,
  deployed: true,
  dead: false,
  underground: false,
  movement: 4,
  attackTiles: [],
  abilities: [],
  keywords: [],
  equipment: [],
  stateMarkers: [],
  statuses: [],
} as unknown as Unit;
const state = {
  units: [baseUnit],
  terrain,
  hexsonCenters,
  scenarioMarkers: [],
  whirlwinds: [],
  poisonClouds: [],
  deploymentZones: [],
} as never;

const footprint = unitFootprint(baseUnit, hexsonCenters);
const footprintKeys = footprint.hexes.map(hexKey).sort().join(',');
if (footprintKeys !== '8,0,9,-1,9,0') {
  throw new Error(`Неожиданный след крупной миниатюры: ${footprintKeys}`);
}

const ground = movementProfile(state, baseUnit);
if (ground.canStop({ q: 8, r: 0 })) {
  throw new Error('Обычная крупная миниатюра остановилась на Объёмном Ландшафте');
}
if (ground.canPass({ q: 8, r: 0 })) {
  throw new Error('Обычная крупная миниатюра прошла сквозь Объёмный Ландшафт');
}

const flyer = {
  ...baseUnit,
  abilities: [{ name: 'ПОЛЁТ - УРОВЕНЬ 1', text: '' }],
} as Unit;
const flight = movementProfile(state, flyer);
if (!flight.canPass({ q: 8, r: 0 })) {
  throw new Error('Полёт-1 не пролетает над Объёмным Ландшафтом');
}
if (flight.canStop({ q: 8, r: 0 })) {
  throw new Error('Полёт-1 разрешил закончить движение на Объёмном Ландшафте');
}

console.log('OK: крупные миниатюры не заканчивают движение на Объёмном Ландшафте');
