import type { GameState } from '../store/gameStore';
import { canSeeInState, investigateReaches, crystalCarryLimit } from '../store/gameStore';
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import { attackDistance, reachableAnchors, unitsAdjacent, unitDistance } from '../lib/footprint';
import { hexDistance, hexKey } from '../lib/hex';
import { footprintHazardContacts, movementProfile, unitInWhirlwind } from '../lib/movementRules';
import { ACTIVATION_TIME_MARKERS, effectiveMovement } from '../lib/stateMarkers';
import { targetMaxRange } from '../lib/abilities';
import type { HexCoord, Unit } from '../types/game';
import { positionRisk } from './tactics';

const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem && !u.underground;

// При равной защите оставляем возможность выстрела и встречной атаки.
// Ничья сохраняет текущее направление, чтобы не повторять бесплатный поворот.
export function machineFacing(state: GameState, unit: Unit) {
  const current = unit.orientation ?? 0;
  if (!unit.defenseArcs || unit.size !== 'big') return { orientation: current, gain: 0 };
  const enemies = state.units.filter(u => u.player !== unit.player && live(u));
  const centers = state.hexsonCenters;
  const facing = Array.from({ length: 6 }, (_, orientation) => ({ ...unit, orientation }));
  const scores = facing.map(() => 0);
  const engaged = enemies.some(e => unitsAdjacent(unit, e, centers));
  for (const enemy of enemies) {
    const visible = canSeeInState(state, enemy, unit).visible;
    const distance = unitDistance(unit, enemy, centers);
    let danger = 0;
    let piercing = 0;
    for (const t of enemy.attackTiles) {
      if (t.reaction || (t.kind !== 'meleeAttack' && t.kind !== 'rangedAttack')) continue;
      const kind = t.kind === 'rangedAttack' ? 'ranged' : 'melee';
      const gap = attackDistance(enemy, unit, centers, kind) - targetMaxRange(unit, t.range, kind);
      const direct = gap <= 0 && (kind === 'melee' || visible);
      const mobile = enemy.canStep !== false && gap <= enemy.movement;
      const risk = (t.damage ?? 0) * (direct ? 1 : mobile ? 0.35 : 0.08) *
        (enemy.activated ? 0.25 : 1) * (1 + (t.pool?.attack ?? 0) * 0.12);
      if (risk > danger) {
        danger = risk;
        piercing = t.armorPiercing ?? 0;
      }
    }
    const canHit = unit.attackTiles.some(t => !t.reaction &&
      (t.kind === 'meleeAttack' || (t.kind === 'rangedAttack' && (!engaged || t.assault))) &&
      attackDistance(unit, enemy, centers, t.kind === 'meleeAttack' ? 'melee' : 'ranged') <= t.range &&
      canSeeInState(state, unit, enemy).visible);
    facing.forEach((candidate, i) => {
      const arc = defenseArcFor(candidate, enemy, centers);
      const dice = defenseDiceForArc(candidate, arc);
      const protection = dice ? Math.max(1, dice - piercing) : 0;
      scores[i] += protection * danger + (arc === 'front' ? (canHit ? 1.5 : 0.4) + 1 / (1 + distance) : 0);
    });
  }
  if (!enemies.length) {
    const zone = state.deploymentZones.find(z => z.player && z.player !== unit.player);
    for (const position of zone?.hexsons ?? []) {
      facing.forEach((candidate, i) => {
        const arc = defenseArcFor(candidate, { ...unit, position }, centers);
        scores[i] += defenseDiceForArc(candidate, arc) + (arc === 'front' ? 0.2 : 0);
      });
    }
  }
  let best = current;
  for (let i = 0; i < 6; i++) if (scores[i]! > scores[best]! + 0.01) best = i;
  return { orientation: best, gain: scores[best]! - scores[current]! };
}

export const researchDice = (u: Unit) => {
  const tiles = [...u.attackTiles, ...(u.specialAttackTiles ?? []), ...(u.temporaryActionTiles ?? [])]
    .filter(t => t.kind === 'investigate' && !t.reaction);
  const dice = (t: typeof tiles[number]) => (t.pool?.attack ?? 0) + (t.pool?.mastery ?? 0) + (t.pool?.agility ?? 0);
  return tiles.sort((a, b) => dice(b) - dice(a)).map(tile => ({ tile, dice: dice(tile) }))[0];
};

// Бонус за возможность закончить исследование в этот же ход.
// Дальность до края Вихря и стоимость учитываются как при выполнении действия.
export function openingResearch(state: GameState, unit: Unit, time: number, allowStep: boolean) {
  const action = researchDice(unit);
  if (!action || action.dice < 2 || time < action.tile.timeCost ||
      state.activation?.unitId === unit.id && state.activation.usage.actionIds.includes(action.tile.id)) return 0;
  if (state.scenario === 'etherWells' && (unit.carriedCrystals ?? 0) >= crystalCarryLimit(unit)) return 0;
  const winds = state.whirlwinds.filter(w => w.etherCrystals > 0);
  if (!winds.length || unitInWhirlwind(state, unit)) return 0;
  const step = allowStep && time >= action.tile.timeCost + 1 && unit.canStep !== false
    ? effectiveMovement(unit, state.terrain.get(hexKey(unit.position))) : 0;
  const large = unit.size === 'huge' || unit.size === 'big';
  if (!large && winds.every(w => hexDistance(w.position, unit.position) >
      step + Math.max(1, action.tile.range) + (unit.size === 'largeInfantry' ? 2 : 1))) return 0;
  const safe = (hex: HexCoord) => !footprintHazardContacts(state, unit, hex).length &&
    !unitInWhirlwind(state, { ...unit, position: hex });
  if (!safe(unit.position)) return 0;
  const value = (hex: HexCoord) => {
    const moved = { ...unit, position: hex };
    let best = 0;
    for (const w of winds) {
      if (!investigateReaches(state, moved, w.position, action.tile.range)) continue;
      const assigned = state.units.some(u => u.id !== unit.id && u.player === unit.player && live(u) &&
        !u.activated && (researchDice(u)?.dice ?? 0) >= action.dice && investigateReaches(state, u, w.position, 1));
      const yieldValue = Math.min(w.etherCrystals, action.dice);
      const objective = state.scenario === 'godsHearUs' || state.scenario === 'etherWells';
      best = Math.max(best, (yieldValue + 0.6 * (action.dice - 1) + (objective ? 1 : 0)) * (assigned ? 0.3 : 1));
    }
    if (!best) return 0;
    const risk = positionRisk(state, unit.player, moved, hex);
    if (risk.lethal >= (unit.isLeader ? 0.2 : 0.45)) return 0;
    return Math.max(0, best * (1 - risk.lethal) - risk.threat * (unit.isLeader ? 1 : 0.45));
  };
  const ready = value(unit.position);
  // Без подхода остаётся время для второго действия или отхода.
  if (ready > 0) return ready + (allowStep ? Math.min(1.5, ready) : 0);
  if (!step) return 0;
  const route = movementProfile(state, unit);
  const free = (h: HexCoord) => safe(h) && route.canPass(h);
  const anchors = reachableAnchors(unit.position, step, route.step, route.isAnchor, free,
    h => route.canStop(h) && free(h));
  return Math.max(0, ...anchors.map(value)) * 0.8;
}

export const researchDeployment = (state: GameState, unit: Unit) =>
  openingResearch(state, unit, ACTIVATION_TIME_MARKERS, true);
