import { MAX_TURNS, ambushEntryHexes, waitingAmbushers, type GameState } from '../store/gameStore';
import { hexKey, hexNeighbors } from '../lib/hex';
import { attackDistance, unitDistance, unitFootprint, unitsAdjacent } from '../lib/footprint';
import { footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { hasAbility } from '../lib/abilities';
import type { Unit, HexCoord } from '../types/game';
import { activationOptions, artillery, initiativeChance } from './tactics';
import { forestAssist, forestFighter, forestObjective, forestStrikes, forestTarget, isAent } from './forest';
import { replyLaw } from './sequence';
import { combineDamage, forecast, type DamageLaw } from './odds';

const alive = (u: Unit) => u.deployed && !u.reserve && !u.dead && !u.isItem && u.hp > 0;
const shooter = (u: Unit) => u.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction);
const priority = (u: Unit) => (u.isLeader ? 2 : 0) + (artillery(u) ? 2.5 : shooter(u) ? 1.4 : 0);
const deadline = (state: GameState) => state.scenario === 'breakthrough' ? 4 : MAX_TURNS;
type Opportunity = { at: string; to?: string; target: Unit; law: DamageLaw; score: number };
type Plan = { scores: Map<string, number>; best: number; enter: boolean };
const plans = new WeakMap<GameState, Map<string, Plan>>();

// Второй и третий противники успеют ответить реже. Особенно опасно,
// когда первым нужно активировать уже вышедшего напарника.
export function ambushExposure(laws: DamageLaw[], hp: number, first: number, queued: boolean) {
  const ranked = laws.map(law => ({ law, ...forecast(law, hp) }))
    .sort((a,b) => b.kill - a.kill || b.dealt - a.dealt).slice(0, 3);
  let aggregate: DamageLaw = [1];
  let loss = 0, wounds = 0;
  let chance = 1 - first * (queued ? 0.55 : 1);
  for (const [i, hit] of ranked.entries()) {
    aggregate = combineDamage(aggregate, hit.law);
    const reachNext = chance * (i === ranked.length - 1 ? 0 : queued ? 0.52 : 0.25);
    const combined = forecast(aggregate, hp);
    loss += (chance - reachNext) * combined.kill;
    wounds += (chance - reachNext) * combined.dealt;
    chance = reachNext;
  }
  return { loss, wounds };
}

const evasive = (u: Unit) => u.attackTiles.some(t => t.reaction && t.name === 'ЗАСАДА');

function mission(state: GameState, actor: Unit, target: Unit) {
  const leader = state.units.find(u => u.player === actor.player && u.isLeader && alive(u));
  const protects = leader && unitDistance(leader, target, state.hexsonCenters) <=
    Math.max(2, ...target.attackTiles.filter(t => t.kind === 'rangedAttack').map(t => t.range)) &&
    unitDistance(actor, leader, state.hexsonCenters) <= 3;
  const control = state.scenarioMarkers.some(m => m.carrierUnitId === target.id ||
    (!m.carrierUnitId && m.owner !== actor.player &&
      hexNeighbors(m.position).some(p => hexKey(p) === hexKey(actor.position))));
  return (protects ? (leader.hp <= leader.maxHp / 2 ? 2 : 1) : 0) + (control ? 1.4 : 0);
}

// Оцениваем следующий ход: после выхода времени нет, но и противники
// восстановят активации. Учитываем реальную траекторию Шага и цену ответа.
function opportunities(state: GameState, unit: Unit, cells: HexCoord[], first: number) {
  const result: Opportunity[] = [];
  const enemies = state.units.filter(u => alive(u) && u.player !== unit.player);
  const allies = state.units.filter(u => alive(u) && u.player === unit.player && u.id !== unit.id);
  const queued = allies.some(u => u.ambushEnteredTurn === state.turn);
  const range = Math.max(1, ...unit.attackTiles.filter(t => !t.reaction && t.kind === 'rangedAttack').map(t => t.range));
  for (const position of cells) {
    const actor = { ...unit, position, deployed: true, reserve: false, activated: false,
      ambushReady: false, ambushEnteredTurn: state.turn, timeMarkers: 0 };
    if (footprintHazardContacts(state, actor, position).length || unitInWhirlwind(state, actor)) continue;
    const board = { ...state, activation: null, activeUnitId: null,
      units: state.units.map(u => u.id === unit.id ? actor : u) };
    const replies = enemies.map(e => replyLaw(board, e, actor));
    const { loss, wounds } = ambushExposure(replies, actor.hp, first, queued);
    const supported = allies.some(u => unitDistance(actor, u, state.hexsonCenters) <= Math.max(2, u.movement));
    const contact = enemies.some(e => unitsAdjacent(actor, e, state.hexsonCenters));
    const tree = hasAbility(actor, 'ЛЕСНАЯ ЗАСАДА') ? allies.find(isAent) : undefined;
    const support = tree ? forestStrikes(state, tree) : [];
    const shelter = tree && unitsAdjacent(actor, tree, state.hexsonCenters);
    const survival = 1 - loss;
    const danger = enemies.length === 1 ? loss * 8 + wounds : loss * 11 + wounds * 1.25;
    const goal = forestObjective(state, actor);
    const exposedToVolley = enemies.filter((e,i) => shooter(e) &&
      forecast(replies[i]!, actor.hp).dealt >= 0.75).length >= 2;
    for (const hit of activationOptions(board, actor, enemies, false)) {
      if (!hit.law) continue;
      const { dealt, kill } = forecast(hit.law, hit.target.hp);
      const pin = shooter(hit.target) && unitsAdjacent(actor, hit.target, board.hexsonCenters);
      const trade = kill * hit.target.points > loss * actor.points && kill >= 0.35;
      const exposed = contact && !(trade || (pin && (artillery(hit.target) || loss < 0.12)));
      const fragile = actor.hp < 5 || actor.hp < actor.maxHp;
      const caution = exposed ? 2 + Number(fragile) + Math.min(2, (range - 1) / 2) : 0;
      const risk = hit.risk ?? 0;
      const assist = support.find(a => a.target.id === hit.target.id);
      const sync = assist?.law ? 1 + 4 * (forecast(combineDamage(hit.law, assist.law), hit.target.hp).kill -
        Math.max(kill, forecast(assist.law, hit.target.hp).kill)) : 0;
      const crossfire = exposedToVolley && !shelter && !trade ? (fragile ? 1.8 : 1) : 0;
      const score = sync + (shelter ? 1.5 : 0) + Math.min(4, goal * 0.65) - crossfire + survival * (dealt + 4 * kill + priority(hit.target) + (hit.move ? 0 : 1)) +
        (pin ? 1.2 : 0) - risk * (fragile ? 1.5 : 1.2) - danger - caution +
        (supported ? 0.65 : -0.5) + mission(state, actor, hit.target) +
        (evasive(actor) && !contact ? 0.45 : 0);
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
    const objective = forestObjective(state, placed);
    let fallback = -0.3 * gap;
    if (!unsafe && objective > 0) {
      // Даже захват цели без атаки должен учитывать шанс пережить ответ.
      const board = {...next, activation: null, activeUnitId: null,
        units: next.units.map(u => u.id === unit.id ? placed : u)};
      const threats = board.units.filter(u => alive(u) && u.player !== unit.player);
      const queued = board.units.some(u => u.player === unit.player && u.ambushEnteredTurn === state.turn);
      const exposure = ambushExposure(threats.map(e => replyLaw(board, e, placed)), placed.hp, first, queued);
      fallback = objective * (1 - exposure.loss) - 0.4 - exposure.wounds - 8 * exposure.loss;
    }
    scores.set(hexKey(cell), unsafe ? -100 : fallback);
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
    const goal = forestFighter(unit) ? forestTarget(state, hit.target) : 0;
    scores.set(hit.at, Math.max(scores.get(hit.at) ?? -100, hit.score + assist + goal));
  }
  // Штраф применяется и к сценарной цели без атаки. Связывание стрелка
  // уже учтено в оценке удара и не отменяет риск от остальных врагов.
  const opposition = next.units.filter(e => alive(e) && e.player !== unit.player);
  if (opposition.length > 1) {
    for (const cell of cells) {
      const key = hexKey(cell);
      const placed = {...unit, position:cell, deployed:true, reserve:false};
      const adjacent = opposition.filter(e => unitsAdjacent(placed, e, state.hexsonCenters));
      if (!adjacent.length) continue;
      const penalty = Math.max(0, 1.5 - 2 * first) * (8 + 3 * (adjacent.length - 1) + (unit.hp <= 4 ? 2 : 0));
      scores.set(key, (scores.get(key) ?? -100) - penalty);
    }
  }
  const best = Math.max(-100, ...scores.values());
  // Цена ожидания падает с приближением последнего полезного хода.
  const remaining = Math.min(deadline(state), MAX_TURNS - 1) - state.turn;
  const staged = peers.some(u => u.deployed);
  const allies = state.units.filter(u => alive(u) && u.player === unit.player);
  const escort = allies.some(u => u.isLeader && u.hp <= u.maxHp / 2);
  const mobile = unit.movement >= 4 ? 0.35 : 0;
  const isolated = state.units.filter(u => alive(u) && u.player !== unit.player).length === 1;
  const wait = isolated ? 1.2 : Math.max(0.3, 0.5 + remaining * 0.52 + mobile + (staged ? 1 : 0) +
    (unit.hp <= 4 ? 0.45 : 0) - (escort || !allies.length ? 1 : 0));
  const enter = best > -50 && (last || best >= wait);
  const result = { scores, best, enter };
  cache.set(unit.id, result);
  return result;
}

// Аэнт может подвести точку выхода под удар союзника из Лесной Засады.
export function forestPositionBonus(state: GameState, moved: Unit) {
  if (!isAent(moved) || state.turn > deadline(state)) return 0;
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
        const gap = unitDistance(placed, target, state.hexsonCenters);
        const approach = !direct && gap <= ally.movement + 1 &&
          hexNeighbors(position).some(h => !occupied.has(hexKey(h)) && !state.terrain.has(hexKey(h)) &&
            state.grid.some(cell => hexKey(cell) === hexKey(h)) &&
            unitDistance({ ...placed, position: h }, target, state.hexsonCenters) < gap);
        if (direct || approach) best = Math.max(best, (direct ? 1.5 : 0.5) +
          priority(target) * 0.6 + mission(state, placed, target) * 0.4 +
          (unitsAdjacent(moved, target, state.hexsonCenters) ? 2 : 0) +
          forestObjective(state, placed) * 0.5 -
          (gap <= 1 && !shooter(target) ? 0.6 : 0));
      }
    }
  }
  return best;
}

// Креа может сохранить реакцию, пока другой союзник действует первым.
export function ambushReactionReserve(state: GameState, actor: Unit) {
  if (!evasive(actor) || actor.activated ||
      !state.units.some(u => u.id !== actor.id && u.player === actor.player && alive(u) && !u.activated)) return 0;
  const threatened = state.units.some(u => alive(u) && u.player !== actor.player && !u.activated &&
    shooter(u) && forecast(replyLaw(state, u, actor), actor.hp).dealt >= 1);
  return threatened && (ambushFollowUp(state, actor)?.value ?? 0) < 6 ? 3 : 0;
}

// После броска инициативы пересчитываем связку по фактическому положению
// целей. Если враг уже ушёл или погиб, прежний план не навязывается.
type FollowUp = { action: string; to?: string; target: string; value: number };
const followUps = new WeakMap<GameState, Map<string, FollowUp | undefined>>();
export function ambushFollowUp(state: GameState, actor: Unit) {
  const forest = forestFighter(actor);
  if ((!forest && actor.ambushEnteredTurn !== state.turn - 1) || !alive(actor) ||
      (state.activation && (state.activation.unitId !== actor.id || state.activation.usage.attackUsed))) return;
  let cache = followUps.get(state);
  if (!cache) followUps.set(state, cache = new Map());
  if (cache.has(actor.id)) return cache.get(actor.id);
  let best: FollowUp | undefined;
  for (const hit of forestStrikes(state, actor)) {
    if (!hit.law) continue;
    const { kill, dealt } = forecast(hit.law, hit.target.hp);
    const coordinated = forest ? forestAssist(state, actor, hit, hit.law) + forestTarget(state, hit.target) : 0;
    const value = coordinated + dealt + 4 * kill + priority(hit.target) - (hit.risk ?? 0) + (hit.move ? 0 : 1);
    if (value > (best?.value ?? 0)) best = { action: hit.move?.id ?? hit.tileId,
      to: hit.move && hexKey(hit.move.to), target: hit.target.id, value };
  }
  cache.set(actor.id, best);
  return best;
}
