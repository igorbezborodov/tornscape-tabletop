import { activationBudget, attackLaw, replyLaw } from './sequence';
import { combineDamage, forecast, miss } from './odds';
import { gainStatus } from '../lib/stateMarkers';
import { MAX_TURNS, canSeeInState, summonSlot, type GameState } from '../store/gameStore';
import { unitProperties } from '../lib/effects';
import { actionsFor, checkActionLegality } from '../lib/actions';
import { movementProfile, footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { attackDistance, reachableAnchors, unitFootprint, unitsAdjacent, footprintsOverlap, unitDistance } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { foodOptions } from '../lib/foodActions';
import type { ActionTile, Unit } from '../types/game';

const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem;

// Голод сохраняем ради достижимой атаки, пока лечение не стало срочным.
// Для союзника до активации проверяем стандартный запас времени.
export function preserveHunger(state: GameState, unit: Unit) {
  if (!unit.statuses.includes('hunger') || unit.statuses.includes('rampage')) return false;
  const active = state.activation?.unitId === unit.id ? state.activation : null;
  if ((!active && unit.activated) || (unit.hp <= 2 && unit.hp < unit.maxHp)) return false;
  const actor = active ? unit : { ...unit, timeMarkers: activationBudget(unit) };
  const usage = active?.usage ?? { actionIds: [], attackUsed: false, timeSpent: 0 };
  const tiles = actionsFor(actor, state.terrain.get(hexKey(actor.position)));
  const strikes = tiles.filter(t => t.kind === 'meleeAttack' && !t.reaction);
  const enemies = state.units.filter(e => live(e) && e.player !== actor.player);
  if (!strikes.length || !enemies.length) return false;
  // Сопоставляем ожидаемый урон и вероятность добивания с выигрышем
  // от лечения и защиты против двух ближайших ответных активаций.
  const fed = gainStatus(actor, 'rampage').unit;
  const retaliation = (victim: Unit) => {
    const laws = enemies.filter(e => !e.activated).map(e => replyLaw(state, e, victim))
      .sort((a,b) => forecast(b, victim.hp).dealt - forecast(a, victim.hp).dealt);
    return forecast(combineDamage(laws[0] ?? miss, laws[1] ?? miss), victim.hp);
  };
  const before = retaliation(actor), after = retaliation(fed);
  const rescue = Math.max(0, before.kill - after.kill);
  const defense = (fed.hp - actor.hp) * (actor.isLeader && before.dealt > 0 ? 0.4 : 0.25) +
    Math.max(0, before.dealt - after.dealt) * 0.3 +
    rescue * (actor.isLeader ? 9 : 5);
  const worth = (from: Unit, target: Unit, strike: ActionTile) => {
    const hit = forecast(attackLaw(state, from, target, strike), target.hp);
    return hit.dealt + hit.kill * (target.isLeader ? 6 : 3);
  };
  const step = actionsFor(fed, state.terrain.get(hexKey(actor.position))).find(t => t.kind === 'step');
  const ordinaryTargets = new Set<string>();
  const profitable = (from: Unit, attacks: ActionTile[], needsHunger: boolean) => attacks.some(t =>
    enemies.some(e => {
      if (attackDistance(from, e, state.hexsonCenters, 'melee') > t.range) return false;
      const hit = worth(from, e, t);
      if (!hit) return false;
      const key = t.id + ':' + e.id;
      if (!needsHunger) ordinaryTargets.add(key);
      const alternative = needsHunger && !ordinaryTargets.has(key) ? 0 : worth({ ...fed, position: from.position }, e, t);
      return hit - alternative > defense || (defense === 0 && hit >= alternative);
    }));
  const direct = strikes.filter(t => checkActionLegality(actor, t, usage).allowed);
  if (profitable(actor, direct, false)) return true;
  if (actor.canStep === false) return false;
  const path = movementProfile(state, actor);
  for (const move of tiles) {
    if ((move.kind !== 'step' && move.kind !== 'run') || !checkActionLegality(actor, move, usage).allowed) continue;
    const moved = { ...actor, timeMarkers: actor.timeMarkers - move.timeCost };
    const used = { ...usage, timeSpent: usage.timeSpent + move.timeCost, actionIds: [...usage.actionIds, move.id] };
    const attacks = strikes.filter(t => checkActionLegality(moved, t, used).allowed);
    if (!attacks.length) continue;
    const rotation = active?.usage.rotationCost ?? 0;
    const reach = (range: number) => reachableAnchors(actor.position, Math.max(0, range - rotation),
      path.step, path.isAnchor, path.canPass, path.canStop);
    const normal = new Set(step ? reach(step.range).map(hexKey) : []);
    const cells = reach(move.range);
    for (const extra of [false, true]) {
      if (cells.some(position => (move.kind === 'run' || !normal.has(hexKey(position))) === extra &&
        profitable({ ...moved, position }, attacks, extra))) return true;
    }
  }
  return false;
}

export const foodBenefit = (state: GameState, recipients: Unit[]) =>
  recipients.reduce((value, u) => {
    if (u.statuses.includes('rampage')) return value;
    const contact = state.units.some(t => live(t) && t.player !== u.player &&
      unitsAdjacent(u, t, state.hexsonCenters));
    if (preserveHunger(state, u)) return value - 2;
    const ready = state.activation?.unitId === u.id ? !state.activation.usage.attackUsed : !u.activated;
    const heal = Math.max(0, Math.min(2, u.maxHp - u.hp));
    // Не повторяем лечение при действующем Разгуле. После атаки
    // приоритет у раненых, которым пригодятся обе жизни.
    return value + (contact ? 3 : 0.6) + (u.hp <= 3 ? 1 : 0) +
      (ready && contact ? 1.5 : 0) + heal * 0.5;
  }, 0);

export const foodScore = (state: GameState, actor: Unit, tile: ActionTile) => {
  const best = Math.max(0, ...foodOptions(state, actor, tile).map(group => foodBenefit(state, group)));
  return best > 0 ? 1 + best - (tile.faithCost?.amount ?? 0) * 0.55 : -5;
};

export const summonScore = (state: GameState, actor: Unit, tile: ActionTile) => {
  const slot = summonSlot(state, actor, tile);
  if (!slot || !tile.summon) return -100;
  const enemies = state.units.filter(u => live(u) && u.player !== actor.player);
  // Шаблоны призыва — пехота. Дальность приказа Суккуба измеряется в Гексонах.
  const summoned = { ...actor, size: 'infantry' as const, position: slot };
  const nearest = Math.min(...enemies.map(u => unitDistance(summoned, u, state.hexsonCenters)));
  const ranged = tile.summon.kind === 'succubus';
  const upkeep = tile.summon.dependsOnSource === false ? 0 : tile.summon.upkeepAmount ?? 1;
  const fragile = actor.hp <= 2 && upkeep > 0;
  const shot = ranged && !enemies.some(u => unitsAdjacent(summoned, u, state.hexsonCenters)) &&
    enemies.some(u => !unitProperties(u).immunities.includes('mental') &&
      attackDistance(summoned, u, state.hexsonCenters, 'ranged') <= 3 && canSeeInState(state, summoned, u).visible);
  const pressure = ranged ? (shot ? 4 : 0) : nearest <= 1 ? 4 : nearest <= 3 ? 2 : 0;
  return 7 + pressure + Math.min(2, MAX_TURNS - state.turn) - (fragile ? 3 : 0) -
    (tile.faithCost?.amount ?? 0) * 0.45 - upkeep * 0.5;
};

// Сопоставляем лучшую точку приземления и достижимую обычным движением.
// Если цель уже в контакте, не тратим активацию на бесполезный прыжок.
export const leapScore = (state: GameState, actor: Unit, leap: ActionTile) => {
  const enemies = state.units.filter(u => live(u) && u.player !== actor.player);
  const usage = state.activation?.usage;
  if (!usage || !enemies.length) return -4;
  const gap = (moved: Unit) => Math.min(...enemies.map(u => unitDistance(moved, u, state.hexsonCenters)));
  const initial = gap(actor);
  const occupied = state.units.filter(u => u.id !== actor.id && live(u)).map(u => unitFootprint(u, state.hexsonCenters));
  const nearest = (tile: ActionTile) => {
    const path = movementProfile(state, actor, tile.kind === 'leap');
    const cells = reachableAnchors(actor.position, Math.max(0, tile.range - (usage.rotationCost ?? 0)),
      path.step, path.isAnchor, path.canPass, path.canStop);
    let best = Infinity;
    for (const position of cells) {
      const moved = { ...actor, position };
      const fp = unitFootprint(moved, state.hexsonCenters);
      if (occupied.some(other => footprintsOverlap(fp, other)) ||
          unitInWhirlwind(state, moved) || footprintHazardContacts(state, actor, position).length) continue;
      best = Math.min(best, gap(moved));
      if (best <= 1) break;
    }
    return best;
  };
  const landing = nearest(leap);
  if (!Number.isFinite(landing)) return -100;
  const alternatives = actionsFor(actor, state.terrain.get(hexKey(actor.position)))
    .filter(t => (t.kind === 'run' || t.kind === 'step') && t.timeCost <= leap.timeCost &&
      checkActionLegality(actor, t, usage).allowed);
  const normal = Math.min(initial, ...alternatives.map(nearest));
  if (initial <= 1) return actor.hp <= 2 ? 4 : 0;
  if (landing < initial && landing <= 1 && leap.timeCost === 1 && !usage.attackUsed &&
      actor.timeMarkers >= 2 && normal > 1) return 10;
  if (landing < normal) return 6 + Math.min(3, normal - landing);
  if (landing === normal && landing < initial && leap.timeCost === 1) return 4.5;
  return 1;
};
