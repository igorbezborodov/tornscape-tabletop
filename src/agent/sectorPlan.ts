import { MAX_TURNS, updateDominationMarkers, type GameState } from '../store/gameStore';
import { hexDistance, hexKey, hexsonOf } from '../lib/hex';
import { reachableAnchors, unitFootprint } from '../lib/footprint';
import { effectiveMovement } from '../lib/stateMarkers';
import { movementProfile, footprintHazardContacts } from '../lib/movementRules';
import type { HexCoord, Unit } from '../types/game';
import { replyLaw } from './sequence';
import { forecast } from './odds';
import { finalMargin } from './scoreForecast';

const move = (s: GameState, actor: Unit, position: HexCoord): GameState =>
  ({ ...s, units: s.units.map(u => u.id === actor.id ? { ...u, position } : u) });

// Ограниченная ветвь движения. Враг отвечает ближайшим доступным
// бойцом. Уже занявший точку может остаться на ней.
function approach(s: GameState, u: Unit, goal: HexCoord) {
  if (u.canStep === false || u.stateMarkers.includes('stunned')) return s;
  const profile = movementProfile(s, u);
  const reach = effectiveMovement(u, s.terrain.get(hexKey(u.position)));
  const cells = reachableAnchors(u.position, reach, profile.step, profile.isAnchor, profile.canPass, profile.canStop);
  const value = (h: HexCoord) => hexDistance(h, goal) +
    (footprintHazardContacts(s, u, h).length ? 3 : 0);
  let best = u.position;
  let cost = value(best);
  for (const cell of cells) {
    const next = value(cell);
    if (next < cost) { best = cell; cost = next; }
  }
  return move(s, u, best);
}

function settle(s: GameState) {
  if (s.scenario !== 'domination') return s;
  const markers = updateDominationMarkers(s.scenarioMarkers, s.units, s.hexsonCenters);
  const stats = { ...s.stats };
  if (s.turn % 2 === 0) for (const p of ['player1', 'player2'] as const) {
    const gained = markers.filter(m => m.kind === 'common' && m.owner === p).length;
    stats[p] = { ...stats[p], dominationPoints: stats[p].dominationPoints + gained };
  }
  return { ...s, scenarioMarkers: markers, stats };
}

export function twoTurnMargin(s: GameState, actor: Unit, to: HexCoord, goal: HexCoord) {
  let board = move(s, actor, to);
  const moved = board.units.find(u => u.id === actor.id)!;
  // Один ответ до следующей активации. Закон удара уже включает сближение.
  const risk = Math.max(0, ...board.units.filter(u => u.player !== actor.player &&
    u.deployed && !u.activated && !u.dead && u.hp > 0 && !u.isItem && !u.reserve && !u.underground)
    .map(u => {
      const hit = forecast(replyLaw(board, u, moved), moved.hp);
      return hit.kill * (actor.isLeader ? 4 : 2) + hit.dealt / Math.max(1, moved.hp);
    }));
  let trapped = false;
  if (risk > 0 && s.turn < MAX_TURNS) {
    const profile = movementProfile(board, moved);
    const reach = effectiveMovement(moved, board.terrain.get(hexKey(to)));
    trapped = moved.canStep === false || moved.stateMarkers.includes('stunned') ||
      !reachableAnchors(to, reach, profile.step, profile.isAnchor, profile.canPass, profile.canStop)
        .some(h => hexDistance(h, goal) > hexDistance(to, goal) && !footprintHazardContacts(board, moved, h).length);
  }
  const immediate = finalMargin(board, actor.player);
  const end = Math.min(MAX_TURNS, s.turn + 2);
  for (let turn = s.turn; turn <= end; turn++) {
    if (turn > s.turn) {
      board = { ...board, turn, activation: null };
      const next = board.units.find(u => u.id === actor.id)!;
      board = approach(board, next, goal);
    }
    const foe = board.units.filter(u => u.player !== actor.player && u.deployed && !u.reserve &&
      !u.underground && !u.dead && u.hp > 0 && !u.isItem && u.canStep !== false &&
      (turn > s.turn || !u.activated)).sort((a,b) =>
        hexDistance(a.position, goal) - hexDistance(b.position, goal))[0];
    if (foe) board = approach(board, foe, goal);
    if (turn < end) board = settle(board);
  }
  return finalMargin(board, actor.player) - risk * (trapped ? 1.4 : 1) + Math.min(0, immediate - finalMargin(s, actor.player));
}

export function sectorGoal(s: GameState, actor: Unit, assigned?: HexCoord) {
  if (s.turn >= MAX_TURNS) return;
  if (s.scenario === 'exodus' && s.scenarioMarkers.some(m =>
      m.kind === 'prisoner' && m.carrierUnitId === actor.id)) {
    const home = s.deploymentZones.find(z => z.player === actor.player);
    return home?.hexsons.slice().sort((a,b) =>
      hexDistance(actor.position, a) - hexDistance(actor.position, b))[0];
  }
  if (!['domination','source','portals'].includes(s.scenario)) return;
  // Подрыв даёт четыре очка. Пока заряд в игре, его носитель и
  // сопровождение следуют исходному плану доставки и перехвата.
  if (s.scenario === 'portals' && s.scenarioMarkers.some(m => m.isCharge)) return;
  const shape = unitFootprint(actor, s.hexsonCenters);
  const held = s.scenarioMarkers.find(m => m.kind === 'common' && (m.isPortal
    ? shape.hexes.some(h => hexKey(h) === hexKey(m.position))
    : shape.hexsons.some(h => hexKey(h) === hexKey(hexsonOf(m.position, s.hexsonCenters)))));
  return assigned ?? held?.position;
}
