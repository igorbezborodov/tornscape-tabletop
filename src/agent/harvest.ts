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
