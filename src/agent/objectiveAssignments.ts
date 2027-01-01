import { MAX_TURNS, type GameState } from '../store/gameStore';
import type { Unit, PlayerId, HexCoord } from '../types/game';
import { hexDistance, hexKey, hexsonOf } from '../lib/hex';
import { unitFootprint } from '../lib/footprint';
import { positionRisk } from './tactics';

type Marker = GameState['scenarioMarkers'][number];
const alive = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem && !u.underground;
function gap(s: GameState, actor: Unit, marker: Marker) {
  const shape = unitFootprint(actor, s.hexsonCenters);
  if (!marker.isPortal && shape.hexsons.some(h =>
      hexKey(h) === hexKey(hexsonOf(marker.position, s.hexsonCenters)))) return 0;
  return Math.min(...shape.hexes.map(h => hexDistance(h, marker.position)));
}

// Одному бойцу поручаем не более одной точки. Если противник может
// перехватить её следующим ходом, выбираем того, кто удержит перевес.
export function objectiveAssignments(s: GameState, player: PlayerId) {
  const orders = new Map<string, Marker>();
  if (s.turn <= 2 && s.scenario !== 'domination') return orders;
  if (!['domination','source','portals','sabotage'].includes(s.scenario)) return orders;
  const markers = s.scenarioMarkers.filter(m => m.kind === 'common' &&
    (m.isPortal || !m.homeOwner || m.homeOwner !== player ||
      (s.scenario !== 'sabotage' && s.scenario !== 'portals')));
  if (markers.length < 2) return orders;
  const candidates = s.units.filter(alive);
  const own = candidates.filter(u => u.player === player);
  const enemy = candidates.filter(u => u.player !== player);
  const reach = (u: Unit) => u.canRun !== false && !u.statuses.includes('rampage')
    ? u.runMovement ?? u.movement : u.canStep === false ? 0 : u.movement;
  const bids: { unit: Unit; marker: Marker; score: number }[] = [];
  for (const marker of markers) {
    const d = (u: Unit) => gap(s, u, marker);
    const occupying = own.filter(u => d(u) === 0);
    const foes = enemy.filter(u => d(u) === 0);
    const reply = enemy.filter(u => !u.activated && d(u) > 0 && d(u) <= reach(u));
    const value = (army: Unit[]) => army.reduce((sum, u) => sum + u.points, 0);
    const deficit = value(foes) + Math.max(0, ...reply.map(u => u.points)) - value(occupying);
    if (marker.isPortal && occupying.length) continue;
    if (occupying.length && deficit < 0) continue;
    if (s.scenario === 'domination' && marker.owner === player && !foes.length && !reply.length) continue;
    for (const unit of own) {
      if ((unit.activated && unit.id !== s.activation?.unitId) || !reach(unit) || d(unit) === 0 ||
          s.scenarioMarkers.some(m => m.carrierUnitId === unit.id)) continue;
      if (markers.some(m => gap(s, unit, m) === 0 && !own.some(a => a !== unit && gap(s, a, m) === 0))) continue;
      const steps = d(unit) / reach(unit);
      if (steps > 2 || (s.turn >= MAX_TURNS && steps > 1)) continue;
      const contest = marker.isPortal || s.scenario === 'domination' ? 0 :
        unit.points > deficit ? 2 : -1;
      const reserve = reply.length && steps > 1 ? 2 : 0;
      const score = 6 - steps * 2 - reserve + contest + Number(marker.owner !== player) -
        (unit.isLeader ? 2 : 0) - Math.min(2, reply.length);
      if (score > 0) bids.push({ unit, marker, score });
    }
  }
  const claimed = new Set<string>();
  for (const bid of bids.sort((a,b) => b.score - a.score)) {
    if (orders.has(bid.unit.id) || claimed.has(bid.marker.id)) continue;
    orders.set(bid.unit.id, bid.marker);
    claimed.add(bid.marker.id);
  }
  return orders;
}

export function objectiveProgress(s: GameState, actor: Unit, to: HexCoord, marker: Marker) {
  const remaining = gap(s, { ...actor, position: to }, marker);
  const advance = gap(s, actor, marker) - remaining;
  if (advance <= 0) return 0;
  const risk = positionRisk(s, actor.player, actor, to);
  const immediate = remaining === 0;
  if (!immediate && risk.lethal > 0.3) return 0;
  const exposed = risk.attackers > 1 && s.turn < MAX_TURNS;
  return (Math.min(2, advance) + (immediate ? 3 : 0)) * (1 - risk.lethal) * (exposed ? 0.5 : 1);
}
