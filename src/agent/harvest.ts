import { attackLaw } from './sequence';
import { forecast } from './odds';
import { availableAttacks } from './tactics';
import { hasAbility } from '../lib/abilities';
import { hexDistance } from '../lib/hex';
import { unitFootprint, unitsAdjacent } from '../lib/footprint';
import { isAttackableMarker, prisonerGuards, type GameState } from '../store/gameStore';
import type { ActionTile, Unit } from '../types/game';
import { pool } from './odds';

type Marker = GameState['scenarioMarkers'][number];

export function harvestTargets(s: GameState, actor: Unit, tile: ActionTile) {
  if (s.scenario !== 'otraaksHarvest' || tile.push || tile.reaction ||
      (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack')) return [];
  if (tile.kind === 'rangedAttack' && !hasAbility(actor, 'ВЫСОКИЙ') &&
      s.units.some(u => u.player !== actor.player && u.deployed && !u.reserve && !u.dead &&
        u.hp > 0 && !u.underground && unitsAdjacent(actor, u, s.hexsonCenters))) return [];
  return s.scenarioMarkers.filter(m => m.kind === 'bound' && isAttackableMarker(m, actor, tile, s));
}

// У связанного маркера отдельный бросок без перебросов Ловкости.
// За потерю пленника соперник теряет очко, мы получаем два и бонус за перевес.
export function harvestScore(s: GameState, actor: Unit, tile: ActionTile, m: Marker) {
  const owner = m.homeOwner;
  if (!owner || owner === actor.player || !m.hp || !tile.damage) return 0;
  let kill = 0, dealt = 0;
  for (const a of pool('attack', (tile.pool?.attack ?? 1) + Number(actor.concentration > 0)))
    for (const b of pool('mastery', tile.pool?.mastery ?? 0))
      for (const d of pool('defense', m.defense ?? 1)) {
        const damage = Math.max(0, a.normal + a.critical + b.normal + b.critical - d.normal - d.critical) * tile.damage;
        const p = a.p * b.p * d.p;
        if (damage >= m.hp) kill += p;
        dealt += Math.min(m.hp, damage) * p;
      }
  const diff = s.stats[owner].prisonersLost - s.stats[actor.player].prisonersLost;
  const swing = diff === -1 || diff === 0 ? 5 : 3;
  const guarded = prisonerGuards(s, m).length > 0;
  return dealt * 2 + kill * swing * (guarded ? 1 : 5) + (guarded ? 0 : 3);
}

export function harvestMove(s: GameState, actor: Unit, moved: Unit) {
  if (s.scenario !== 'otraaksHarvest' || actor.isItem) return 0;
  const range = Math.max(0, ...actor.attackTiles.filter(t => t.damage && !t.reaction && !t.push &&
    (t.kind === 'meleeAttack' || t.kind === 'rangedAttack')).map(t => t.range));
  let best = 0, guard = 0;
  for (const m of s.scenarioMarkers) {
    if (m.kind !== 'bound' || !m.hp || !m.homeOwner) continue;
    const distance = (u: Unit) => Math.min(...unitFootprint(u, s.hexsonCenters).hexes.map(h => hexDistance(h, m.position)));
    const from = distance(actor), to = distance(moved);
    if (m.homeOwner === actor.player) {
      if (!actor.isLeader && s.prisonerGuardPolicy[actor.player] !== 'decline' &&
          !prisonerGuards(s, m).some(u => u.id !== actor.id) &&
          s.units.some(u => u.player !== actor.player && u.deployed && !u.dead && !u.activated && distance(u) <= 4))
        guard += 5 * (Number(to === 1) - Number(from === 1));
    } else if (range && from > range && to < from) {
      best = Math.max(best, Math.min(4, from - to) + (to <= range ? 5 : 0));
    }
  }
  return guard + best * (actor.isLeader ? 0.4 : 1);
}

// Ценность снятия последнего охранника зависит от следующей атаки
// другого бойца. Одна миниатюра не тратит одну атаку дважды.
export function guardOpening(s: GameState, actor: Unit, target: Unit, kill: number) {
  if (s.scenario !== 'otraaksHarvest' || !kill || actor.player === target.player) return 0;
  let best = 0;
  for (const marker of s.scenarioMarkers) {
    if (marker.kind !== 'bound' || !marker.hp || marker.homeOwner !== target.player) continue;
    const guards = prisonerGuards(s, marker);
    if (!guards.some(u => u.id === target.id)) continue;
    const board = { ...s, units: s.units.filter(u => u.id !== target.id) };
    for (const ally of board.units) {
      if (ally.id === actor.id || ally.player !== actor.player || ally.activated || !ally.deployed ||
          ally.dead || ally.hp <= 0 || ally.reserve || ally.isItem || ally.underground) continue;
      const ready = availableAttacks(board, ally);
      for (const tile of ready.tiles) {
        if (!harvestTargets(board, ready.actor, tile).includes(marker)) continue;
        const value = harvestScore(board, ready.actor, tile, marker);
        const replacement = board.units.some(u => u.player === target.player && !u.activated &&
          !u.dead && u.deployed && !u.isItem && !u.reserve && hexDistance(u.position, marker.position) <= u.movement + 1);
        best = Math.max(best, kill * Math.min(12, value) *
          (guards.length > 1 ? 0.15 : replacement ? 0.55 : 1));
      }
    }
  }
  return best;
}

// Сначала активируем бойца, способного открыть путь к пленнику.
// У второго участника связки должна остаться собственная атака.
export function guardPriority(s: GameState, actor: Unit) {
  if (s.scenario !== 'otraaksHarvest' || actor.activated) return 0;
  const ready = availableAttacks(s, actor);
  let best = 0;
  for (const m of s.scenarioMarkers) {
    if (m.kind !== 'bound' || !m.hp || m.homeOwner === actor.player) continue;
    const guards = prisonerGuards(s, m);
    if (guards.length !== 1) continue;
    const guard = guards[0]!;
    for (const tile of ready.tiles) {
      if (tile.reaction) continue;
      const hit = forecast(attackLaw(s, ready.actor, guard, tile), guard.hp);
      if (hit.kill > 0) best = Math.max(best, guardOpening(s, actor, guard, hit.kill));
    }
  }
  return best;
}
