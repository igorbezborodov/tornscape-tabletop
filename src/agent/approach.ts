import { isCoverCell } from '../lib/boardHelpers';
import { hexDistance, hexKey, hexNeighbors, hexsonOf } from '../lib/hex';
import { footprintHazardContacts } from '../lib/movementRules';
import type { GameState } from '../store/gameStore';
import type { HexCoord, Unit } from '../types/game';

// Расстояние до ближнего края чужой зоны по проходимым Гексам.
// Это ориентир для пехоты. Легальность маршрута и свободные атаки
// проверяются основной политикой по фактическому пути.
const routes = new WeakMap<GameState, Map<string, Map<string, number>>>();

export const approachDistance = (s: GameState, actor: Unit, to: HexCoord) => {
  const front = s.deploymentZones.find(z => z.player && z.player !== actor.player);
  if (!front?.hexsons.length) return 0;
  if (actor.flightLevel) return Math.max(0, Math.min(...front.hexsons.map(h => hexDistance(h, to))) - 1);
  let cache = routes.get(s);
  if (!cache) routes.set(s, cache = new Map());
  let distances = cache.get(front.id);
  if (!distances) {
    const goals = new Set(front.hexsons.map(hexKey));
    const cells = new Set(s.grid.filter(h => !isCoverCell(s.terrain, h)).map(hexKey));
    const queue = s.grid.filter(h => cells.has(hexKey(h)) && goals.has(hexKey(hexsonOf(h, s.hexsonCenters))));
    distances = new Map(queue.map(h => [hexKey(h), 0]));
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]!;
      const steps = distances.get(hexKey(current))! + 1;
      for (const neighbor of hexNeighbors(current)) {
        const key = hexKey(neighbor);
        if (!cells.has(key) || distances.has(key)) continue;
        distances.set(key, steps);
        queue.push(neighbor);
      }
    }
    cache.set(front.id, distances);
  }
  return distances.get(hexKey(to)) ?? Math.min(...front.hexsons.map(h => hexDistance(h, to)));
};

export const openingLane = (s: GameState, unit: Unit) => {
  const front = s.deploymentZones.find(z => z.player && z.player !== unit.player);
  if (!front?.hexsons.length) return 0;
  const to = unit.position;
  const distance = Math.min(...front.hexsons.map(h => hexDistance(h, to)));
  // У неподвижной головы первый выход ограничен радиусом из карты.
  const surface = unit.attackTiles.find(t => t.kind === 'surface');
  if (surface) return Math.max(-3, Math.min(5, (surface.range * 3 + 7 - distance) * 0.9));
  if (unit.size !== 'infantry' || unit.canStep === false || unit.isLeader) return 0;
  const sprint = s.scenario === 'breakthrough' && unit.canRun !== false;
  const melee = !unit.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction);
  if (!sprint && !melee) return 0;
  const steps = approachDistance(s, unit, to);
  const exits = hexNeighbors(to).filter(h => s.grid.some(g => g.q === h.q && g.r === h.r) &&
    !isCoverCell(s.terrain, h) && approachDistance(s, unit, h) < steps &&
    !footprintHazardContacts(s, unit, h).length);
  // Сравниваем обход и выходы, а не абсолютную координату стороны.
  return Math.min(2, exits.length) - Math.min(4, Math.max(0, steps - distance + 1)) -
    (sprint ? Math.max(-4, Math.min(4, steps - 10)) : 0);
};
