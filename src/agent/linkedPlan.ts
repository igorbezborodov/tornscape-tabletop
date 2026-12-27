import { hasAbility, hasKeyword } from '../lib/abilities';
import { reachableAnchors, unitDistance, unitsAdjacent } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { movementProfile, footprintHazardContacts } from '../lib/movementRules';
import { effectiveMovement } from '../lib/stateMarkers';
import { specialActionRange, specialActionTargets } from '../lib/specialActions';
import { deployedUnits } from '../lib/unitFactory';
import type { GameState } from '../store/gameStore';
import type { Unit } from '../types/game';
import { rearSupport, supportFogRisk } from './support';
import { threatAt } from './tactics';

type Order = { order: string[]; stations: Map<string, string>; target?: Unit };
const plans = new WeakMap<GameState, Map<string, Order>>();
const commands = (u: Unit) => hasAbility(u, 'КОМАНДА: ВЗЯТЬ!') || hasAbility(u, 'КОМАНДА: УНИЧТОЖИТЬ!');
const steel = (u: Unit) => hasAbility(u, 'МЕРТВАЯ ХВАТКА') || hasKeyword(u, 'ШТАЛЬХУНД');

// Назначаем разные позиции и пациентов. После каждого решения новый снимок
// пересчитывает оставшуюся очередь с учётом уже занятой клетки и понесённых потерь.
function plan(state: GameState, actor: Unit): Order {
  const members = deployedUnits(state.units).filter(u => u.player === actor.player && !u.reserve &&
    u.linkGroupId === actor.linkGroupId && (!u.activated || u.id === state.activation?.unitId));
  const result: Order = { order: [], stations: new Map() };
  const distance = (a: Unit, b: Unit) => unitDistance(a, b, state.hexsonCenters);
  const owner = members.find(u => hasAbility(u, 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ'));
  const heal = owner?.attackTiles.find(t => /ЛЕЧЕНИЕ НЕ-ЖИЗНИ/i.test(t.name));
  if (owner && heal) {
    const ready = specialActionTargets(state, owner, heal).filter(u => u.hp < u.maxHp);
    const patients = deployedUnits(state.units).filter(u => u.player === actor.player &&
      !u.reserve && !u.isItem && hasKeyword(u, 'ЗОМБИ') && !ready.includes(u));
    const choices = [];
    for (const helper of members.filter(u => hasAbility(u, 'ПОМОЩНИК'))) {
      if (!patients.length || helper.canStep === false || helper.noStepRunUntilActivation) continue;
      const path = movementProfile(state, helper);
      const range = effectiveMovement(helper, state.terrain.get(hexKey(helper.position)));
      const cells = reachableAnchors(helper.position, range, path.step, path.isAnchor, path.canPass, path.canStop);
      for (const cell of cells) {
        const moved = { ...helper, position: cell };
        const nearby = patients.filter(u => distance(moved, u) <= specialActionRange(heal));
        if (!nearby.length || footprintHazardContacts(state, helper, cell).length) continue;
        const risk = supportFogRisk(state, moved) + 2 * threatAt(state, helper.player, helper, cell);
        for (const patient of nearby) {
          const injury = 1 - patient.hp / patient.maxHp;
          const value = (injury ? 7 + injury * 5 : 2) + Math.min(2, nearby.length - 1) - risk;
          if (value > 0) choices.push({ helper, patient, key: hexKey(cell), value, injury });
        }
      }
    }
    const covered = new Set<string>();
    for (const c of choices.sort((a, b) => b.value - a.value)) {
      if (covered.has(c.patient.id) || result.stations.has(c.helper.id) ||
          [...result.stations.values()].includes(c.key)) continue;
      covered.add(c.patient.id);
      result.stations.set(c.helper.id, c.key);
      if (c.injury) result.order.push(c.helper.id);
    }
    // Одну плитку нельзя использовать дважды за Активацию.
    if (ready.length) result.order.unshift(owner.id);
    else if (result.order.length) result.order.splice(1, 0, owner.id);
    result.order.push(...members.filter(u => !result.order.includes(u.id) && u !== owner).map(u => u.id));
    if (!result.order.includes(owner.id)) result.order.push(owner.id);
    return result;
  }

  const fighters = members.filter(u => !rearSupport(u));
  const foes = deployedUnits(state.units).filter(u => u.player !== actor.player && !u.reserve && !u.isItem);
  let best = 0;
  for (const foe of foes) {
    const reach = fighters.filter(u => u.attackTiles.some(t => t.kind === 'meleeAttack' &&
      distance(u, foe) <= u.movement + t.range + (steel(u) && members.some(commands) ? 2 : 0)));
    if (reach.length < 2) continue;
    const value = reach.length * 2 + Number(foe.isLeader) + Math.min(2, 4 / Math.max(1, foe.hp))
      - Math.min(...reach.map(u => distance(u, foe))) * 0.3;
    if (value > best) { best = value; result.target = foe; }
  }
  const priority = (u: Unit) => {
    if (commands(u) && members.some(steel)) return 12;
    const repair = u.attackTiles.find(t => /РЕМОНТ МАШИН/i.test(t.name));
    if (repair && specialActionTargets(state, u, repair).some(v => v.hp < v.maxHp)) return 8;
    if (!result.target) return 0;
    return (unitsAdjacent(u, result.target, state.hexsonCenters) ? 5 : 0) -
      distance(u, result.target) / Math.max(1, u.movement);
  };
  result.order = members.sort((a, b) => priority(b) - priority(a)).map(u => u.id);
  return result;
}

export function linkedPlan(state: GameState, unit: Unit): Order | undefined {
  if (!unit.linkGroupId) return;
  const key = unit.player + '/' + unit.linkGroupId;
  let cache = plans.get(state);
  if (!cache) { cache = new Map(); plans.set(state, cache); }
  if (!cache.has(key)) cache.set(key, plan(state, unit));
  return cache.get(key);
}

export const linkedPriority = (state: GameState, actor: Unit) => {
  const group = linkedPlan(state, actor);
  if (!group || group.order.length < 2 || group.order[0] !== actor.id) return 0;
  if (commands(actor)) return 12;
  if (group.stations.has(actor.id)) return 5;
  if (actor.attackTiles.some(t => /РЕМОНТ МАШИН/i.test(t.name) &&
      specialActionTargets(state, actor, t).some(v => v.hp < v.maxHp))) return 5;
  return group.target || rearSupport(actor) ? 2 : 0;
};

export const linkedPosition = (state: GameState, moved: Unit) => {
  const group = linkedPlan(state, moved);
  if (!group) return 0;
  if (group.stations.get(moved.id) === hexKey(moved.position)) return 6;
  if (!group.target || !unitsAdjacent(moved, group.target, state.hexsonCenters)) return 0;
  const pinned = steel(moved) && state.units.some(u => u.id !== moved.id && u.player === moved.player &&
    u.deployed && !u.dead && u.hp > 0 && !u.reserve && steel(u) &&
    unitsAdjacent(u, group.target!, state.hexsonCenters));
  return pinned ? 5 : 2;
};
