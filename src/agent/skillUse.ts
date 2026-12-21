import { MAX_TURNS, canSeeInState, summonSlot, type GameState } from '../store/gameStore';
import { unitProperties } from '../lib/effects';
import { actionsFor, checkActionLegality } from '../lib/actions';
import { movementProfile, footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { attackDistance, reachableAnchors, unitFootprint, unitsAdjacent, footprintsOverlap, unitDistance } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { foodOptions } from '../lib/foodActions';
import type { ActionTile, Unit } from '../types/game';

const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem;

export const foodBenefit = (state: GameState, actor: Unit, recipients: Unit[]) =>
  recipients.reduce((value, u) => {
    if (u.statuses.includes('rampage')) return value;
    const contact = state.units.some(t => live(t) && t.player !== u.player &&
      unitsAdjacent(u, t, state.hexsonCenters));
    // Разгул блокирует бег. Сначала вывести бойца на дистанцию.
    const ready = u.id === actor.id ? !state.activation?.usage.attackUsed : !u.activated;
    return value + (contact ? 3 : 0.6) + (u.hp <= 3 ? 1 : 0) +
      (ready && contact ? 1.5 : 0) + (u.statuses.includes('hunger') ? 1 : 0);
  }, 0);

export const foodScore = (state: GameState, actor: Unit, tile: ActionTile) => {
  const best = Math.max(0, ...foodOptions(state, actor, tile).map(group => foodBenefit(state, actor, group)));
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
