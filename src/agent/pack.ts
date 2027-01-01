import { hexDistance, hexsonOf, hexKey } from '../lib/hex';
import { MAX_TURNS, autoActivationCompanionsFor, type GameState } from '../store/gameStore';
import { hasAbility, hasKeyword } from '../lib/abilities';
import { unitDistance } from '../lib/footprint';
import type { Unit } from '../types/game';
import { availableAttacks, positionRisk } from './tactics';
import { attackLaw } from './sequence';
import { combineDamage, forecast, miss } from './odds';

const chief = (u: Unit) => u.isLeader && hasAbility(u, 'БОЕВОЙ ВОЖАК');
const live = (u: Unit) => u.deployed && !u.isItem && !u.dead && u.hp > 0 && !u.reserve && !u.underground;

// Приоритет одной общей цели, пока она ещё способна ответить.
export function packPriority(s: GameState, actor: Unit) {
  if (!chief(actor) || actor.activated || s.pendingActivationGroupId) return 0;
  const companions = autoActivationCompanionsFor(s, actor);
  if (!companions.length) return 0;
  const group = [actor, ...companions].map(u => availableAttacks(s, u));
  let priority = 0;
  for (const foe of s.units) {
    if (foe.player === actor.player || !live(foe)) continue;
    let combined = miss, solo = 0, count = 0;
    for (const ready of group) {
      const best = ready.tiles.filter(t => !t.reaction).map(t => {
        const law = attackLaw(s, ready.actor, foe, t);
        return { law, ...forecast(law, foe.hp) };
      }).sort((a,b) => b.kill - a.kill || b.dealt - a.dealt)[0];
      if (!best?.dealt) continue;
      count++;
      combined = combineDamage(combined, best.law);
      solo = Math.max(solo, best.kill);
    }
    const gain = Math.max(0, forecast(combined, foe.hp).kill - solo);
    if (count > 1) priority = Math.max(priority, gain * (foe.isLeader ? 10 : 7) * (foe.activated ? 0.5 : 1));
  }
  return priority;
}

// Вожак прикрывает отход носителя, не занимая проход за него.
function escortReturn(s: GameState, actor: Unit, moved: Unit, leader: Unit) {
  if (s.scenario !== 'exodus') return 0;
  const zone = s.deploymentZones.find(z => z.player === actor.player);
  if (!zone?.hexsons.length) return 0;
  const home = (u: Unit) => Math.min(...zone.hexsons.map(h => hexDistance(h, u.position)));
  const holds = (u: Unit) => s.scenarioMarkers.some(m => m.kind === 'prisoner' && m.carrierUnitId === u.id);
  if (holds(actor)) return Math.max(-6, Math.min(6, (home(actor) - home(moved)) * 2));
  for (const ally of s.units) {
    if (!live(ally) || ally.player !== actor.player || !holds(ally)) continue;
    if (zone.hexsons.some(h => hexKey(h) === hexKey(hexsonOf(ally.position, s.hexsonCenters)))) continue;
    const dist = (u: Unit) => unitDistance(u, ally, s.hexsonCenters);
    const threat = s.units.some(e => live(e) && e.player !== actor.player && !e.activated &&
      dist(e) <= e.movement + 2 && unitDistance(moved, e, s.hexsonCenters) < dist(e));
    if (threat && dist(moved) <= 2 && home(moved) >= home(ally)) return actor === leader ? 4 : 6;
  }
  return 0;
}

export function packMove(s: GameState, actor: Unit, moved: Unit, leader: Unit) {
  if (!chief(leader) || (actor !== leader && !hasKeyword(actor, 'ЗУРБАГ'))) return 0;
  const distance = (a: Unit, b: Unit) => unitDistance(a, b, s.hexsonCenters);
  const escort = escortReturn(s, actor, moved, leader);
  if (escort) return escort * (escort < 0 ? 1 : 1 - positionRisk(s, actor.player, actor, moved.position).lethal);
  if (actor !== leader) {
    if (leader.activated || s.pendingActivationGroupId || !live(leader)) return 0;
    if (distance(moved, leader) > 1 || distance(actor, leader) <= 1) return 0;
    return autoActivationCompanionsFor(s, leader).length < 3 ? 1.5 : 0;
  }
  const foes = s.units.filter(e => live(e) && e.player !== actor.player);
  const escorts = s.units.filter(a => live(a) && a.player === actor.player && a.id !== actor.id &&
    hasKeyword(a, 'ЗУРБАГ') && distance(a, moved) <= 1);
  const risk = positionRisk(s, actor.player, actor, moved.position);
  const ready = availableAttacks(s, moved);
  const hammer = ready.tiles.find(t => t.kind === 'rangedAttack' && !t.reaction && t.effectOnCritical === 'stunned');
  const contact = foes.some(e => distance(moved, e) <= 1);
  const canThrow = !contact && hammer && foes.some(e => !e.activated &&
    forecast(attackLaw(s, moved, e, hammer), e.hp).dealt > 0);
  const support = Math.min(3, escorts.length);
  // К концу партии не удерживаем свиту ценой ухода с цели.
  if (s.turn >= MAX_TURNS - 1 && (s.scenario === 'source' || s.scenario === 'whirlwindHunter' ||
      s.scenario === 'sabotage' || s.scenario === 'exodus')) {
    return (canThrow ? 2 : 0) - 8 * risk.lethal;
  }
  return (support + (canThrow ? 3 : 0)) * (1 - risk.lethal) -
    (support ? 3 : 8) * risk.lethal - (!support && contact ? 3 : 0);
}
