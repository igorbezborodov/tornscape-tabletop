import { MAX_TURNS, updateDominationMarkers, type GameState } from '../store/gameStore';
import { hexDistance, hexKey, hexsonOf } from '../lib/hex';
import { anchorPathBetween, reachableAnchors, unitFootprint } from '../lib/footprint';
import { effectiveMovement } from '../lib/stateMarkers';
import { movementProfile, footprintHazardContacts } from '../lib/movementRules';
import type { HexCoord, Unit } from '../types/game';
import { replyLaw } from './sequence';
import { freeAttackRisk } from './tactics';
import { combineDamage, forecast } from './odds';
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
  // Урон от двух разных противников может оказаться смертельным даже тогда,
  // когда ни один из них не способен добить миниатюру самостоятельно.
  const threats = board.units.filter(u => u.player !== actor.player && u.deployed && !u.activated &&
    !u.dead && u.hp > 0 && !u.isItem && !u.reserve && !u.underground);
  const carrying = s.scenarioMarkers.some(m => m.carrierUnitId === actor.id);
  const severity = actor.isLeader ? 4 : 2;
  const danger = (field: GameState, target: Unit) => {
    const replies = threats.map(u => {
      const law = replyLaw(field, u, target);
      const hit = forecast(law, target.hp);
      return { law, hit, priority: hit.kill * severity + hit.dealt / target.hp };
    }).filter(r => r.priority > 0).sort((a,b) => b.priority - a.priority);
    const [first, second] = replies;
    if (!first) return 0;
    const both = second ? forecast(combineDamage(first.law, second.law), target.hp) : first.hit;
    // Союзник может вмешаться между ответами.
    const weight = field.units.some(u => u.player === actor.player && u.id !== actor.id &&
      !u.activated && u.deployed && !u.dead && u.hp > 0 && !u.reserve && !u.isItem && !u.underground) ? 0.35 : 0.8;
    const extra = Math.max(0, both.kill - first.hit.kill);
    return first.priority + weight * extra * severity;
  };
  const risk = danger(board, moved);
  let trapped = false;
  if (risk > 0 && s.turn < MAX_TURNS) {
    const profile = movementProfile(board, moved);
    const reach = effectiveMovement(moved, board.terrain.get(hexKey(to)));
    const hazard = (h: HexCoord) => footprintHazardContacts(board, moved, h).length > 0;
    // Достаточно проверить несколько доступных направлений. Уход в сторону
    // тоже подходит, если он уменьшает угрозу и не провоцирует свободную атаку.
    trapped = moved.canStep === false || moved.stateMarkers.includes('stunned') ||
      !reachableAnchors(to, reach, profile.step, profile.isAnchor, profile.canPass, profile.canStop)
        .filter(h => hexKey(h) !== hexKey(to) && !hazard(h))
        .sort((a,b) => hexDistance(b, to) - hexDistance(a, to)).slice(0, 5)
        .some(h => {
          const path = anchorPathBetween(to, h, profile.step, profile.isAnchor, profile.canPass, hazard);
          if (!path || path.length - 1 > reach || path.slice(1).some(hazard) ||
              freeAttackRisk(board, moved, path, 'step') > 0) return false;
          if (risk < 0.35) return true;
          const exit = move(board, moved, h);
          return danger(exit, exit.units.find(u => u.id === moved.id)!) < risk * 0.75;
        });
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
  const before = finalMargin(s, actor.player);
  // На пути домой носителю важнее сократить остаток пути, чем
  // сохранить возможность отойти от зоны доставки в обратную сторону.
  const delivering = carrying && s.scenario === 'exodus' &&
    hexDistance(to, goal) < hexDistance(actor.position, goal);
  const exposure = risk * (trapped && !delivering ? 1.4 : 1);
  return finalMargin(board, actor.player) - exposure + Math.min(0, immediate - before);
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
