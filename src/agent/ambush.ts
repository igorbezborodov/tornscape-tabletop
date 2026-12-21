import { MAX_TURNS, ambushEntryHexes, waitingAmbushers, type GameState } from '../store/gameStore';
import { hexKey, hexNeighbors } from '../lib/hex';
import { attackDistance, unitDistance, unitFootprint, unitsAdjacent } from '../lib/footprint';
import { footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { hasAbility } from '../lib/abilities';
import type { Unit, HexCoord } from '../types/game';
import { activationOptions, artillery, initiativeChance } from './tactics';
import { replyLaw } from './sequence';
import { combineDamage, forecast, type DamageLaw } from './odds';

const alive = (u: Unit) => u.deployed && !u.reserve && !u.dead && !u.isItem && u.hp > 0;
const shooter = (u: Unit) => u.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction);
const priority = (u: Unit) => (u.isLeader ? 2 : 0) + (artillery(u) ? 2.5 : shooter(u) ? 1.4 : 0);
const deadline = (state: GameState) => state.scenario === 'breakthrough' ? 4 : MAX_TURNS;
type Opportunity = { at: string; to?: string; target: Unit; law: DamageLaw; score: number };
type Plan = { scores: Map<string, number>; best: number; enter: boolean };
const plans = new WeakMap<GameState, Map<string, Plan>>();

// Оцениваем следующий ход: после выхода времени нет, но и противники
// восстановят активации. Учитываем реальную траекторию Шага и цену ответа.
function opportunities(state: GameState, unit: Unit, cells: HexCoord[], first: number) {
  const result: Opportunity[] = [];
  const enemies = state.units.filter(u => alive(u) && u.player !== unit.player);
  for (const position of cells) {
    const actor = { ...unit, position, deployed: true, reserve: false, activated: false,
      ambushReady: false, timeMarkers: 0 };
    if (footprintHazardContacts(state, actor, position).length || unitInWhirlwind(state, actor)) continue;
    const board = { ...state, activation: null, activeUnitId: null,
      units: state.units.map(u => u.id === unit.id ? actor : u) };
    const exposed = enemies.map(e => forecast(replyLaw(board, e, actor), actor.hp));
    const survival = 1 - (1 - first) * Math.max(0, ...exposed.map(r => r.kill));
    const danger = Math.max(0, ...exposed.map(r => r.kill * 8 + r.dealt)) * (1 - first);
    for (const hit of activationOptions(board, actor, enemies, false)) {
      if (!hit.law) continue;
      const { dealt, kill } = forecast(hit.law, hit.target.hp);
      const pin = shooter(hit.target) && unitsAdjacent(actor, hit.target, board.hexsonCenters);
      const score = survival * (dealt + 4 * kill + priority(hit.target) + (hit.move ? 0 : 1)) +
        (pin ? 1.2 : 0) - (hit.risk ?? 0) - danger;
      result.push({ at: hexKey(position), target: hit.target, law: hit.law,
        to: hit.move && hexKey(hit.move.to), score });
    }
  }
  return result;
}

export function ambushPlan(state: GameState, unit: Unit): Plan {
  let cache = plans.get(state);
  if (!cache) plans.set(state, cache = new Map());
  const known = cache.get(unit.id);
  if (known) return known;
  const cells = ambushEntryHexes(state, unit);
  const last = state.turn >= Math.min(deadline(state), MAX_TURNS - 1);
  const next = { ...state, units: state.units.map(u => u.activated ? { ...u, activated: false } : u) };
  const first = initiativeChance(state, unit.player);
  const scores = new Map<string, number>();
  for (const cell of cells) {
    const placed = { ...unit, position: cell, deployed: true, reserve: false };
    const unsafe = footprintHazardContacts(state, placed, cell).length || unitInWhirlwind(state, placed);
    const gap = Math.min(20, ...next.units.filter(e => alive(e) && e.player !== unit.player)
      .map(e => unitDistance(placed, e, state.hexsonCenters)));
    scores.set(hexKey(cell), unsafe ? -100 : -0.3 * gap);
  }
  const own = opportunities(next, unit, cells, first);
  const peers = [...waitingAmbushers(state, unit.player),
    ...state.units.filter(u => u.player === unit.player && alive(u) && u.ambushEnteredTurn === state.turn)];
  const partners = peers.filter(u => u.id !== unit.id && own.length)
    .flatMap(u => opportunities(next, u, u.deployed ? [u.position] : ambushEntryHexes(state, u), first));
  for (const hit of own) {
    let assist = 0;
    for (const peer of partners) {
      if (peer.target.id !== hit.target.id || peer.score < 0 || hit.at === peer.at ||
          hit.to === peer.at || peer.to === hit.at || (hit.to && hit.to === peer.to)) continue;
      const hp = hit.target.hp;
      const solo = Math.max(forecast(hit.law, hp).kill, forecast(peer.law, hp).kill);
      const joint = forecast(combineDamage(hit.law, peer.law), hp).kill;
      assist = Math.max(assist, (joint - solo) * 6 + (1 - solo) * 1.2);
    }
    scores.set(hit.at, Math.max(scores.get(hit.at) ?? -100, hit.score + assist));
  }
  const best = Math.max(-100, ...scores.values());
  const enter = best > -50 && (last || best >= (state.turn + 1 === deadline(state) ? 0.3 : 1.2));
  const result = { scores, best, enter };
  cache.set(unit.id, result);
  return result;
}

// Аэнт может подвести точку выхода под удар союзника из Лесной Засады.
export function forestPositionBonus(state: GameState, moved: Unit) {
  if (!/Великий\s+(Аэнт|Энт)/i.test(moved.name) || state.turn > deadline(state)) return 0;
  const hidden = waitingAmbushers(state, moved.player).filter(u => hasAbility(u, 'ЛЕСНАЯ ЗАСАДА'));
  if (!hidden.length) return 0;
  const enemies = state.units.filter(u => u.player !== moved.player && alive(u));
  const occupied = new Set(state.units.filter(u => u.deployed && !u.dead).flatMap(u =>
    unitFootprint(u.id === moved.id ? moved : u, state.hexsonCenters).hexes.map(hexKey)));
  const rim = unitFootprint(moved, state.hexsonCenters).hexes.flatMap(hexNeighbors);
  let best = 0;
  for (const position of rim) {
    const key = hexKey(position);
    if (occupied.has(key) || state.terrain.has(key) || !state.grid.some(h => hexKey(h) === key) ||
        state.scenarioMarkers.some(m => !m.carrierUnitId && hexKey(m.position) === key)) continue;
    for (const ally of hidden) {
      const placed = { ...ally, position, deployed: true, reserve: false };
      if (unitInWhirlwind(state, placed)) continue;
      for (const target of enemies) {
        const direct = ally.attackTiles.some(t => !t.reaction && (t.kind === 'meleeAttack' || t.kind === 'rangedAttack') &&
          attackDistance(placed, target, state.hexsonCenters, t.kind === 'meleeAttack' ? 'melee' : 'ranged') <= t.range);
        if (direct) best = Math.max(best, 1 + priority(target) * 0.6);
      }
    }
  }
  return best;
}

// После броска инициативы пересчитываем связку по фактическому положению
// целей. Если враг уже ушёл или погиб, прежний план не навязывается.
type FollowUp = { action: string; to?: string; target: string; value: number };
const followUps = new WeakMap<GameState, Map<string, FollowUp | undefined>>();
export function ambushFollowUp(state: GameState, actor: Unit) {
  if (actor.ambushEnteredTurn !== state.turn - 1 || !alive(actor) ||
      (state.activation && (state.activation.unitId !== actor.id || state.activation.usage.attackUsed))) return;
  let cache = followUps.get(state);
  if (!cache) followUps.set(state, cache = new Map());
  if (cache.has(actor.id)) return cache.get(actor.id);
  const enemies = state.units.filter(u => u.player !== actor.player && alive(u));
  let best: FollowUp | undefined;
  for (const hit of activationOptions(state, actor, enemies, false)) {
    if (!hit.law) continue;
    const { kill, dealt } = forecast(hit.law, hit.target.hp);
    const value = dealt + 4 * kill + priority(hit.target) - (hit.risk ?? 0) + (hit.move ? 0 : 1);
    if (value > (best?.value ?? 0)) best = { action: hit.move?.id ?? hit.tileId,
      to: hit.move && hexKey(hit.move.to), target: hit.target.id, value };
  }
  cache.set(actor.id, best);
  return best;
}
