import type { GameState } from '../store/gameStore';
import type { Unit, HexCoord, ActionTile } from '../types/game';
import { hexDistance, hexKey, hexsonOf, hexsonStepDistance } from '../lib/hex';
import { unitDistance, unitFootprint, unitsAdjacent } from '../lib/footprint';
import { hasAbility } from '../lib/abilities';
import { footprintHazardContacts } from '../lib/movementRules';
import { combineDamage, forecast, type DamageLaw } from './odds';
import { activationOptions, freeAttackRisk } from './tactics';
import { replyLaw } from './sequence';

export const isAent = (u: Unit) => /Великий\s+(Аэнт|Энт)/i.test(u.name);
export const forestFighter = (u: Unit) => isAent(u) || hasAbility(u, 'ЛЕСНАЯ ЗАСАДА');
const alive = (u: Unit) => u.deployed && !u.reserve && !u.dead && !u.isItem && u.hp > 0;
const capture = new Set(['lostRelic','rescue','exodus','ancientStones','cursedArtifact',
  'domination','source','sabotage','portals','etherWells','otraaksHarvest']);

export function forestObjective(state: GameState, actor: Unit) {
  if (!forestFighter(actor) && !hasAbility(actor, 'ЗАСАДА')) return 0;
  const cells = unitFootprint(actor, state.hexsonCenters);
  const carried = state.scenarioMarkers.filter(m => m.carrierUnitId === actor.id);
  const carrying = carried.length > 0;
  const advance = state.scenario === 'breakthrough' && state.turn <= 4;
  const deliver = carrying && ['rescue','exodus','cursedArtifact'].includes(state.scenario);
  if (advance || deliver) {
    const home = deliver && state.scenario !== 'cursedArtifact';
    const zone = state.deploymentZones.find(z => z.player && (z.player === actor.player) === home);
    if (!zone) return 0;
    const steps = Math.min(...cells.hexsons.flatMap(h => zone.hexsons.map(c => hexsonStepDistance(h,c))));
    return Math.max(0, 5 - steps) * (deliver || state.turn >= 3 ? 2 : 1.2);
  }
  if (!capture.has(state.scenario)) return 0;
  let best = 0;
  for (const m of state.scenarioMarkers) {
    if (m.carrierUnitId || (state.scenario === 'sabotage' && m.homeOwner === actor.player)) continue;
    const gap = Math.min(...cells.hexes.map(h => hexDistance(h, m.position)));
    const center = hexKey(hexsonOf(m.position, state.hexsonCenters));
    const occupies = cells.hexsons.some(h => hexKey(h) === center);
    if (state.scenario === 'sabotage') {
      if (m.kind !== 'common' || !m.homeOwner) continue;
      const charge = carried.some(item => item.isCharge);
      // За уничтоженный вражеский маркер дают 3 ПО. Без заряда
      // освобождаем место носителю и не занимаем цель всей группой.
      best = Math.max(best, charge ? (occupies ? 12 : Math.max(0, 7 - gap)) : Math.max(0, 3 - gap) * 0.4);
      continue;
    }
    if (state.scenario === 'domination' && occupies) {
      const contested = state.units.some(u => alive(u) && u.player !== actor.player &&
        unitFootprint(u, state.hexsonCenters).hexsons.some(h => hexKey(h) === center));
      const gain = contested ? 0 : m.owner === actor.player ? 0.5 : m.owner ? 2 : 1;
      best = Math.max(best, gain * (state.turn % 2 === 0 ? 6 : 3));
      continue;
    }
    const urgent = state.scenario === 'domination' && state.turn % 2 === 0;
    const value = m.owner === actor.player ? 0.6 : urgent ? 1.6 : 1.25;
    best = Math.max(best, Math.max(0, 4 - gap) * value);
  }
  return best;
}

export function forestTarget(state: GameState, target: Unit) {
  if (state.scenario === 'wildHunt' && target.scenarioRole === 'huntTarget') return 7;
  if (target.isLeader && ['bloodAndFlame','embraceOfDeath','etherealMaelstrom'].includes(state.scenario)) return 4;
  if (state.scenarioMarkers.some(m => m.carrierUnitId === target.id)) return 5;
  return 0;
}

// Учитываем только одну реально доступную атаку каждого ещё не ходившего союзника.
type Hit = ReturnType<typeof activationOptions>[number];
const attacks = new WeakMap<GameState, Map<string, Hit[]>>();
export function forestStrikes(state: GameState, actor: Unit) {
  let cache = attacks.get(state);
  if (!cache) attacks.set(state, cache = new Map());
  let hits = cache.get(actor.id);
  if (!hits) {
    hits = activationOptions(state, actor, state.units.filter(u => alive(u) && u.player !== actor.player), false);
    cache.set(actor.id, hits);
  }
  return hits;
}

export function forestAssist(state: GameState, actor: Unit, hit: Hit, law: DamageLaw) {
  const hp = hit.target.hp;
  const solo = forecast(law, hp).kill;
  let best = 0;
  for (const ally of state.units) {
    if (ally.player !== actor.player || ally.id === actor.id || !alive(ally) || ally.activated) continue;
    const follow = forestStrikes(state, ally).find(h => h.target.id === hit.target.id);
    if (!follow?.law || (follow.move && hit.move && hexDistance(follow.move.to,hit.move.to) === 0)) continue;
    const finish = forecast(combineDamage(law, follow.law), hp).kill;
    const gain = finish - Math.max(solo, forecast(follow.law, hp).kill);
    const safe = Math.max(0, 1 - (follow.risk ?? 0) / ally.hp);
    best = Math.max(best, safe * (6 * gain + (1 - solo) * (isAent(ally) ? 1.5 : 0.8)));
  }
  return best;
}

// После удара сравниваем отход с удержанием позиции под прикрытием Исполина.
export function forestCover(state: GameState, moved: Unit) {
  if (!forestFighter(moved)) return 0;
  const tree = isAent(moved);
  let score = 0;
  for (const u of state.units) {
    if (u.id === moved.id || u.player !== moved.player || !alive(u)) continue;
    if (tree ? !hasAbility(u,'ЛЕСНАЯ ЗАСАДА') : !isAent(u)) continue;
    if (unitsAdjacent(moved,u,state.hexsonCenters)) {
      score += (tree ? u : moved).hp <= 2 ? 3 : 1.8;
    } else if (unitDistance(moved,u,state.hexsonCenters) <= 2) score += 0.45;
  }
  if (tree && footprintHazardContacts(state,moved,moved.position).some(c => c.terrain.type === 'flame')) score -= 15;
  return score;
}

export function regroup(state: GameState, actor: Unit, moved: Unit, path: HexCoord[], kind: ActionTile['kind']) {
  if (state.activation?.unitId !== actor.id || !state.activation.usage.attackUsed || !forestFighter(actor)) return 0;
  const board = {...state, units: state.units.map(u => u.id === actor.id ? moved : u)};
  let danger = freeAttackRisk(state, actor, path, kind) * 2;
  for (const foe of state.units) {
    if (foe.player === actor.player || !alive(foe) || foe.activated) continue;
    const incoming = forecast(replyLaw(board, foe, moved), actor.hp);
    danger += incoming.dealt + 6 * incoming.kill;
  }
  return -danger + forestCover(board, moved);
}
