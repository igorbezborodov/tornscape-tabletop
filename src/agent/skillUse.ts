import { harvestScore, harvestTargets } from './harvest';
import { activationBudget, attackLaw, replyLaw } from './sequence';
import { combineDamage, forecast, miss } from './odds';
import { gainStatus } from '../lib/stateMarkers';
import { MAX_TURNS, takeItemCandidates, canSeeInState, summonSlot, type GameState } from '../store/gameStore';
import { unitProperties } from '../lib/effects';
import { actionsFor, checkActionLegality } from '../lib/actions';
import { movementProfile, footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { attackDistance, reachableAnchors, unitFootprint, unitsAdjacent, footprintsOverlap, unitDistance } from '../lib/footprint';
import { hexKey, hexsonOf, hexDistance } from '../lib/hex';
import { foodOptions } from '../lib/foodActions';
import type { ActionTile, Unit } from '../types/game';

const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem;

// Проверяем потерю контроля именно при выбытии этого бойца.
export function holdValue(state: GameState, unit: Unit) {
  if (state.scenarioMarkers.some(m => m.carrierUnitId === unit.id)) return 1;
  if (state.scenario !== 'source' && state.scenario !== 'domination') return 0;
  for (const m of state.scenarioMarkers) {
    if (m.kind !== 'common') continue;
    const center = hexKey(hexsonOf(m.position, state.hexsonCenters));
    const present = (u: Unit) => unitFootprint(u, state.hexsonCenters).hexsons.some(h => hexKey(h) === center);
    if (!present(unit)) continue;
    const others = state.units.filter(u => u.id !== unit.id && live(u) && !u.underground && present(u));
    const allies = others.filter(u => u.player === unit.player);
    const foes = others.filter(u => u.player !== unit.player);
    if (state.scenario === 'domination') {
      if (!allies.length && (foes.length ? m.owner !== foes[0]!.player : m.owner !== unit.player))
        return state.turn % 2 === 0 ? 1 : 0.5;
    } else {
      const points = (units: Unit[]) => units.reduce((v, u) => v + u.points, 0);
      const lead = points(allies) - points(foes);
      if (lead <= 0 && lead + unit.points >= 0) return state.turn >= MAX_TURNS - 1 ? 1 : 0.6;
    }
  }
  return 0;
}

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
    rescue * (actor.isLeader ? 9 : 5) +
    holdValue(state, actor) * (rescue * 6 + Math.max(0, before.dealt - after.dealt));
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

function ration(state: GameState, u: Unit) {
  if (u.statuses.includes('rampage')) return 0;
  if (preserveHunger(state, u)) return -2;
  const enemies = state.units.filter(e => live(e) && !e.underground && e.player !== u.player);
  const contact = enemies.some(e => unitsAdjacent(u, e, state.hexsonCenters));
  const ready = state.activation?.unitId === u.id ? !state.activation.usage.attackUsed : !u.activated;
  const heal = Math.max(0, Math.min(2, u.maxHp - u.hp));
  const pressure = Math.min(1, enemies.filter(e => !e.activated).reduce((sum, e) => {
    const h = forecast(replyLaw(state, e, u), u.hp);
    return sum + h.dealt / u.hp + h.kill;
  }, 0));
  const hold = holdValue(state, u);
  // Разгул запрещает бег. Не замедляем свежего бойца без причины.
  if (ready && !contact && !heal && !hold && pressure < 0.5) return 0;
  const urgency = hold * (pressure ? 1 + 2 * pressure : 0) + pressure * (u.isLeader ? 1 : 0.5);
  return (contact ? 3 : 0.6) + (u.hp <= 3 ? 1 : 0) + urgency +
    (ready && contact ? 1.5 : 0) + heal * 0.5;
}

function groupValue(values: number[]) {
  const pair = values.filter(v => v >= 1.5).length >= 2;
  return values.reduce((sum, v) => sum + v, 0) + (pair ? 0.5 : 0);
}

export const foodBenefit = (state: GameState, recipients: Unit[]) =>
  groupValue(recipients.map(u => ration(state, u)));

// Сравниваем только действия, которые перестанут помещаться в активацию.
export function mealCost(state: GameState, actor: Unit, tile: ActionTile) {
  const turn = state.activation;
  if (!turn || turn.unitId !== actor.id || !actor.isLeader || !/^Курош(?: |$)/i.test(actor.name)) return 0;
  const budget = actor.timeMarkers - tile.timeCost;
  const after = { ...actor, timeMarkers: budget };
  const usage = { ...turn.usage, timeSpent: turn.usage.timeSpent + tile.timeCost,
    actionIds: [...turn.usage.actionIds, tile.id] };
  let cost = 0;
  const actions = actionsFor(actor, state.terrain.get(hexKey(actor.position)));
  const remainingRange = Math.max(0, ...actions.filter(a => a.kind === 'step' &&
    checkActionLegality(after, a, usage).allowed).map(a => a.range));
  for (const action of actions) {
    if (action.reaction || !checkActionLegality(actor, action, turn.usage).allowed ||
        checkActionLegality(after, action, usage).allowed) continue;
    if (action.kind === 'meleeAttack' || action.kind === 'rangedAttack') {
      for (const enemy of state.units) {
        if (!live(enemy) || enemy.player === actor.player) continue;
        const hit = forecast(attackLaw(state, actor, enemy, action), enemy.hp);
        cost = Math.max(cost, hit.dealt + hit.kill * (enemy.isLeader ? 6 : 3));
      }
      for (const m of harvestTargets(state, actor, action))
        cost = Math.max(cost, harvestScore(state, actor, action, m));
    } else if (action.kind === 'takeItem' && takeItemCandidates(state, actor).length) {
      cost = Math.max(cost, state.turn >= MAX_TURNS - 1 ? 5 : 2);
    } else if (action.kind === 'step' || action.kind === 'run') {
      if (holdValue(state, actor)) continue;
      const goals = state.scenarioMarkers.filter(m =>
        (m.kind === 'common' && m.owner !== actor.player) ||
        (m.kind === 'bound' && m.homeOwner !== actor.player && (m.hp ?? 0) > 0));
      if (goals.some(m => hexDistance(actor.position, m.position) <= action.range + 1 &&
          hexDistance(actor.position, m.position) > remainingRange + 1)) cost = Math.max(cost, state.turn >= MAX_TURNS - 1 ? 4 : 1);
    }
  }
  return cost;
}

export const foodScore = (state: GameState, actor: Unit, tile: ActionTile) => {
  const options = foodOptions(state, actor, tile);
  const values = new Map([...new Set(options.flat())].map(u => [u, ration(state, u)]));
  const best = Math.max(0, ...options.map(group => groupValue(group.map(u => values.get(u)!))));
  if (best <= 0) return -5;
  const urgent = options.some(group => group.some(u => u.hp <= 2 && (values.get(u) ?? 0) > 0));
  return 1 + best - (tile.faithCost?.amount ?? 0) * 0.55 - mealCost(state, actor, tile) * (urgent ? 0.35 : 1);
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
