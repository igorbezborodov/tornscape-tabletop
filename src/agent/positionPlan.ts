import { endgameChoices } from './endgame';
import { sectorGoal, twoTurnMargin } from './sectorPlan';
import { objectiveAssignments, objectiveProgress } from './objectiveAssignments';
import { holdValue } from './skillUse';
import { hexDistance, hexKey, hexNeighbors } from '../lib/hex';
import { attackDistance, unitDistance, reachableAnchors } from '../lib/footprint';
import { SCENARIO_LAYOUTS } from '../lib/scenarioLayouts';
import { footprintHazardContacts, movementProfile, unitInWhirlwind } from '../lib/movementRules';
import { flightLevel } from '../lib/abilities';
import { agilityDiceAllowed, effectiveMovement } from '../lib/stateMarkers';
import { canSeeInState, crystalCarryLimit, takeItemCandidates, MAX_TURNS, type GameState } from '../store/gameStore';
import type { HexCoord, PlayerId, Unit } from '../types/game';
import { availableAttacks, agentMovePath, fireCost, crossesFlame, exchangeValue, swampPoisonChance, initiativeChance, leaderDanger, positionRisk } from './tactics';
import { actionsFor } from '../lib/actions';
import { attackLaw, replyLaw } from './sequence';
import { forecast } from './odds';
import { finalMargin, scoreForecast } from './scoreForecast';
import type { AgentCommand, AgentPrompt } from './types';
import type { StrategicPlan } from './strategy';

type Choice = { command: AgentCommand; score: number };

const distance = (hex: HexCoord, targets: HexCoord[]) =>
  Math.min(...targets.map(t => hexDistance(hex, t)));


const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem;
const richard = (u: Unit) => u.isLeader && /^Ричард(?:,| |$)/i.test(u.name);
const boardWith = (s: GameState, actor: Unit): GameState =>
  ({ ...s, units: s.units.map(u => u.id === actor.id ? actor : u) });

export function sandCost(s: GameState, unit: Unit, hex: HexCoord) {
  const tile = s.terrain.get(hexKey(hex));
  if (tile?.type !== 'quicksand') return 0;
  const slow = effectiveMovement(unit, undefined) - effectiveMovement(unit, tile);
  return Math.max(0, slow) + (agilityDiceAllowed(unit, tile) ? 0 : Math.min(3, unit.defensePool.agility));
}

// Флаги позволяют сравнить решения на одной позиции без изменения состояния игры.
export type PositionOptions = { replies?: boolean; retreat?: boolean; sand?: boolean;
  holdPoints?: boolean; initiative?: boolean; enemyPlans?: boolean; formation?: boolean; alternatives?: boolean; contest?: boolean;
  legacy?: boolean; leaderGuard?: boolean; support?: boolean; tradeRisk?: boolean;
  verticalDeployment?: boolean; openingRoutes?: boolean; preservation?: boolean; battery?: boolean; fire?: boolean; exchange?: boolean };

function landingCost(s: GameState, actor: Unit, to: HexCoord, options: PositionOptions, gain = 0) {
  const cost = sandCost(s, actor, to);
  if (!cost || options.sand === false) return cost;
  const risk = positionRisk(s, actor.player, actor, to);
  const exposed = risk.attackers > 0;
  const deadline = s.turn === MAX_TURNS;
  const delay = deadline ? 0 : Math.min(1, cost) * 0.45;
  const danger = exposed ? Math.min(1, risk.lethal + risk.threat / Math.max(1, actor.hp)) : 0;
  return (delay + cost * danger) * (gain > 0 ? 0.4 : 1);
}

// Реальный путь одного шага из предполагаемой позиции. Не считаем
// точку безопасной, если её простреливает второй стрелок.
export function retreatValue(s: GameState, actor: Unit) {
  const board = boardWith(s, actor);
  const foes = board.units.filter(u => live(u) && u.player !== actor.player && !u.activated);
  if (!foes.length) return 0;
  const nearest = (hex: HexCoord) => Math.min(...foes.map(u => hexDistance(u.position, hex)));
  const guns = foes.filter(u => u.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction));
  const visible = (hex: HexCoord) => guns.some(g => {
    const target = { ...actor, position: hex };
    const view = canSeeInState(boardWith(board, target), g, target);
    return view.visible && !view.hidden;
  });
  const guarded = screen(board, actor, actor.position);
  const risk = positionRisk(board, actor.player, actor, actor.position);
  if (nearest(actor.position) > 7 && !risk.attackers && !visible(actor.position)) return 0;
  let value = guarded + (guns.length && !visible(actor.position) ? 1.5 : 0);
  if (actor.canStep === false || !risk.attackers) return value;
  const p = movementProfile(board, actor);
  const cells = reachableAnchors(actor.position,
    effectiveMovement(actor, board.terrain.get(hexKey(actor.position))), p.step, p.isAnchor, p.canPass, p.canStop);
  const exits = cells.filter(h => nearest(h) >= nearest(actor.position) &&
    !footprintHazardContacts(board, actor, h).length)
    .sort((a, b) => nearest(b) - nearest(a)).slice(0, 5);
  const escape = exits.some(h => {
    const next = positionRisk(board, actor.player, actor, h);
    return next.lethal <= risk.lethal && next.threat < risk.threat &&
      (!visible(h) || next.threat <= risk.threat * 0.5);
  });
  value -= escape ? 0 : 2.5;
  return value - (guarded ? 0 : Math.min(3, risk.attackers * 1.5));
}

// Вторая позиция оценивается после сближения ближайших противников.
// Стрелки с доступной целью сохраняют дистанцию.
export function approachForecast(s: GameState, actor: Unit, options: PositionOptions = {}) {
  let board = boardWith(s, actor);
  const gap = (u: Unit) => hexDistance(u.position, actor.position);
  const enemies = s.units.filter(u => live(u) && u.player !== actor.player && u.canStep !== false &&
    !u.activated && u.attackTiles.some(t => !t.reaction && (t.kind === 'meleeAttack' || t.kind === 'rangedAttack')))
    .sort((a, b) => gap(a) - gap(b)).slice(0, 2);
  for (const foe of enemies) {
    const reach = Math.max(1, ...foe.attackTiles.filter(t => t.kind === 'rangedAttack' && !t.reaction).map(t => t.range));
    if (gap(foe) <= reach) continue;
    const profile = movementProfile(board, foe);
    const range = effectiveMovement(foe, board.terrain.get(hexKey(foe.position)));
    const cells = reachableAnchors(foe.position, range, profile.step, profile.isAnchor, profile.canPass, profile.canStop);
    let next = foe.position;
    let best = gap(foe) - reach;
    for (const cell of cells) {
      const cost = Math.abs(hexDistance(cell, actor.position) - reach) + landingCost(board, foe, cell, options) +
        (board.terrain.get(hexKey(cell))?.type === 'flame' ? 3 : 0);
      if (cost < best) { next = cell; best = cost; }
    }
    board = boardWith(board, { ...foe, position: next });
  }
  return board;
}

function screen(s: GameState, actor: Unit, hex: HexCoord) {
  const near = s.units.filter(u => u.id !== actor.id && u.player === actor.player && live(u) &&
    hexDistance(hex, u.position) <= 3 && u.attackTiles.some(t => t.kind === 'meleeAttack'));
  const front = s.deploymentZones.find(z => z.player && z.player !== actor.player)?.hexsons;
  if (!front?.length) return near.length ? 1 : 0;
  return near.some(u => distance(u.position, front) < distance(hex, front)) ? 1 : 0;
}

const prisonerScenario = (s: GameState) => s.scenario === 'rescue' || s.scenario === 'exodus';
const carrying = (s: GameState, u: Unit) => s.scenarioMarkers.some(m => m.carrierUnitId === u.id);

export function deliveryGain(s: GameState, from: Unit, to: Unit) {
  const home = prisonerScenario(s);
  if (!home && s.scenario !== 'cursedArtifact') return 0;
  const zone = s.deploymentZones.find(z => z.player && (z.player === from.player) === home);
  if (!zone?.hexsons.length) return 0;
  return distance(from.position, zone.hexsons) - distance(to.position, zone.hexsons);
}

export function relayGain(s: GameState, from: Unit, to: Unit) {
  if (!live(to) || to.id === from.id || to.player !== from.player || carrying(s, to) ||
    !to.attackTiles.some(t => t.kind === 'takeItem' || /ТЕЛЕКИНЕЗ/i.test(t.name))) return -Infinity;
  const exposure = (u: Unit) => {
    const risk = positionRisk(s, u.player, u, u.position);
    return risk.lethal * 9 + Math.min(4, risk.threat * 0.6);
  };
  return deliveryGain(s, from, to) * 2 + exposure(from) - exposure(to) +
    (!to.activated && to.canStep !== false ? 1 : 0) - 1;
}

export function relayPriority(s: GameState, actor: Unit, range: number) {
  if (!carrying(s, actor)) return 2;
  const best = Math.max(0, ...s.units.filter(u => live(u) && u.player === actor.player &&
    unitDistance(actor, u, s.hexsonCenters) <= range).map(u => relayGain(s, actor, u)));
  return best >= 2 ? 10 + Math.min(8, best) : -4;
}

// Сравниваем окончание хода с текущей позицией, а не с нулевой угрозой.
// Противник на следующем ходу снова может активировать уже ходивших бойцов.
export function closingExposure(s: GameState, actor: Unit) {
  if (s.turn >= MAX_TURNS || s.units.some(u => live(u) && u.player === actor.player &&
    u.id !== actor.id && !u.activated)) return null;
  const chance = 1 - initiativeChance(s, actor.player);
  const next = { ...s, turn: s.turn + 1, activation: null,
    units: s.units.map(u => u.player !== actor.player ? { ...u, activated: false } : u) };
  const risk = (hex: HexCoord) => {
    const r = positionRisk(next, actor.player, actor, hex);
    return chance * (r.lethal * (actor.isLeader || carrying(s, actor) ? 10 : 5) +
      Math.min(4, r.threat * 0.6) + Math.min(2, Math.max(0, r.attackers - 1)));
  };
  const current = risk(actor.position);
  return (hex: HexCoord) => current - risk(hex);
}

export function richardExit(exit: number, trade: number, turn: number) {
  if (trade > 0) return Math.max(0, exit) * 0.25;
  if (trade < 0) return Math.min(0, exit) * 0.25;
  return turn === MAX_TURNS ? 0 : Math.max(-1.5, Math.min(1.5, exit * 0.45));
}

// После перемещения сравниваем ветви «ответ противника → удар союзника».
// Урон и вероятность добивания считаем по текущему запасу здоровья каждой цели.
export function exchangeForecast(s: GameState, actor: Unit, hex: HexCoord) {
  const moved = { ...actor, position: hex };
  const board = boardWith(s, moved);
  const ready = board.units.filter(u => live(u) && u.id !== actor.id && !u.activated);
  const weighted = actor.faction === 'keld' || actor.faction === 'galiath' ||
    (actor.faction === 'castilla' && actor.points >= 35);
  const replies = ready.filter(u => u.player !== actor.player).map(enemy => {
    const law = replyLaw(board, enemy, moved);
    if (weighted) return { enemy, risk: exchangeValue(actor, law, actor.isLeader ? leaderSwing(s) : 0) };
    const hit = forecast(law, actor.hp);
    return { enemy, risk: hit.dealt + hit.kill * (actor.isLeader ? 6 : 2) };
  }).filter(x => x.risk > 0).sort((a, b) => b.risk - a.risk).slice(0, 2);
  if (!replies.length) return 0;
  let worst = 0;
  for (const { enemy, risk } of replies) {
    // После перемещения противника исходная линия огня не гарантирована,
    // поэтому снижаем вес прикрытия.
    const direct = enemy.attackTiles.some(a => !a.reaction && !a.requiresRunAction &&
      (a.kind === 'meleeAttack' || a.kind === 'rangedAttack') &&
      a.range >= unitDistance(enemy, moved, s.hexsonCenters));
    let cover = 0;
    for (const ally of ready) {
      if (ally.player !== actor.player) continue;
      const law = replyLaw(board, ally, enemy);
      if (weighted) {
        cover = Math.max(cover, exchangeValue(enemy, law, enemy.isLeader ? leaderSwing(s) : 0));
        continue;
      }
      const hit = forecast(law, enemy.hp);
      cover = Math.max(cover, hit.dealt + hit.kill * (enemy.isLeader ? 5 : 2));
    }
    worst = Math.max(worst, risk - Math.min(risk * 0.6, cover * (direct ? 0.5 : 0.2)));
  }
  return -Math.min(weighted ? 6 : 4, worst * 0.65);
}

export function batteryValue(s: GameState, actor: Unit, hex: HexCoord, targets: HexCoord[]) {
  if (actor.faction !== 'castilla' && actor.faction !== 'priory_of_hope' &&
      actor.faction !== 'engeln' && actor.faction !== 'broomgar_horde') return 0;
  const moved = { ...actor, position: hex };
  const board = boardWith(s, moved);
  const enemies = board.units.filter(u => live(u) && u.player !== actor.player);
  const guns = (u: Unit) => u.attackTiles.filter(a => a.kind === 'rangedAttack' &&
    !a.reaction && !(a.oneShot && u.stateMarkers.includes('discharged')));
  const allies = board.units.filter(u => live(u) && u.player === actor.player && u.id !== actor.id);
  const canFire = (u: Unit, e: Unit) => guns(u).some(a => a.range >= attackDistance(u, e, s.hexsonCenters, 'ranged')) &&
    canSeeInState(board, u, e).visible;
  const pressure = targets.length && distance(hex, targets) < distance(actor.position, targets);
  if (guns(actor).length) {
    const shots = enemies.filter(e => canFire(moved, e));
    const danger = enemies.some(e => !e.activated && unitDistance(e, moved, s.hexsonCenters) <= 2 &&
      e.attackTiles.some(a => a.kind === 'meleeAttack'));
    const support = allies.some(u => unitDistance(u, moved, s.hexsonCenters) <= 3 &&
      u.attackTiles.some(a => a.kind === 'meleeAttack'));
    const costly = actor.faction === 'castilla' && (actor.points >= 35 || guns(actor).some(a => a.range >= 4));
    let safety = 0;
    if (costly) {
      const risk = positionRisk(board, actor.player, moved, hex);
      safety = (support && shots.length ? 1 : 0) - (support ? 0.6 : 1) *
        (risk.lethal * 5 + Math.min(3, risk.threat / Math.max(1, actor.hp) * 2));
    }
    const lane = shots.some(e => e.isLeader || carrying(s, e)) ? 2 : shots.length ? 1 : 0;
    if (actor.faction !== 'priory_of_hope') {
      const exposed = enemies.filter(e => !e.activated && canFire(e, moved)).length;
      const lostShot = !shots.length && enemies.some(e => guns(actor).some(a =>
        a.range >= unitDistance(actor, e, s.hexsonCenters)) && canSeeInState(s, actor, e).visible);
      return safety + lane + (lane === 2 ? 1 : 0) - (danger && !support ? 3 : 0)
        - Math.min(3, Math.max(0, exposed - 1) * 2) - (lostShot && !pressure && !danger ? 2 : 0)
        + (pressure && (!shots.length || s.turn >= 4) ? 1 : 0);
    }
    return lane - (danger && !support ? 2 : 0) + (pressure && (!shots.length || s.turn >= 4) ? 1 : 0);
  }
  if (!actor.attackTiles.some(a => a.kind === 'meleeAttack')) return 0;
  for (const gun of allies.filter(u => guns(u).length && unitDistance(u, moved, s.hexsonCenters) <= 3)) {
    if (enemies.some(e => !e.activated && hexDistance(gun.position, e.position) <= 6 &&
        hexDistance(gun.position, hex) + hexDistance(hex, e.position) === hexDistance(gun.position, e.position) &&
        (gun.activated || !canSeeInState(s, gun, e).visible || canFire(gun, e)))) {
      if (actor.faction !== 'castilla') return 1.5;
      const risk = positionRisk(board, actor.player, moved, hex);
      return (gun.points >= 35 ? 3 : 1.5) * (1 - risk.lethal) - risk.lethal * 2;
    }
  }
  return pressure && s.turn >= 3 ? 0.7 : 0;
}

export function fireExposure(s: GameState, actor: Unit, hex: HexCoord, gain: number) {
  const touches = (pos: HexCoord) => crossesFlame(s, actor, pos);
  if (!touches(hex) || flightLevel(actor) > 0 || actor.damageImmunities?.includes('fire') ||
      (s.activation?.unitId === actor.id && s.activation.hazardsTriggered?.includes('flame'))) return 0;
  const moved = { ...actor, position: hex };
  const profile = movementProfile(boardWith(s, moved), moved);
  const trapped = actor.canStep === false || !reachableAnchors(hex, effectiveMovement(moved, s.terrain.get(hexKey(hex))),
    profile.step, profile.isAnchor, profile.canPass, profile.canStop).some(h => !touches(h));
  const cost = fireCost(s, actor, hex);
  const lingering = MAX_TURNS > s.turn && (trapped || actor.stateMarkers.includes('burning'));
  const protectedUnit = actor.abilities?.some(a => /ЗАЩИТА ОТ ОГНЯ/i.test(a.name));
  return -(1 + cost + (actor.hp <= 2 ? 3 : 0) + (lingering ? 2 + cost : 0)) *
    (protectedUnit ? 0.6 : 1) * fireDiscount(actor, gain);
}

// Даже на последнем ходу остаётся немедленная атака местности.
function fireDiscount(actor: Unit, trade: number) {
  const cap = actor.hp <= 2 || actor.isLeader ? 0.35 : 0.65;
  return 1 - Math.min(cap, Math.max(0, trade) / 8);
}

// Сравниваем позиции внутри одного решения. Поддержка должна доставать
// до того же противника, а не просто находиться поблизости.
export function formationValue(s: GameState, actor: Unit, hex: HexCoord, trade: number, options: PositionOptions = {}) {
  const legion = actor.faction === 'krigmark';
  const abyss = actor.faction === 'chasm';
  const revised = abyss && !options.legacy;
  const priority = actor.isLeader || actor.scenarioRole === 'firstTarget' || actor.scenarioRole === 'secondTarget';
  const attack = s.attacker === actor.player && s.turn <= 3;
  if (!legion && !abyss && !attack) return 0;
  const enemies = s.units.filter(u => live(u) && u.player !== actor.player);
  const target = enemies.reduce<Unit | undefined>((best, e) =>
    !best || hexDistance(e.position, hex) < hexDistance(best.position, hex) ? e : best, undefined);
  if (!target || hexDistance(target.position, hex) > 8) return 0;
  const moved = { ...actor, position: hex };
  const board = boardWith(s, moved);
  const allies = s.units.filter(u => live(u) && u.player === actor.player && u.id !== actor.id);
  const risk = positionRisk(board, actor.player, moved, hex);
  const covered = allies.some(u => !u.activated && u.attackTiles.some(a => !a.reaction &&
    (a.kind === 'rangedAttack' || a.kind === 'meleeAttack') &&
    a.range >= unitDistance(u, target, s.hexsonCenters) &&
    (a.kind === 'meleeAttack' || canSeeInState(board, u, target).visible)));
  const escorts = allies.filter(u => hexDistance(u.position, hex) <= 3 &&
    u.attackTiles.some(a => a.kind === 'meleeAttack'));
  const protectedSide = escorts.some(u => hexDistance(u.position, target.position) < hexDistance(hex, target.position));
  let value = 0;
  if (abyss && trade <= 0) {
    // Машине нужен сектор огня за прикрытием. Пехота закрывает подход
    // к машине со стороны ближайшей угрозы.
    if (actor.defenseArcs) {
      const shot = actor.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction &&
        t.range >= unitDistance(moved, target, s.hexsonCenters)) && canSeeInState(board, moved, target).visible;
      if (shot && protectedSide) value += 2;
      if (!protectedSide && !covered) value -= Math.min(4, risk.threat + risk.lethal * 3);
    } else if (!actor.isLeader && actor.attackTiles.some(t => t.kind === 'meleeAttack') &&
      allies.some(u => u.defenseArcs && hexDistance(hex, u.position) <= 2 &&
        hexDistance(hex, target.position) < hexDistance(u.position, target.position))) {
      value += 2 * (1 - risk.lethal);
    }
  }
  if (options.leaderGuard !== false && (legion || abyss) && priority && risk.attackers && trade <= 0 && !protectedSide) {
    value -= Math.min(4, risk.lethal * 4 + Math.max(0, risk.attackers - 1));
  }
  if (priority && (abyss || legion) && (!revised || options.leaderGuard !== false)) {
    const exposure = risk.lethal * 8 + Math.min(4, risk.threat / Math.max(1, actor.hp) * 4);
    // Для Бездны избегаем двойного штрафа за одиночную слабую атаку.
    value -= exposure * (trade > 0 ? 0.45 : 1) *
      (revised && risk.attackers < 2 && risk.lethal < 0.25 ? 0.25 : 1);
    if (risk.attackers && protectedSide) value += 1.5;
  }
  if (trade <= 0 && (attack || abyss) && risk.attackers) {
    const advance = hexDistance(target.position, actor.position) - hexDistance(target.position, hex);
    const support = actor.attackTiles.some(a => a.kind === 'healWounds' || a.kind === 'rangedAttack');
    if (!revised || options.support !== false) {
      if (revised) {
        if (advance > 0 && !covered && !escorts.length && support && risk.lethal >= 0.3) value -= 1.5;
        if (covered && advance > 0 && target.isLeader && risk.lethal < 0.2) value += 1;
      } else {
        if (advance > 0 && !covered && !escorts.length) value -= support ? 2 : 1;
        if (covered && advance > 0 && risk.lethal < 0.35) value += 1;
        if (support && protectedSide) value += 0.8;
      }
    }
    if (abyss && !priority && (!revised || (options.tradeRisk !== false && !target.isLeader &&
        !carrying(s, target) && !covered && risk.lethal >= 0.25))) {
      // Не отдаём дорогую миниатюру за возможность атаковать дешёвую.
      const cost = Math.max(0, actor.points - target.points) / Math.max(1, actor.points);
      value -= 4 * cost * risk.lethal;
    }
  }
  if ((!revised || (options.leaderGuard !== false && risk.lethal < 0.4)) &&
      (abyss || legion) && !priority && actor.attackTiles.some(a => a.kind === 'meleeAttack')) {
    const leader = allies.find(u => u.isLeader);
    if (leader && hexDistance(hex, leader.position) <= 2 && enemies.some(e => !e.activated &&
      hexDistance(e.position, leader.position) <= 6 &&
      hexDistance(e.position, hex) + hexDistance(hex, leader.position) === hexDistance(e.position, leader.position)))
      value += 1.8;
  }
  return value;
}

// Два альтернативных ответа из одной позиции. Противник может оспорить
// ближайшую цель или обойти прикрытие, не проходя сквозь занятые клетки.
export function enemyReplies(s: GameState, actor: Unit, targets: HexCoord[], alternatives = true) {
  const close = (u: Unit) => hexDistance(u.position, actor.position);
  const ready = s.units.filter(u => live(u) && !u.activated && u.player !== actor.player);
  const nearest = ready.filter(u => u.canStep !== false && close(u) <= 9)
    .sort((a, b) => close(a) - close(b)).slice(0, 3);
  const goal = targets.slice().sort((a, b) =>
    hexDistance(a, actor.position) - hexDistance(b, actor.position))[0];
  let capture: Unit | undefined, flank: Unit | undefined;
  let progress = 0, angle = 0;
  for (const foe of nearest) {
    const profile = movementProfile(s, foe);
    const cells = reachableAnchors(foe.position, effectiveMovement(foe, s.terrain.get(hexKey(foe.position))),
      profile.step, profile.isAnchor, profile.canPass, profile.canStop);
    const gun = foe.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction);
    const blocked = gun && !canSeeInState(s, foe, actor).visible;
    for (const h of cells) {
      if (s.terrain.get(hexKey(h))?.type === 'flame') continue;
      const moved = { ...foe, position: h };
      if (goal) {
        const d = hexDistance(h, goal);
        const gain = hexDistance(foe.position, goal) - d - d * 0.5;
        if (gain > progress) { progress = gain; capture = moved; }
      }
      const cross = Math.abs((h.q - actor.position.q) * (foe.position.r - actor.position.r) -
        (h.r - actor.position.r) * (foe.position.q - actor.position.q));
      if (!cross || close(moved) > close(foe)) continue;
      const gain = close(foe) - close(moved) + Math.min(2, cross / Math.max(1, close(foe))) +
        (blocked && canSeeInState(boardWith(s, moved), moved, actor).visible ? 3 : 0);
      if (gain > angle) { angle = gain; flank = moved; }
    }
  }
  const guns = ready.filter(u => u.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction));
  return (hex: HexCoord) => {
    const moved = { ...actor, position: hex };
    // У одного бойца манёвр и захват конкурируют с прямой атакой.
    const weight = (foe: Unit, gain: number) => {
      if (!alternatives) return 1;
      const direct = ready.find(u => u.id === foe.id)!;
      const shots = direct.attackTiles.filter(a => !a.reaction &&
        (a.kind === 'rangedAttack' || a.kind === 'meleeAttack'));
      const choices = [moved, ...s.units.filter(u => u.id !== actor.id && live(u) && u.player === actor.player)];
      const attacks = choices.filter(t => shots.some(a => a.range >= unitDistance(direct, t, s.hexsonCenters) &&
        (a.kind === 'meleeAttack' || canSeeInState(boardWith(s, moved), direct, t).visible)));
      const competing = (capture?.id === flank?.id && capture?.id === foe.id) ? Math.min(angle, progress) : 0;
      return gain / (gain + 1 + competing + Math.min(3, attacks.length) * 2);
    };
    let penalty = 0;
    if (capture && goal && hexDistance(capture.position, goal) <= 1 && hexDistance(hex, goal) <= 1) {
      penalty += weight(capture, progress) * (hexDistance(hex, goal) === 0 ? 1.5 : 0.5);
    }
    if (flank && hexKey(flank.position) !== hexKey(hex)) {
      const via = boardWith(boardWith(s, moved), flank);
      const threat = positionRisk(via, actor.player, moved, hex);
      const direct = positionRisk(s, actor.player, moved, hex);
      penalty -= weight(flank, angle) * Math.min(3, Math.max(0, threat.threat - direct.threat) * 0.5);
    }
    if (guns.length > 1) {
      const board = boardWith(s, moved);
      const shooters = guns.filter(u => u.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction &&
        a.range >= unitDistance(u, moved, s.hexsonCenters)) && canSeeInState(board, u, moved).visible);
      const focus = shooters.reduce((sum, gun) => {
        if (!alternatives) return sum + 1;
        const others = board.units.filter(u => live(u) && u.id !== actor.id && u.player === actor.player &&
          (u.isLeader || u.hp <= actor.hp) && gun.attackTiles.some(a => a.kind === 'rangedAttack' &&
            !a.reaction && a.range >= unitDistance(gun, u, s.hexsonCenters)) && canSeeInState(board, gun, u).visible);
        return sum + 1 / (1 + others.length * (actor.isLeader ? 0.2 : 0.5));
      }, 0);
      penalty -= Math.min(4, Math.max(0, focus - 1) * (actor.isLeader ? 2 : 1));
    }
    return penalty;
  };
}

// Изменение счёта при гибели своего лидера, включая очки соперника.
export const leaderSwing = (s: GameState) => ({
  meetingEngagement: 4, lostRelic: 1, bloodAndFlame: 3, cursedArtifact: 2,
  exodus: 2, embraceOfDeath: 2, etherealMaelstrom: 3, etherWells: 2,
} as Partial<Record<GameState['scenario'], number>>)[s.scenario] ?? 0;

// Лидер ценен и без прямых ПО, пока может поддержать отряд.
export function commandValue(s: GameState, actor: Unit) {
  if (!actor.isLeader) return 0;
  const allies = s.units.filter(u => u.id !== actor.id && live(u) && u.player === actor.player);
  const recipients = allies.filter(u => !u.activated && unitDistance(actor, u, s.hexsonCenters) <= 4);
  const support = actor.attackTiles.some(t => !t.reaction && (t.kind === 'special' || t.kind === 'healWounds'));
  const remaining = Math.max(0, MAX_TURNS - s.turn);
  return 0.45 + Math.min(1, actor.points / 90) * Math.min(1, remaining / 2) +
    (support ? Math.min(0.9, recipients.length * 0.3) : 0) + (allies.length >= 3 && remaining ? 0.35 : 0);
}

function commandExposure(s: GameState, actor: Unit, hex: HexCoord) {
  const stakes = actor.isLeader ? leaderSwing(s) + commandValue(s, actor) : 0;
  if (!stakes) return 0;
  const risk = positionRisk(s, actor.player, actor, hex);
  const fraction = Math.min(1, risk.threat / Math.max(1, actor.hp));
  return stakes * (risk.lethal * 3 + fraction * (risk.attackers > 1 ? 1.4 : 0.65));
}

export function swampRisk(s: GameState, actor: Unit, path: HexCoord[]) {
  if (flightLevel(actor) > 0 || !path.some(h => footprintHazardContacts(s, actor, h).some(c => c.terrain.type === 'swamp'))) return 0;
  return swampPoisonChance(actor) * ((actor.isLeader || carrying(s, actor) ? 4 : 2) + (actor.hp <= 2 ? 2 : 0));
}

function transitValue(s: GameState, actor: Unit, hex: HexCoord, options: PositionOptions, gain: number) {
  let value = -landingCost(s, actor, hex, options, gain);
  const moved = { ...actor, position: hex };
  if (options.retreat !== false && richard(actor)) {
    const exit = retreatValue(s, moved);
    value += options.holdPoints === false ? exit : richardExit(exit, gain, s.turn);
  }
  const carrier = carrying(s, actor);
  if (carrier || richard(actor)) {
    const risk = positionRisk(s, actor.player, actor, hex);
    value -= Math.min(5, risk.threat * 0.45) + 6 * risk.lethal;
    if (carrier) {
      const delivery = deliveryGain(s, actor, moved);
      value += delivery * (s.turn >= MAX_TURNS - 1 ? 2 : 1);
      if (prisonerScenario(s)) {
        const home = s.deploymentZones.find(z => z.player === actor.player)?.hexsons;
        if (home?.length && distance(hex, home) === 0) value += 5;
        value += Math.min(3, delivery) * (1 - risk.lethal) * (s.scenario === 'exodus' ? 2 : 1);
      }
    }
    if (risk.threat > 0) value += screen(s, actor, hex) * 1.5;
  } else if (actor.attackTiles.some(t => t.kind === 'meleeAttack')) {
    for (const ally of s.units) {
      if (!live(ally) || ally.player !== actor.player || (!carrying(s, ally) && !richard(ally))) continue;
      const gap = hexDistance(hex, ally.position);
      if (gap < 1 || gap > 3) continue;
      if (s.units.some(e => e.player !== actor.player && live(e) &&
        hexDistance(e.position, ally.position) <= 7 && hexDistance(e.position, hex) < hexDistance(e.position, ally.position))) {
        value += gap === 2 ? 2 : 1;
        break;
      }
    }
  }
  return value;
}

// Направление задают центры зон, в том числе при диагональной расстановке.
export function frontAxis(state: GameState, player: PlayerId) {
  const center = (own: boolean) => {
    const cells = state.deploymentZones.find(z => z.player && (z.player === player) === own)?.hexsons;
    if (!cells?.length) return null;
    return cells.reduce((v, h) => ({ q: v.q + h.q / cells.length, r: v.r + h.r / cells.length }), { q: 0, r: 0 });
  };
  const home = center(true), foe = center(false);
  if (!home || !foe) return () => 0;
  // Скалярное произведение в аксиальных координатах, затем поперечная ось.
  const q = foe.q - home.q, r = foe.r - home.r;
  return (a: HexCoord, b: HexCoord) => {
    const x = b.q - a.q, y = b.r - a.r;
    const forward = (2 * q + r) * x + (2 * r + q) * y;
    return Math.abs(forward) > 1e-8 ? forward : q * y - r * x;
  };
}

// Два шага с прогнозом ответа противника.
export function openingValue(state: GameState, start: Unit, targets: HexCoord[], options: PositionOptions = {}) {
  if (!targets.length || start.canStep === false || start.isItem) return 0;
  let actor = start;
  let board = boardWith(state, start);
  let hold: GameState | undefined;
  const initial = start.isLeader ? leaderDanger(board, start)?.kill ?? 0 : 0;
  let value = -8 * initial;
  if (richard(start)) {
    if (options.retreat !== false) value += retreatValue(board, start) * (options.holdPoints === false ? 1 : 0.4);
    const front = state.deploymentZones.find(z => z.player && z.player !== start.player)?.hexsons;
    const home = state.deploymentZones.find(z => z.player === start.player)?.hexsons;
    if (front?.length && home?.length) {
      const depth = distance(start.position, front) - Math.min(...home.map(h => distance(h, front)));
      value += Math.min(1.5, depth * 0.45) + screen(state, start, start.position);
    }
  }
  for (let turn = 0; turn < 2; turn++) {
    const profile = movementProfile(board, actor);
    const range = effectiveMovement(actor, state.terrain.get(hexKey(actor.position)));
    const from = distance(actor.position, targets);
    const reachable = reachableAnchors(actor.position, range, profile.step,
      profile.isAnchor, profile.canPass, profile.canStop);
    const shortlist = [actor.position, ...reachable].map(hex => ({
      hex, gain: from - distance(hex, targets) - landingCost(board, actor, hex, options) -
        3 * footprintHazardContacts(board, actor, hex).filter(c => c.terrain.type !== 'quicksand').length,
    }));
    const useRoutes = actor.faction === 'castilla' && options.openingRoutes !== false;
    const west = state.deploymentZones.find(z => z.player === actor.player)?.id === 'west';
    const direction = useRoutes ? (west ? 1 : -1) : 0;
    shortlist.sort((a, b) => b.gain - a.gain ||
      direction * (b.hex.q - a.hex.q || b.hex.r - a.hex.r));
    if (turn === 0 && useRoutes) {
      const exits = shortlist.filter(h => h.gain > 0);
      if (exits.length < 2) value -= actor.isLeader ? 0.5 : 1.5;
      if (actor.isLeader && !richard(actor)) value += screen(board, actor, actor.position);
    }
    let next = actor.position;
    let best = -Infinity;
    // Если все три прямых выхода под огнём, проверяем ещё два обхода.
    // Боковое смещение измеряем относительно оси зон, а не номера игрока.
    const candidates = shortlist.slice(0, 3);
    if (options.openingRoutes !== false && shortlist.length > 3 && candidates.every(c =>
      positionRisk(board, actor.player, actor, c.hex).lethal >= 0.25)) {
      const order = frontAxis(state, actor.player);
      const exits = shortlist.slice(3).filter(c => c.gain >= -1);
      exits.sort((a, b) => b.gain - a.gain || order(a.hex, b.hex));
      candidates.push(...exits.slice(0, 2));
    }
    for (const { hex, gain } of candidates) {
      const risk = positionRisk(board, actor.player, actor, hex);
      // Оцениваем один и тот же второй шаг при удержании и при сближении.
      // Если противник занял клетку, она исключена профилем движения.
      const cost = (r: typeof risk) => r.lethal * (actor.isLeader ? 9 : 4) + Math.min(3, r.threat * 0.35);
      const waiting = hold ? positionRisk(hold, actor.player, actor, hex) : risk;
      const penalty = hold ? 0.5 * Math.max(cost(risk), cost(waiting)) +
        0.3 * cost(risk) + 0.2 * cost(waiting) : cost(risk);
      const utility = gain * (actor.isLeader ? 0.35 : 0.65) - penalty;
      if (utility > best) { best = utility; next = hex; }
    }
    value += best * (turn === 0 ? 1 : 0.65);
    actor = { ...actor, position: next };
    if (turn === 0) {
      if (options.replies !== false) hold = boardWith(board, actor);
      board = approachForecast(board, actor, options);
      if (actor.isLeader) {
        const close = leaderDanger(board, actor)?.kill ?? 0;
        const wait = hold ? leaderDanger(hold, actor)?.kill ?? 0 : close;
        value -= (richard(actor) ? 9 : 6) * (0.7 * Math.max(close, wait) + 0.3 * close);
      }
    }
  }
  return Math.max(-6, Math.min(4, value));
}

const margin = (s: GameState, player: PlayerId) => {
  const score = scoreForecast(s).next;
  return score[player] - score[player === 'player1' ? 'player2' : 'player1'];
};

// Считаем ПО при успешном захвате и при гибели бойца на точке.
export function objectiveTrade(s: GameState, unit: Unit, hex: HexCoord) {
  const player = unit.player;
  const before = margin(s, player);
  const moved = { ...unit, position: hex };
  const board = { ...s, units: s.units.map(u => u.id === unit.id ? moved : u) };
  const after = margin(board, player);
  const delta = after - before;
  if (!delta) return 0;
  const urgent = s.turn === MAX_TURNS;
  if (delta < 0) return Math.max(-16, delta * (urgent ? 6 : 3));
  const risk = positionRisk(s, player, moved, hex).lethal;
  const foe = player === 'player1' ? 'player2' : 'player1';
  const lost = margin({ ...board,
    units: board.units.map(u => u === moved ? { ...u, dead: true, hp: 0 } : u),
    stats: { ...s.stats, [foe]: { ...s.stats[foe], lossesPoints: s.stats[foe].lossesPoints + unit.points },
      [player]: { ...s.stats[player], leaderAlive: s.stats[player].leaderAlive && !unit.isLeader } },
  }, player);
  const expected = (1 - risk) * delta + risk * (lost - before);
  const reversal = before <= 0 && after > 0 ? 6 : before < 0 && after === 0 ? 3 : 0;
  return Math.max(-10, Math.min(20, expected * (urgent ? 5 : 2) +
    reversal * (1 - risk) + (urgent && before < 0 ? delta * (1 - risk) : 0)));
}

// Оцениваем прирост угрозы относительно исходной позиции. Уход из опасной
// клетки остаётся выгодным даже тогда, когда безопасных маршрутов нет.
export function preservationValue(s: GameState, actor: Unit, hex: HexCoord, lead: number, gain: number) {
  const critical = actor.isLeader || carrying(s, actor);
  // Сохранение фигур не должно задерживать продвижение основной группы.
  // Дополнительная осторожность для рядовых нужна лишь у конца партии.
  if (!critical && (s.turn < MAX_TURNS - 1 || gain > 0)) return 0;
  if ((!critical && lead <= 0) || (gain > 0 && s.turn === MAX_TURNS)) return 0;
  const danger = (u: Unit) => {
    const board = boardWith(s, u);
    const risk = positionRisk(board, u.player, u, u.position);
    const exposed = Math.min(1, risk.threat / Math.max(1, u.hp));
    const fatal = u.isLeader && risk.attackers >= 2
      ? Math.max(risk.lethal, leaderDanger(board, u)?.kill ?? 0) : risk.lethal;
    if (!critical && fatal < 0.25) return 0;
    const value = critical ? 8 : Math.min(5, 1 + u.points / 15);
    const isolated = risk.attackers && !screen(board, u, u.position);
    return fatal * value + exposed * (isolated ? 3 : 1);
  };
  const relief = danger(actor) - danger({ ...actor, position: hex });
  const urgency = gain > 0 ? 0.3 : 1;
  return Math.max(-6, Math.min(4, relief)) * urgency;
}

// На горизонтальной карте оцениваем путь по фактическим зонам.
// У стрелка важнее укрытие, у пехоты — свободный выход к цели.
export function horizontalOpening(s: GameState, actor: Unit, goals: HexCoord[]) {
  if (SCENARIO_LAYOUTS[s.scenario]?.zones !== 'leftRight' || actor.isItem) return 0;
  const front = s.deploymentZones.find(z => z.player && z.player !== actor.player)?.hexsons;
  if (!front?.length) return 0;
  const board = boardWith(s, actor);
  const ranged = actor.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction);
  const terrain = s.terrain.get(hexKey(actor.position))?.type;
  const sheltered = terrain === 'ruins' || terrain === 'etherCrystals';
  let value = sheltered && (ranged || actor.isLeader) ? 1.5 : 0;
  if (actor.canStep === false) return value;
  const route = movementProfile(board, actor);
  const reach = effectiveMovement(actor, s.terrain.get(hexKey(actor.position)));
  const targets = goals.length ? goals : front;
  const gap = distance(actor.position, targets);
  const exits = reachableAnchors(actor.position, reach, route.step, route.isAnchor,
    h => route.canPass(h) && !swampRisk(board, actor, [h]), route.canStop).filter(h => distance(h, targets) < gap &&
      !footprintHazardContacts(board, actor, h).length &&
      !unitInWhirlwind(board, { ...actor, position: h }));
  if (exits.length) {
    const progress = gap - Math.min(...exits.map(h => distance(h, targets)));
    value += Math.min(1.5, progress * 0.35) + Math.min(0.75, (exits.length - 1) * 0.15);
  }
  if (!exits.length && gap > 1) value -= ranged ? 0.6 : 1.8;
  if (actor.isLeader && screen(board, actor, actor.position)) value += 1;
  return value;
}

// Рассматриваем также ответ нескольких противников. Бонус за прикрытие
// начисляется только при угрозе, чтобы лидер не оставался в тылу без причины.
export function galiathExposure(s: GameState, actor: Unit) {
  if (!actor.isLeader || actor.faction !== 'galiath' || s.turn > 3) return 0;
  const board = boardWith(s, actor);
  const risk = positionRisk(board, actor.player, actor, actor.position);
  if (!risk.attackers) return 0;
  const lethal = risk.attackers > 1 ? Math.max(risk.lethal, leaderDanger(board, actor)?.kill ?? 0) : risk.lethal;
  const danger = Math.min(1, risk.threat / Math.max(1, actor.hp));
  return Math.min(9, lethal * 8 + danger * (screen(board, actor, actor.position) ? 1 : 3));
}

export function abyssDelivery(s: GameState, actor: Unit, hex: HexCoord) {
  if ((actor.faction !== 'chasm' && !prisonerScenario(s)) || !actor.attackTiles.some(a => a.kind === 'takeItem')) return 0;
  const wells = s.scenario === 'etherWells' && (actor.carriedCrystals ?? 0) > 0;
  const rescue = prisonerScenario(s) && !actor.isLeader && !carrying(s, actor);
  if (!wells && !rescue) return 0;
  const targets = s.scenarioMarkers.filter(m => wells ? m.isWell : m.kind === 'prisoner' && !m.carrierUnitId);
  if (!targets.length) return 0;
  const positions = targets.map(m => m.position);
  const progress = distance(actor.position, positions) - distance(hex, positions);
  const moved = { ...actor, position: hex };
  const ready = takeItemCandidates(boardWith(s, moved), moved).some(c =>
    c.kind === (wells ? 'well' : 'marker') && targets.some(m => m.id === c.targetId));
  if (rescue) {
    const risk = positionRisk(s, actor.player, actor, hex);
    const pickup = actor.attackTiles.find(t => t.kind === 'takeItem');
    const canPick = ready && actor.timeMarkers >= (pickup?.timeCost ?? 1);
    if (ready) return 6 + (canPick && risk.lethal < 0.3 ? 2 : 0);
    return Math.max(-3, Math.min(4, progress * 1.5)) * (1 - risk.lethal);
  }
  return ready ? 6 : Math.max(-3, Math.min(3, progress));
}

// Для вертикальных зон учитываем не только глубину, но и свободные
// выходы на разных флангах. Ось строится от своей зоны к чужой.
export function verticalOpening(s: GameState, actor: Unit, goals: HexCoord[]) {
  if (SCENARIO_LAYOUTS[s.scenario]?.zones !== 'topBottom' || actor.isItem || !goals.length) return 0;
  const board = boardWith(s, actor);
  const ahead = frontAxis(board, actor.player);
  const crowded = board.units.filter(u => live(u) && u.player === actor.player && u.id !== actor.id &&
    unitDistance(actor, u, s.hexsonCenters) <= 1 && ahead(actor.position, u.position) > 0).length;
  const ranged = actor.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction);
  const terrain = s.terrain.get(hexKey(actor.position));
  const cover = terrain?.type === 'ruins' || terrain?.type === 'etherCrystals';
  let score = (ranged || actor.isLeader) && cover ? 1.4 : 0;
  if (actor.canStep === false) return score;
  const route = movementProfile(board, actor);
  const gap = distance(actor.position, goals);
  const exits = reachableAnchors(actor.position, effectiveMovement(actor, terrain), route.step,
    route.isAnchor, route.canPass, route.canStop).filter(h => distance(h, goals) < gap &&
      !footprintHazardContacts(board, actor, h).length && !unitInWhirlwind(board, { ...actor, position: h }));
  if (!exits.length && gap > 1) score -= ranged ? 0.6 : 2;
  if (exits.length && crowded > 1) score -= Math.min(1.5, (crowded - 1) * 0.6);
  if (exits.some(a => exits.some(b => hexDistance(a, b) >= 3))) score += 0.5;
  return score;
}

const crystalPace = (u: Unit) => Math.max(1, u.movement * (u.size === 'big' || u.size === 'huge' ? 3 : 1));
const canDeposit = (u: Unit) => u.attackTiles.some(t => t.kind === 'takeItem');
const wellsOf = (s: GameState) => s.scenarioMarkers.filter(m => m.isWell).map(m => m.position);

// Получатель забирает груз сам. Строгое улучшение времени доставки
// исключает обмен туда и обратно между двумя соседними фигурами.
export function crystalRelay(s: GameState, receiver: Unit, donor: Unit) {
  if (s.scenario !== 'etherWells' || !live(donor) || !live(receiver) ||
      donor.player !== receiver.player || donor.id === receiver.id || !donor.carriedCrystals ||
      !canDeposit(receiver) || (receiver.carriedCrystals ?? 0) >= crystalCarryLimit(receiver)) return 0;
  const wells = wellsOf(s);
  if (!wells.length) return 0;
  const eta = (u: Unit) => Math.max(0, distance(u.position, wells) - 1) / crystalPace(u);
  if (canDeposit(donor) && (eta(receiver) + 0.35 >= eta(donor) ||
      takeItemCandidates(s, donor).some(c => c.kind === 'well'))) return 0;
  const danger = positionRisk(s, receiver.player, receiver, receiver.position);
  return danger.lethal > 0.55 ? 0 : 7 + Math.min(3, donor.carriedCrystals);
}

function crystalChoice(s: GameState, actor: Unit, choices: Choice[]) {
  if (s.scenario !== 'etherWells' || !canDeposit(actor)) return;
  const options = s.pendingTakeItem?.candidates ?? takeItemCandidates(s, actor);
  const value = (id: string) => {
    const candidate = options.find(c => c.id === id);
    if (candidate?.kind === 'well') return 20;
    if (candidate?.kind !== 'allyCrystals') return 0;
    const donor = s.units.find(u => u.id === candidate.targetId);
    return (donor && crystalRelay(s, actor, donor)) || -6;
  };
  if (!options.length) return;
  const best = Math.max(...options.map(c => value(c.id)));
  for (const choice of choices) {
    const cmd = choice.command;
    if (cmd.type === 'selectAction' && actor.attackTiles.some(t => t.kind === 'takeItem' && t.id === cmd.actionId)) {
      choice.score += best < 0 ? -12 : Math.min(8, best);
    }
    if (!s.pendingTakeItem || cmd.type !== 'promptOption') continue;
    const id = s.pendingTakeItem.selectedId;
    if (cmd.optionId === 'resolve' && id) choice.score += value(id) + 1;
    else if (cmd.optionId !== 'cancel') choice.score += value(cmd.optionId);
  }
}

// Выбираем исследователя по запасу места и расстоянию. Ближайший
// свободный боец прикрывает носителя, оставляя проход к колодцу.
export function crystalRoles(s: GameState, actor: Unit, hex: HexCoord) {
  if (s.scenario !== 'etherWells' || actor.isItem) return 0;
  const wells = wellsOf(s);
  if (!wells.length) return 0;
  const moved = { ...actor, position: hex };
  const board = boardWith(s, moved);
  if (actor.carriedCrystals && canDeposit(actor)) {
    if (takeItemCandidates(board, moved).some(c => c.kind === 'well')) return 6;
    if (s.turn >= MAX_TURNS) return 0;
    const progress = distance(actor.position, wells) - distance(hex, wells);
    if ((actor.faction !== 'chasm' && actor.faction !== 'engeln') || actor.canStep === false) return Math.max(-2, Math.min(2, progress));
    const route = movementProfile(board, moved);
    const reach = effectiveMovement(moved, s.terrain.get(hexKey(hex)));
    const options = reachableAnchors(hex, reach, route.step, route.isAnchor, route.canPass, route.canStop);
    const next = options.filter(h => !footprintHazardContacts(board, moved, h).length)
      .sort((a,b) => distance(a, wells) - distance(b, wells)).slice(0, 5);
    const canFinish = next.some(h => {
      const future = { ...moved, position: h };
      return takeItemCandidates(boardWith(board, future), future).some(c => c.kind === 'well');
    });
    const danger = positionRisk(board, actor.player, moved, hex);
    return (canFinish ? 4 : 0) - 5 * danger.lethal - (next.length ? 0 : 2);
  }
  const allies = s.units.filter(u => live(u) && u.player === actor.player);
  const carriers = allies.filter(u => u.carriedCrystals && u.id !== actor.id);
  if (carriers.length && canDeposit(actor)) {
    for (const candidate of takeItemCandidates(board, moved)) {
      if (candidate.kind !== 'allyCrystals') continue;
      const donor = carriers.find(u => u.id === candidate.targetId);
      if (donor && crystalRelay(board, moved, donor)) return 4;
    }
  }
  const collectors = allies.filter(u => !u.activated && canDeposit(u) &&
    (u.carriedCrystals ?? 0) < crystalCarryLimit(u) && u.attackTiles.some(t => t.kind === 'investigate'));
  for (const wind of s.whirlwinds) {
    if (!wind.etherCrystals) continue;
    const cost = (u: Unit) => hexDistance(u.position, wind.position) / crystalPace(u) +
      (u.isLeader ? 0.7 : 0) - 0.15 * Math.min(wind.etherCrystals, crystalCarryLimit(u));
    collectors.sort((a,b) => cost(a) - cost(b) || a.id.localeCompare(b.id));
    if (collectors[0]?.id === actor.id && cost(actor) < 3) {
      return Math.max(-2, Math.min(2, hexDistance(actor.position, wind.position) - hexDistance(hex, wind.position)));
    }
  }
  if (actor.isLeader || !actor.attackTiles.some(a => a.kind === 'meleeAttack')) return 0;
  const escort = (u: Unit) => {
    const near = unitDistance(moved, u, s.hexsonCenters);
    if (near > 2 || !s.units.some(e => live(e) && e.player !== u.player &&
        unitDistance(e, u, s.hexsonCenters) <= 5)) return 0;
    return distance(hex, wells) < distance(u.position, wells) && near <= 1 ? -1 : 1.5;
  };
  return carriers.length ? Math.max(...carriers.map(escort)) : 0;
}

export function protectGaliath(s: GameState, actor: Unit, hex: HexCoord) {
  if (actor.faction !== 'galiath' || actor.isLeader || actor.isItem || s.turn > 3) return 0;
  const leader = s.units.find(u => live(u) && u.player === actor.player && u.isLeader);
  if (!leader || Math.min(hexDistance(actor.position, leader.position), hexDistance(hex, leader.position)) > 5) return 0;
  const moved = { ...actor, position: hex };
  const board = boardWith(s, moved);
  const before = galiathExposure(s, leader);
  const after = galiathExposure(board, leader);
  if (after >= before) return Math.max(-4, before - after);
  const risk = positionRisk(board, actor.player, moved, hex);
  return Math.min(6, (before - after) * 1.4) * (1 - 0.7 * risk.lethal);
}

type Duty = { kind: 'capture' | 'escort' | 'intercept'; target: HexCoord };

// Нижняя граница числа активаций. В ход подбора оставляем время на
// «Взять предмет», поэтому обратный путь считаем со следующего хода.
export function extractionSlack(s: GameState, actor: Unit, pickup?: HexCoord) {
  const zone = s.deploymentZones.find(z => z.player === actor.player);
  if (!zone?.hexsons.length || s.scenario !== 'exodus') return 0;
  const pace = actor.canRun !== false && !actor.statuses.includes('rampage')
    ? actor.runMovement ?? actor.movement : actor.canStep === false ? 0 : actor.movement;
  const home = zone.hexsons.flatMap(c => [c, ...hexNeighbors(c)]);
  const trips = (d: number) => !d ? 0 : pace > 0 ? Math.ceil(d / pace) : MAX_TURNS + 1;
  const approach = pickup ? Math.max(1, trips(hexDistance(actor.position, pickup) - 1)) : 0;
  const back = pickup ? Math.min(...hexNeighbors(pickup).map(h => distance(h, home)))
    : distance(actor.position, home);
  return MAX_TURNS - s.turn + 1 - approach - trips(back);
}

function extractionMove(s: GameState, actor: Unit, to: HexCoord) {
  if (s.scenario !== 'exodus' || !s.scenarioMarkers.some(m =>
      m.kind === 'prisoner' && m.carrierUnitId === actor.id)) return 0;
  const moved = { ...actor, position: to };
  const slack = extractionSlack(s, moved) - 1;
  const risk = positionRisk(s, actor.player, actor, to);
  const gain = deliveryGain(s, actor, moved);
  const progress = Math.max(-3, Math.min(3, gain)) * (slack <= 0 ? 3 : 1);
  return progress - (slack < 0 && extractionSlack(s, actor) >= 0 ? 5 : 0) - 5 * risk.lethal;
}

// После передачи или гибели носителя назначения пересчитываются по состоянию поля.
export function prisonerDuties(s: GameState, player: PlayerId) {
  const duties = new Map<string, Duty>();
  if (!prisonerScenario(s)) return duties;
  const pool = s.units.filter(u => u.player === player && live(u) && !u.isLeader &&
    !u.activated && !carrying(s, u) && u.canStep !== false);
  const assign = (kind: Duty['kind'], target: HexCoord) => {
    const fit = (u: Unit) => {
      const gap = hexDistance(u.position, target);
      const gun = u.attackTiles.some(a => a.kind === 'rangedAttack' && !a.reaction && a.range >= 3);
      const late = kind === 'capture' && extractionSlack(s, u, target) < 0;
      return (late ? 8 : 0) + gap / Math.max(1, u.movement) + (gun && kind !== 'intercept' ? 1 : 0) +
        (u.hp <= 2 ? 0.6 : 0) + u.points / 150;
    };
    const best = pool.filter(u => !duties.has(u.id) && u.attackTiles.some(a =>
      kind === 'capture' ? a.kind === 'takeItem' : a.kind === 'meleeAttack' ||
        (kind === 'intercept' && a.kind === 'rangedAttack'))).sort((a,b) => fit(a) - fit(b))[0];
    if (best) duties.set(best.id, { kind, target });
  };
  const markers = s.scenarioMarkers.filter(m => m.kind === 'prisoner');
  for (const m of markers) {
    const holder = s.units.find(u => u.id === m.carrierUnitId && live(u));
    if (!holder) continue;
    if (holder.player !== player) assign('intercept', holder.position);
    else if (s.units.some(e => e.player !== player && live(e) && !e.activated &&
      forecast(replyLaw(s, e, holder), holder.hp).dealt > 0)) {
      assign('escort', holder.position);
    }
  }
  for (const m of markers) if (!m.carrierUnitId && (m.hp ?? 1) > 0) assign('capture', m.position);
  return duties;
}

function dutyValue(s: GameState, actor: Unit, hex: HexCoord, duty: Duty) {
  const d = hexDistance(hex, duty.target);
  const gain = hexDistance(actor.position, duty.target) - d;
  if (duty.kind === 'escort') {
    const blocks = s.units.some(u => live(u) && u.player !== actor.player &&
      hexDistance(u.position, duty.target) <= 7 && hexDistance(u.position, hex) < hexDistance(u.position, duty.target));
    return d === 0 ? -4 : d <= 2 && blocks ? 3 : Math.max(-2, Math.min(2, gain));
  }
  return Math.max(-3, Math.min(3, gain)) + (d === 1 ? 2 : 0);
}

// Прикрывающий занимает одну из кратчайших линий подхода к лидеру.
function shields(guard: HexCoord, leader: HexCoord, enemy: HexCoord) {
  const d = hexDistance(guard, leader);
  return d > 0 && d <= 2 && d + hexDistance(guard, enemy) === hexDistance(leader, enemy);
}

export function flankScreen(s: GameState, actor: Unit) {
  if (actor.faction !== 'engeln' || actor.isLeader || carrying(s, actor)) return null;
  const leader = s.units.find(u => live(u) && u.isLeader && u.player === actor.player);
  if (!leader) return null;
  const guards = s.units.filter(u => live(u) && u.player === actor.player && !u.isLeader &&
    !carrying(s, u) && u.attackTiles.some(a => a.kind === 'meleeAttack' && !a.reaction));
  const guard = guards.filter(u => !u.activated && u.canStep !== false &&
    unitDistance(u, leader, s.hexsonCenters) <= u.movement + 2);
  const cost = (u: Unit) => unitDistance(u, leader, s.hexsonCenters) + u.points / 30 + (u.hp <= 2 ? 3 : 0);
  if (guard.sort((a,b) => cost(a) - cost(b))[0]?.id !== actor.id) return null;
  const threats = s.units.filter(e => live(e) && e.player !== actor.player && !e.activated &&
    e.attackTiles.some(a => a.kind === 'meleeAttack' && !a.reaction) &&
    !guards.some(g => g.id !== actor.id && shields(g.position, leader.position, e.position)) &&
    forecast(replyLaw(s, e, leader), leader.hp).dealt > 0);
  if (!threats.length) return null;
  return (hex: HexCoord) => threats.some(e => shields(hex, leader.position, e.position))
    ? 3 * (1 - positionRisk(s, actor.player, actor, hex).lethal) : 0;
}

export function flankDanger(s: GameState, leader: Unit) {
  if (!leader.isLeader || leader.faction !== 'engeln') return 0;
  const board = boardWith(s, leader);
  const risk = positionRisk(board, leader.player, leader, leader.position);
  if (!risk.attackers) return 0;
  const multi = risk.attackers > 1 ? leaderDanger(board, leader)?.kill ?? 0 : 0;
  const guards = board.units.filter(u => live(u) && u.player === leader.player && u.id !== leader.id &&
    unitDistance(u, leader, board.hexsonCenters) <= 3 && u.attackTiles.some(a => a.kind === 'meleeAttack'));
  const open = board.units.filter(e => live(e) && e.player !== leader.player && !e.activated &&
    unitDistance(e, leader, board.hexsonCenters) <= e.movement + 2 && !guards.some(g =>
      shields(g.position, leader.position, e.position))).length;
  return Math.max(multi, risk.lethal) * 7 + Math.min(3, open) * Math.min(1, risk.threat / Math.max(1, leader.hp));
}

function assaultValue(s: GameState, actor: Unit, hex: HexCoord, trade: number) {
  if (actor.faction !== 'broomgar_horde' || !actor.attackTiles.some(a => a.kind === 'meleeAttack')) return 0;
  const moved = { ...actor, position: hex };
  const foes = s.units.filter(e => live(e) && e.player !== actor.player);
  const gap = (e: Unit) => unitDistance(moved, e, s.hexsonCenters);
  const target = foes.sort((a,b) => gap(a) - gap(b))[0];
  if (!target || gap(target) > 4) return 0;
  const support = s.units.some(u => live(u) && u.player === actor.player && u.id !== actor.id && !u.activated &&
    u.attackTiles.some(t => !t.reaction && (t.kind === 'meleeAttack' || t.kind === 'rangedAttack') &&
      unitDistance(u, target, s.hexsonCenters) <= t.range + (t.timeCost <= 1 && u.canStep !== false ? u.movement : 0)));
  const risk = positionRisk(s, actor.player, actor, hex);
  const advance = unitDistance(actor, target, s.hexsonCenters) - gap(target);
  if (advance <= 0) return 0;
  if (!support && risk.attackers > 1 && trade <= 0) return -Math.min(4, risk.lethal * 5 + 1);
  return support ? (1 - risk.lethal) * (gap(target) <= 1 && actor.statuses.includes('rampage') ? 3 : 1.4) : 0;
}

// Сравниваем текущую позицию и варианты отхода по одному и тому же
// прогнозу ответов. Учитываем сочетание нескольких нелетальных ударов.
export function exposedCommand(s: GameState, actor: Unit) {
  if (!actor.isLeader || (actor.faction !== 'keld' && actor.faction !== 'castilla')) return 0;
  const board = boardWith(s, actor);
  const risk = positionRisk(board, actor.player, actor, actor.position);
  if (!risk.attackers) return 0;
  const pair = risk.attackers > 1 ? leaderDanger(board, actor)?.kill ?? 0 : 0;
  const isolated = !screen(board, actor, actor.position);
  return 9 * Math.max(risk.lethal, pair) + Math.min(1, risk.threat / actor.hp) * (isolated ? 4 : 1);
}

// Оцениваем переход между поражением, ничьей и победой. Потеря
// миниатюры важна, если она действительно меняет счёт в этом сценарии.
export function closingMove(s: GameState, actor: Unit, to: HexCoord) {
  if (s.turn < MAX_TURNS - 1) return 0;
  const before = margin(s, actor.player);
  const moved = { ...actor, position: to };
  const board = boardWith(s, moved);
  const after = margin(board, actor.player);
  const other = actor.player === 'player1' ? 'player2' : 'player1';
  const ifLost = (u: Unit) => margin({ ...s,
    units: s.units.map(a => a.id === u.id ? { ...a, dead: true, hp: 0 } : a),
    stats: { ...s.stats,
      [other]: { ...s.stats[other], lossesPoints: s.stats[other].lossesPoints + u.points },
      [u.player]: { ...s.stats[u.player], leaderAlive: s.stats[u.player].leaderAlive && !u.isLeader } },
  }, u.player);
  const lost = ifLost(actor);
  const result = (lead: number) => Math.sign(lead) * 5 + Math.max(-2, Math.min(2, lead));
  const expected = (u: Unit, field: GameState, lead: number) => {
    const risk = positionRisk(field, u.player, u, u.position);
    const fatal = u.isLeader && risk.attackers > 1
      ? Math.max(risk.lethal, leaderDanger(field, u)?.kill ?? 0) : risk.lethal;
    return result(lead) - fatal * Math.max(0, result(lead) - result(lost));
  };
  if (after === before && result(lost) >= result(before)) return 0;
  return (expected(moved, board, after) - expected(actor, s, before)) * (s.turn === MAX_TURNS ? 1 : 0.5);
}

export function refinePositionChoices(s: GameState, prompt: AgentPrompt, plan: StrategicPlan, choices: Choice[],
  options: PositionOptions = {}) {
  if (choices.length < 2) return;
  const deploying = choices.some(c => c.command.type === 'deployUnit');
  const late = s.turn >= MAX_TURNS - 2;
  const actor = s.units.find(u => u.id === s.activation?.unitId);
  if (!deploying && !actor) return;
  if (actor && !deploying) {
    crystalChoice(s, actor, choices);
    endgameChoices(s, actor, choices);
  }
  const moving = actor && !deploying && (prompt.payload?.purpose === 'moveDestination' ||
    choices.some(c => c.command.type === 'move'));
  const project = moving && s.turn >= 3 && s.turn < MAX_TURNS &&
    ['domination', 'source', 'portals', 'sabotage', 'lostRelic'].includes(s.scenario);
  const routes: { choice: Choice; hex: HexCoord }[] = [];
  const standing = project ? finalMargin(s, actor.player) : 0;
  const assignment = moving ? objectiveAssignments(s, actor.player).get(actor.id) : undefined;
  const duty = moving ? prisonerDuties(s, actor.player).get(actor.id) : undefined;
  const coverLeader = moving ? flankScreen(s, actor) : null;
  const priorDanger = moving ? exposedCommand(s, actor) : 0;
  const leaderRisk = moving ? flankDanger(s, actor) : 0;
  const fireMap = moving && options.fire !== false && !options.legacy &&
    !s.activation?.hazardsTriggered?.includes('flame') && flightLevel(actor) === 0 &&
    !actor.damageImmunities?.includes('fire') && [...s.terrain.values()].some(t => t.type === 'flame');
  const exposure = moving ? galiathExposure(s, actor) : 0;
  const close = moving && options.initiative !== false ? closingExposure(s, actor) : null;
  const replyScore = moving && options.enemyPlans !== false && (actor.isLeader || carrying(s, actor) ||
    plan.current.objectiveHexes.some(h => hexDistance(h, actor.position) <= 4))
    ? enemyReplies(s, actor, plan.current.objectiveHexes, options.alternatives !== false) : null;
  // Проверяем размен до отбора трёх лучших маршрутов. Если уже под
  // ударом, учитываем только дополнительную опасность наступления.
  const baseline = moving && actor.faction === 'castilla' && actor.points >= 35 &&
    options.exchange !== false ? exchangeForecast(s, actor, actor.position) : null;
  const sorted = choices.slice().sort((a, b) => b.score - a.score);
  const top = sorted[0]!.score;
  const branches: { choice: Choice; hex: HexCoord; gain: number }[] = [];
  let checked = 0;
  // Фланговый вход уже оценён относительно обычной расстановки.
  // Два шага с поля нельзя добавлять только одной стороне этого сравнения.
  const flank = new Set(deploying ? choices.flatMap(({ command }) =>
    command.type === 'deployToFlank' ? [command.unitId] : []) : []);
  const perUnit = new Map<string, number>();
  for (const choice of sorted) {
    const cmd = choice.command;
    if (deploying && cmd.type === 'deployUnit') {
      if (choice.score < top - 7 || checked >= 9) break;
      const unit = s.units.find(u => u.id === cmd.unitId);
      if (!unit || flank.has(cmd.unitId) || (perUnit.get(unit.id) ?? 0) >= 3) continue;
      perUnit.set(unit.id, (perUnit.get(unit.id) ?? 0) + 1);
      const targets = plan.current.objectiveHexes.length ? plan.current.objectiveHexes :
        s.deploymentZones.find(z => z.player && z.player !== unit.player)?.hexsons ?? [];
      const placed = { ...unit, position: cmd.hex, deployed: true,
        reserve: false, orientation: cmd.orientation ?? unit.orientation };
      choice.score += openingValue(s, placed, targets, options) + horizontalOpening(s, placed, targets) +
        (options.verticalDeployment ? verticalOpening(s, placed, targets) : 0) -
        galiathExposure(s, placed) * 0.6 - commandExposure(s, placed, placed.position);
      checked++;
    } else if (actor && !deploying) {
      if (cmd.type === 'move' || (cmd.type === 'promptOption' && prompt.payload?.purpose === 'moveDestination')) {
        if (checked >= 10 || choice.score < top - 21) continue;
        const [q, r] = cmd.type === 'move' ? [cmd.to.q, cmd.to.r] : cmd.optionId.split(',').map(Number);
        if (q === undefined || r === undefined || !Number.isFinite(q) || !Number.isFinite(r)) continue;
        routes.push({ choice, hex: { q, r } });
        if (project) {
          const moved = { ...actor, position: { q, r } };
          const board = boardWith(s, moved);
          const outcome = finalMargin(board, actor.player);
          if (outcome !== standing) {
            const swing = Math.sign(outcome) - Math.sign(standing);
            const gain = Math.max(-6, Math.min(6, outcome - standing + 2 * swing));
            const survival = gain > 0 ? 1 - positionRisk(board, actor.player, moved, moved.position).lethal : 1;
            choice.score += gain * survival * (s.turn - 2) / 3;
          }
        }
        if (assignment) choice.score += objectiveProgress(s, actor, { q, r }, assignment);
        if (s.turn >= MAX_TURNS - 1) choice.score += closingMove(s, actor, { q, r });
        const mission = actor.faction === 'castilla' || actor.faction === 'priory_of_hope' ||
          (actor.faction === 'broomgar_horde' && !actor.isLeader && plan.vpLead <= 0);
        const guard = options.contest !== false && (mission || actor.faction === 'krigmark' ||
          ((actor.faction === 'chasm' || actor.faction === 'keld' || actor.faction === 'engeln') && s.scenarioMarkers.length > 0));
        const trade = late || guard || (richard(actor) && options.holdPoints !== false) ? objectiveTrade(s, actor, { q, r }) : 0;
        if (actor.faction === 'broomgar_horde' && !carrying(s, actor) &&
            (s.scenario === 'domination' || s.turn >= MAX_TURNS - 1)) {
          const delta = holdValue(s, { ...actor, position: { q, r } }) - holdValue(s, actor);
          if (delta < 0 && trade <= 0) choice.score += delta * (late ? 6 : 3);
          if (delta > 0) choice.score += delta * 3 * (1 - positionRisk(s, actor.player, actor, { q, r }).lethal);
        }
        if (mission && plan.current.objectiveHexes.length && !carrying(s, actor)) {
          const goals = plan.current.objectiveHexes;
          const progress = distance(actor.position, goals) - distance({ q, r }, goals);
          const risk = positionRisk(s, actor.player, actor, { q, r });
          const assault = !actor.isLeader && actor.attackTiles.some(a => a.kind === 'meleeAttack');
          if (trade > 0) choice.score += Math.min(4, trade) * (1 - risk.lethal);
          else if (trade === 0 && assault && progress > 0 && risk.lethal < 0.35) {
            const contested = s.units.some(u => live(u) && u.player !== actor.player && distance(u.position, goals) <= 2);
            choice.score += Math.min(3, progress) * (contested || plan.vpLead < 0 ? 1 : 0.45);
          }
        }
        const progress = carrying(s, actor) ? deliveryGain(s, actor, { ...actor, position: { q, r } }) : 0;
        const delivery = abyssDelivery(s, actor, { q, r });
        choice.score += extractionMove(s, actor, { q, r });
        if (duty) choice.score += dutyValue(s, actor, { q, r }, duty);
        else if (coverLeader) choice.score += coverLeader({ q, r });
        choice.score += assaultValue(s, actor, { q, r }, trade);
        if (actor.isLeader && actor.faction === 'engeln') {
          const relief = leaderRisk - flankDanger(s, { ...actor, position: { q, r } });
          choice.score += relief * (relief > 0 && leaderRisk >= 3 && trade >= 0 ? 1.6 : 1);
        }
        const gain = Math.max(progress, delivery) > 0 ? Math.max(progress, delivery, trade) : trade;
        choice.score += delivery + crystalRoles(s, actor, { q, r }) + protectGaliath(s, actor, { q, r });
        if (actor.isLeader && actor.faction === 'galiath') {
          const moved = { ...actor, position: { q, r } };
          choice.score += (exposure - galiathExposure(s, moved)) * (gain > 0 ? 0.4 : 1);
        }
        if (actor.faction === 'krigmark' && s.scenario === 'source' && trade > 0) {
          // Контроль Узла зависит от стоимости фигур в Гексоне.
          const risk = positionRisk(s, actor.player, actor, { q, r });
          choice.score += Math.min(4, trade) * (1 - risk.lethal);
        }
        if (options.preservation !== false) {
          choice.score += preservationValue(s, actor, { q, r }, plan.vpLead, gain);
        }
        const path = cmd.type === 'move' && cmd.path?.length ? cmd.path.slice(1) : [{ q, r }];
        if (!s.activation?.hazardsTriggered?.includes('swamp')) choice.score -= swampRisk(s, actor, path) * (gain > 0 ? 0.35 : 1);
        if (actor.isLeader) {
          const relief = priorDanger - exposedCommand(s, { ...actor, position: { q, r } });
          choice.score += relief * (gain > 0 && relief < 0 ? 0.35 : 1);
          const safer = commandExposure(s, actor, actor.position) - commandExposure(s, actor, { q, r });
          choice.score += safer * (gain > 0 && safer < 0 ? 0.5 : 1);
        }
        choice.score += trade + transitValue(s, actor, { q, r }, options, gain);
        if (options.formation !== false) choice.score += formationValue(s, actor, { q, r }, gain, options);
        if (!options.legacy) {
          if (options.battery !== false) choice.score += batteryValue(s, actor, { q, r }, plan.current.objectiveHexes);
          if (fireMap) {
            const to = { q, r };
            const route = cmd.type === 'move' ? cmd.path : agentMovePath(s, to);
            const landing = crossesFlame(s, actor, to);
            if (landing || route?.slice(1, -1).some(h => crossesFlame(s, actor, h))) {
              const payoff = late || guard || (richard(actor) && options.holdPoints !== false)
                ? trade : objectiveTrade(s, actor, to);
              // Стоимость горения уже входит в выбор пути. На проходе
              // добавляем только риск немедленного урона.
              choice.score += landing ? fireExposure(s, actor, to, payoff)
                : -(actor.hp <= 2 ? 4 : 1.5) * fireDiscount(actor, payoff);
            }
          }
          if (baseline !== null) {
            const delta = exchangeForecast(s, actor, { q, r }) - baseline;
            choice.score += delta * (delta < 0 && gain > 0 ? 0.4 : 1);
          } else if (options.exchange !== false) branches.push({ choice, hex: { q, r }, gain });
        }
        if (guard && trade < 0 && !actor.isLeader) choice.score += Math.max(-4, trade * 0.6);
        if (close) choice.score += close({ q, r }) * (trade > 0 ? 0.4 : 1);
        if (replyScore) choice.score += replyScore({ q, r });
        checked++;
      } else if (cmd.type === 'selectAction') {
        if (actor.faction === 'castilla' && (actor.points >= 35 || actor.isLeader) &&
            !s.activation?.usage.attackUsed && !carrying(s, actor)) {
          // Не тратим всю активацию на бег, если уже есть выгодный выстрел.
          const action = actionsFor(actor, s.terrain.get(hexKey(actor.position))).find(t => t.id === cmd.actionId);
          if (action?.kind === 'run' || action?.kind === 'rangedAttack') {
            const shots = availableAttacks(s, actor).tiles.filter(t => t.kind === 'rangedAttack' &&
              !t.reaction && (action.kind === 'run' || action.id === t.id));
            const best = Math.max(0, ...shots.flatMap(t => s.units.filter(u => live(u) && u.player !== actor.player)
              .map(u => {
                const hit = forecast(attackLaw(s, actor, u, t), u.hp);
                return hit.dealt + (u.isLeader ? 5 : 2) * hit.kill;
              })));
            const bonus = Math.min(5, best) * (late && plan.vpLead < 0 ? 0.3 : 1);
            choice.score += action.kind === 'run' ? -bonus : bonus;
          }
        }
        if (actor.faction === 'chasm' && (s.scenario === 'etherWells' || prisonerScenario(s)) &&
            actor.attackTiles.some(a => a.id === cmd.actionId && a.kind === 'takeItem') &&
            abyssDelivery(s, actor, actor.position) > 0) choice.score += 6;
        if (actor.faction === 'krigmark' && actor.isLeader && s.turn <= 3 &&
            actor.attackTiles.some(a => a.id === cmd.actionId && a.kind === 'investigate')) {
          const risk = positionRisk(s, actor.player, actor, actor.position);
          choice.score -= Math.min(7, risk.lethal * 8 + risk.threat / Math.max(1, actor.hp) * 3);
        }
        if (actor.faction === 'broomgar_horde' && plan.vpLead <= 0 && !carrying(s, actor)) {
          const kind = actor.attackTiles.find(t => t.id === cmd.actionId)?.kind;
          if (kind === 'takeItem') choice.score += 3;
          if (kind === 'investigate') {
            const risk = positionRisk(s, actor.player, actor, actor.position);
            choice.score += 3 - holdValue(s, actor) * Math.min(6, risk.lethal * 8 + risk.attackers * 2);
          }
          if (kind === 'healWounds' && actor.hp > 2 && !actor.isLeader &&
              plan.current.objectiveHexes.some(h => hexDistance(actor.position, h) <= 3)) choice.score -= 2;
        }
        if (!late) continue;
        const action = actor.attackTiles.find(t => t.id === cmd.actionId);
        if (plan.vpLead < 0 && (action?.kind === 'takeItem' || action?.kind === 'investigate')) choice.score += 2;
        if (plan.vpLead > 0 && (action?.kind === 'defend' || action?.kind === 'healWounds') &&
            (actor.isLeader || s.scenarioMarkers.some(m => m.carrierUnitId === actor.id))) choice.score += 2;
      }
    }
  }
  if (actor && branches.length >= 2) {
    // Только близкие варианты. Непроверенные команды не получают преимущества
    // над тройкой лучших благодаря нормированию по худшей из проверенных ветвей.
    const topMoves = branches.sort((a, b) => b.choice.score - a.choice.score).slice(0, 3);
    const evaluated = topMoves.filter(m => m.choice.score >= topMoves[0]!.choice.score - 4)
      .map(m => ({ choice: m.choice, value: exchangeForecast(s, actor, m.hex) * (m.gain > 0 ? 0.4 : 1) }));
    const floor = Math.min(...evaluated.map(m => m.value));
    for (const m of evaluated) m.choice.score += m.value - floor;
  }
  if (actor && routes.length > 1) {
    const goal = sectorGoal(s, actor, assignment?.position);
    if (goal) {
      const finalists = routes.sort((a,b) => b.choice.score - a.choice.score).slice(0, 3);
      const scores = finalists.map(m => twoTurnMargin(s, actor, m.hex, goal));
      const floor = Math.min(...scores);
      finalists.forEach((m, i) => {
        const gain = scores[i]! - floor;
        if (gain > 0) m.choice.score += Math.min(5, gain * 1.6) *
          (1 - positionRisk(s, actor.player, actor, m.hex).lethal);
      });
    }
  }
}
