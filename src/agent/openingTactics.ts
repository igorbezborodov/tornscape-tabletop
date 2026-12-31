import type { GameState } from '../store/gameStore';
import { SCENARIOS } from '../lib/scenarios';
import { godCardDomainCost, canSeeInState, investigateReaches, crystalCarryLimit } from '../store/gameStore';
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import { attackDistance, reachableAnchors, unitsAdjacent, unitDistance } from '../lib/footprint';
import { hexDistance, hexKey } from '../lib/hex';
import { footprintHazardContacts, movementProfile, unitInWhirlwind } from '../lib/movementRules';
import { ACTIVATION_TIME_MARKERS, effectiveMovement } from '../lib/stateMarkers';
import { damageLaw, forecast, pool } from './odds';
import { hasAbility, targetMaxRange } from '../lib/abilities';
import type { DomainSlug, HexCoord, Unit } from '../types/game';
import { positionRisk } from './tactics';

const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem && !u.underground;

// При расстановке учитываем след предполагаемой машины, чтобы противник
// не мог пройти сквозь неё. Учитываем только легальные точки остановки.
function flankPositions(state: GameState, unit: Unit, enemy: Unit) {
  if (enemy.activated || enemy.canStep === false) return [];
  const board = { ...state, units: state.units.map(u => u.id === unit.id ? unit : u) };
  const route = movementProfile(board, enemy);
  const reach = effectiveMovement(enemy, board.terrain.get(hexKey(enemy.position)));
  return reachableAnchors(enemy.position, reach, route.step, route.isAnchor, route.canPass, route.canStop)
    .filter(h => !footprintHazardContacts(board, enemy, h).length)
    .map(position => ({ ...enemy, position }));
}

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
    // Один противник выбирает наиболее опасную атаку для каждой арки.
    // Разные противники могут атаковать последовательно.
    const expected = facing.map(() => 0);
    let steps: Unit[] | undefined;
    for (const t of enemy.attackTiles) {
      if (t.reaction || (t.kind !== 'meleeAttack' && t.kind !== 'rangedAttack')) continue;
      const kind = t.kind === 'rangedAttack' ? 'ranged' : 'melee';
      const gap = attackDistance(enemy, unit, centers, kind) - targetMaxRange(unit, t.range, kind);
      const direct = gap <= 0 && (kind === 'melee' || visible);
      const mobile = enemy.canStep !== false && gap <= effectiveMovement(enemy, state.terrain.get(hexKey(enemy.position))) &&
        t.timeCost + 1 <= ACTIVATION_TIME_MARKERS;
      if (!direct && !mobile) continue;
      const assess = (source: Unit, weight: number) => {
        const byShield = new Map<number, number>();
        facing.forEach((candidate, i) => {
          const arc = defenseArcFor(candidate, source, centers);
          const shield = defenseDiceForArc(candidate, arc);
          let cost = byShield.get(shield);
          if (cost === undefined) {
            const hit = forecast(damageLaw(state, source, candidate, t), unit.hp);
            cost = hit.dealt + 2 * hit.kill;
            byShield.set(shield, cost);
          }
          expected[i] = Math.max(expected[i]!, cost * weight);
        });
      };
      if (direct) assess(enemy, enemy.activated ? 0.25 : 1);
      if (!mobile || enemy.activated) continue;
      steps ??= flankPositions(state, unit, enemy);
      // Одна атака с каждого направления. Не суммируем альтернативы одного бойца.
      const seen = new Set<number>();
      for (const moved of steps) {
        if (attackDistance(moved, unit, centers, kind) > targetMaxRange(unit, t.range, kind)) continue;
        const direction = facing.findIndex(u => defenseArcFor(u, moved, centers) === 'right');
        if (seen.has(direction) || (kind === 'ranged' && !canSeeInState(state, moved, unit).visible)) continue;
        seen.add(direction);
        assess(moved, direct ? 0.65 : 0.8);
      }
    }
    const canHit = unit.attackTiles.some(t => !t.reaction &&
      (t.kind === 'meleeAttack' || (t.kind === 'rangedAttack' && (!engaged || t.assault))) &&
      attackDistance(unit, enemy, centers, t.kind === 'meleeAttack' ? 'melee' : 'ranged') <= t.range &&
      canSeeInState(state, unit, enemy).visible);
    facing.forEach((candidate, i) => {
      const arc = defenseArcFor(candidate, enemy, centers);
      const front = arc === 'front' && canHit ? 1.5 + 1 / (1 + distance) : 0;
      scores[i] += front - 4 * expected[i]! + 0.05 * defenseDiceForArc(candidate, arc) / (1 + distance);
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

// Мастерство удваивает только успешные красные кубики. Компас
// перебрасывает один промах до определения добычи.
export function expectedCrystals(red: number, mastery: number, stock: number, compass = false) {
  if (stock <= 0 || red <= 0) return 0;
  let total = 0;
  for (const a of pool('attack', red)) {
    const hits = a.normal + a.critical;
    for (const m of pool('mastery', mastery)) {
      const yieldFor = (n: number) => Math.min(stock, n + Math.min(n, m.normal + m.critical));
      const extra = compass && hits < red ? (yieldFor(hits + 1) - yieldFor(hits)) * 2 / 3 : 0;
      total += a.p * m.p * (yieldFor(hits) + extra);
    }
  }
  return total;
}

export const researchDice = (u: Unit) => {
  const tiles = [...u.attackTiles, ...(u.specialAttackTiles ?? []), ...(u.temporaryActionTiles ?? [])]
    .filter(t => t.kind === 'investigate' && !t.reaction);
  const compass = !u.aetherCompassUsed && (u.equipment?.some(e => e.slug === 'aether_compass' && !e.discarded) ||
    hasAbility(u, 'ЭФИРНЫЙ КОМПАС') || hasAbility(u, 'ХАДИР-АЙН: ЭФИРНЫЙ КОМПАС'));
  return tiles.map(tile => {
    const dice = (tile.pool?.attack ?? 1) + (u.concentrationPool?.attack ?? u.concentration ?? 0) +
      Number(!!u.inspiredUntilTurn) + Number(hasAbility(u, 'ПЫТЛИВЫЙ УМ') && u.statuses.includes('rampage'));
    const mastery = (tile.pool?.mastery ?? 0) + (u.concentrationPool?.mastery ?? 0);
    return { tile, dice, mastery, compass };
  }).sort((a, b) => b.dice - a.dice || b.mastery - a.mastery)[0];
};

// Как и в tallyBattle, потраченные кристаллы не приносят ПО.
export function crystalDemand(state: GameState, unit: Unit, amount: number) {
  const p = unit.player;
  const stock = state.crystals[p];
  let need = Infinity;
  for (const card of state.godHand[p] ?? []) {
    const cost = godCardDomainCost(card);
    const missing = (Object.keys(cost) as DomainSlug[]).reduce((n, d) =>
      n + Math.max(0, (cost[d] ?? 0) - (state.faithByDomain[p][d] ?? 0)), 0) - stock;
    if (missing > 0) need = Math.min(need, missing);
  }
  const other = p === 'player1' ? 'player2' : 'player1';
  const own = { ...state.stats[p], crystals: stock };
  const foe = { ...state.stats[other], crystals: state.crystals[other] };
  const vp = SCENARIOS[state.scenario].vp;
  const after = { ...own, crystals: own.crystals + amount };
  const lead = vp(own, foe) - vp(foe, own);
  const gain = vp(after, foe) - vp(foe, after) - lead;
  return (need <= amount ? 1.3 : stock >= 2 ? -0.5 : 0) +
    Math.min(3, Math.max(0, gain) * (lead <= 0 || state.turn >= 5 ? 1.6 : 1));
}

// Бонус за возможность закончить исследование в этот же ход.
// Дальность до края Вихря и стоимость учитываются как при выполнении действия.
export function openingResearch(state: GameState, unit: Unit, time: number, allowStep: boolean) {
  const action = researchDice(unit);
  if (!action || action.dice < 1 || time < action.tile.timeCost ||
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
  const demand = new Map<number, number>();
  const value = (hex: HexCoord) => {
    const moved = { ...unit, position: hex };
    let best = 0;
    for (const w of winds) {
      if (!investigateReaches(state, moved, w.position, action.tile.range)) continue;
      const assigned = state.units.some(u => u.id !== unit.id && u.player === unit.player && live(u) &&
        !u.activated && (researchDice(u)?.dice ?? 0) >= action.dice && investigateReaches(state, u, w.position, 1));
      const wells = state.scenario === 'etherWells';
      const stock = wells ? Math.min(w.etherCrystals, crystalCarryLimit(unit) - (unit.carriedCrystals ?? 0)) : w.etherCrystals;
      const yieldValue = expectedCrystals(action.dice, action.mastery, stock, action.compass);
      const objective = state.scenario === 'godsHearUs' || wells || state.scenario === 'etherealMaelstrom';
      const priority = (state.scenario === 'rescue' || state.scenario === 'exodus') || state.scenario === 'bloodAndFlame';
      const cost = action.tile.timeCost * 0.55 + (unit.isLeader ? 0.8 : 0) +
        (unit.faction === 'chasm' && unit.defenseArcs ? 0.9 : 0);
      const benefit = yieldValue * (objective ? 2.6 : priority ? 0.85 : 1.6);
      if (!yieldValue) continue;
      const amount = Math.max(1, Math.round(yieldValue));
      if (!demand.has(amount)) demand.set(amount, crystalDemand(state, unit, amount));
      const bonus = demand.get(amount)! * Math.min(1, yieldValue);
      best = Math.max(best, (benefit + bonus) * (assigned ? 0.3 : 1) - cost);
    }
    if (!best) return 0;
    const risk = positionRisk(state, unit.player, moved, hex);
    if (risk.lethal >= (unit.isLeader ? 0.12 : 0.35)) return 0;
    return Math.max(0, best * (1 - risk.lethal) - risk.threat * (unit.isLeader ? 1.5 : 0.7));
  };
  const ready = value(unit.position);
  // Без подхода остаётся время для второго действия или отхода.
  if (ready > 0) return ready + (allowStep ? Math.min(1.5, ready) : 0);
  if (!step) return 0;
  const route = movementProfile(state, unit);
  const free = (h: HexCoord) => safe(h) && route.canPass(h);
  const anchors = reachableAnchors(unit.position, step, route.step, route.isAnchor, free,
    h => route.canStop(h) && free(h));
  return Math.max(0, ...anchors.map(h => value(h) - 0.45)) * 0.8;
}

export const researchDeployment = (state: GameState, unit: Unit) =>
  (researchDice(unit)?.dice ?? 0) >= 2 ? openingResearch(state, unit, ACTIVATION_TIME_MARKERS, true) : 0;
