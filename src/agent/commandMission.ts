import { hasAbility } from '../lib/abilities';
import { hexDistance } from '../lib/hex';
import { unitDistance } from '../lib/footprint';
import { MAX_TURNS, type GameState } from '../store/gameStore';
import type { Unit } from '../types/game';
import { finalMargin } from './scoreForecast';
import { availableAttacks, positionRisk } from './tactics';
import { forecast } from './odds';
import { attackLaw } from './sequence';

export function commandMission(s: GameState, actor: Unit, moved: Unit, leader: Unit) {
  const commander = /Торрес|Абгорр/i.test(leader.name);
  if (!leader.isLeader || !(commander || (s.turn >= MAX_TURNS - 2 && hasAbility(leader, 'БОЕВОЙ ВОЖАК')))) return 0;
  const carrier = s.scenarioMarkers.find(m => m.carrierUnitId &&
    (m.kind === 'prisoner' || m.kind === 'portable') &&
    s.units.some(u => u.id === m.carrierUnitId && u.player === actor.player));
  if (actor !== leader && !carrier) return 0;
  const goal = carrier && s.units.find(u => u.id === carrier.carrierUnitId);
  const board = { ...s, units: s.units.map(u => u.id === actor.id ? moved : u) };
  const foes = s.units.filter(u => u.player !== actor.player && u.deployed && !u.dead && !u.isItem &&
    !u.reserve && !u.underground && u.hp > 0);
  const gap = (a: Unit, b: Unit) => unitDistance(a, b, s.hexsonCenters);
  const risk = positionRisk(board, actor.player, moved, moved.position);
  if (goal && goal !== actor && gap(moved, goal) <= 2 && foes.some(e =>
      !e.activated && gap(moved, e) === 1 && gap(e, goal) > 1 && gap(e, goal) <= e.movement + 1)) {
    return 4 * (1 - risk.lethal);
  }
  if (actor !== leader) return 0;
  if (commander && foes.some(e => !e.activated && gap(moved, e) <= e.movement + 2)) {
    const guard = board.units.some(u => u.id !== actor.id && u.player === actor.player && u.deployed &&
      !u.dead && !u.reserve && !u.underground && !u.isItem && u.hp > 0 && gap(moved, u) <= 2);
    if (!guard && risk.lethal > 0.15 && finalMargin(board, actor.player) <= finalMargin(s, actor.player))
      return -Math.min(9, risk.lethal * 10);
  }
  if (s.turn < MAX_TURNS - 2) return 0;
  const before = finalMargin(s, actor.player);
  const after = finalMargin(board, actor.player);
  const swing = after - before;
  if (swing < 0) return Math.max(-8, swing * 2);
  if (swing > 0) return Math.min(9, swing * 2 + (before <= 0 && after > 0 ? 4 : 0)) * (1 - risk.lethal);
  if (before > 0) return -risk.lethal * 6;
  // Если отступление не спасает партию, ищем удар по носителю
  // или бойцу, который удерживает маркер.
  const targets = foes.filter(e => s.scenarioMarkers.some(m => m.carrierUnitId === e.id ||
    (m.kind === 'common' && hexDistance(e.position, m.position) <= 1)));
  const ready = availableAttacks(board, moved);
  const hit = Math.max(0, ...targets.flatMap(e => ready.tiles.filter(t => !t.reaction)
    .map(t => forecast(attackLaw(board, moved, e, t), e.hp).kill)));
  return hit * (s.turn === MAX_TURNS ? 9 : 5) * (1 - risk.lethal);
}
