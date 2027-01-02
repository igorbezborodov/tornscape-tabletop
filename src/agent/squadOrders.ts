import { commandMission } from './commandMission';
import { packMove, packPriority } from './pack';
import { castilianCover } from './castilianCover';
import { guardOpening, guardPriority, harvestMove } from './harvest';
import { isHexsonMover, regionAttackHexesForOrientation, regionAttackOrientations, attackDistance, minHexDistanceBetween, unitFootprint } from '../lib/footprint';
import { hexDistance, hexsonOf, hexsonStepDistance } from '../lib/hex';
import { godCardVictim, attackZone, investigateReaches, takeItemCandidates, type GameState } from '../store/gameStore';
import type { ActionTile, HexCoord, PlayerId, Unit } from '../types/game';
import { salvoRisk, artillery, availableAttacks, positionRisk } from './tactics';
import { attackLaw, replyLaw } from './sequence';
import { combineDamage, damageLaw, forecast, miss } from './odds';
import type { AgentCommand, AgentPrompt } from './types';

const active = (u: Unit) => !u.dead && u.hp > 0 && u.deployed && !u.reserve && !u.underground && !u.isItem;
// Для оценки темпа переводим шаг между центрами гексонов в гексы.
const pace = (u: Unit) => u.canStep === false ? 0 : u.movement * (isHexsonMover(u.size) ? 3 : 1);
const mobile = (u: Unit) => pace(u) >= 4 ||
  (u.canRun !== false && (u.runMovement ?? 0) * (isHexsonMover(u.size) ? 3 : 1) >= 7);
const shooter = (u: Unit) => u.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction);
const melee = (u: Unit) => u.attackTiles.some(t => t.kind === 'meleeAttack' && !t.reaction);
const gap = (s: GameState, a: Unit, b: Unit) => minHexDistanceBetween(
  unitFootprint(a, s.hexsonCenters), unitFootprint(b, s.hexsonCenters));

// Оцениваем только дополнительный шанс добивания, который создаёт
// данный выстрел. Самостоятельное убийство союзником уже учтено.
export function volleyValue(s: GameState, actor: Unit, target: Unit, tile: ActionTile) {
  if (actor.faction !== 'castilla' || tile.kind !== 'rangedAttack' || tile.reaction) return 0;
  const shot = attackLaw(s, actor, target, tile);
  const hit = forecast(shot, target.hp);
  if (!hit.dealt) return 0;
  let extra = 0;
  for (const ally of s.units) {
    if (ally.player !== actor.player || ally.id === actor.id || ally.activated || !active(ally) || !shooter(ally)) continue;
    const ready = availableAttacks(s, ally);
    for (const gun of ready.tiles) {
      if (gun.reaction || gun.kind !== 'rangedAttack') continue;
      const follow = attackLaw(s, ready.actor, target, gun);
      const solo = forecast(follow, target.hp);
      if (!solo.dealt) continue;
      const both = forecast(combineDamage(shot, follow), target.hp).kill;
      extra = Math.max(extra, both - hit.kill - (1 - hit.kill) * solo.kill);
    }
  }
  const urgency = target.activated ? 0.6 : 1;
  return Math.min(5, (hit.kill * 2 + extra * 4) * urgency *
    (1 + Math.min(1, target.points / 60)) + hit.dealt / target.hp);
}

export const salvador = (u: Unit) => u.isLeader && /^Сальвадор(?: |$)/i.test(u.name);

export const torres = (u: Unit) => u.isLeader && u.faction === 'castilla' && /(?:^| )Торрес(?:,| |$)/i.test(u.name);
export const screenedLeader = (u: Unit) => salvador(u) || torres(u) ||
  (u.isLeader && u.faction === 'castilla' && u.maxHp <= 6 && shooter(u));

export function secondLine(s: GameState, actor: Unit, moved: Unit, commander: Unit) {
  if (!torres(commander)) return 0;
  const leader = actor === commander ? moved : commander;
  const foes = s.units.filter(u => active(u) && u.player !== actor.player);
  const ahead = (a: Unit, foe: Unit) => melee(a) && gap(s, a, leader) <= 3 &&
    gap(s, a, foe) < gap(s, leader, foe);
  const guards = s.units.filter(a => active(a) && a.player === actor.player && a !== commander && a !== actor);
  const open = foes.filter(e => !e.activated && gap(s, leader, e) <= e.movement + 3 &&
    !guards.some(a => ahead(a, e)));
  if (actor !== commander) {
    return open.some(e => ahead(moved, e)) ? 3 : 0;
  }
  const risk = positionRisk(s, leader.player, leader, leader.position);
  const reach = foes.some(e => gap(s, leader, e) === 2);
  const supported = foes.some(e => gap(s, leader, e) === 2 && guards.some(a => ahead(a, e)));
  const distance = (u: Unit) => Math.min(...foes.map(e => gap(s, u, e)));
  const advance = Math.min(3, distance(actor) - distance(moved));
  // Секира достаёт из второго ряда. Не подходим вплотную, если можем
  // ударить из-за союзника. У раненого командира приоритет у отхода.
  const exposed = open.length > 0 && risk.attackers > 0;
  const healthy = leader.hp * 2 > leader.maxHp;
  const approach = healthy && advance > 0 && risk.lethal < 0.35 ? advance * 1.5 : 0;
  return approach + (reach && risk.lethal < 0.45 ? (supported ? 7 : 4) : 0) -
    (exposed ? Math.min(4, risk.threat * 0.5 + 3 * risk.lethal) : 0) -
    (leader.hp * 2 <= leader.maxHp ? 6 * risk.lethal : 0);
}

export function openingScreen(unit: Unit, allies: Unit[], front: HexCoord) {
  const distance = (u: Unit) => hexDistance(u.position, front);
  const screens = (guard: Unit, leader: Unit) => melee(guard) && !guard.isItem &&
    hexDistance(guard.position, leader.position) <= 3 && distance(guard) + 0.5 < distance(leader);
  if (screenedLeader(unit)) {
    if (allies.some(a => screens(a, unit))) return 4;
    return allies.some(melee) ? -3 : 0;
  }
  const leader = allies.find(screenedLeader);
  if (!leader || !screens(unit, leader)) return 0;
  return allies.some(a => a !== leader && screens(a, leader)) ? 1 : 4;
}

// После потери командира или дорогого бойца ищем цель, которую оставшиеся
// союзники действительно могут добить до её ответа. Не считаем погибших,
// использованные активации и недоступные выстрелы.
const focusCache = new WeakMap<GameState, Map<PlayerId, Unit | null>>();
const regroupTarget = (s: GameState, player: PlayerId) => {
  let cache = focusCache.get(s);
  if (!cache) focusCache.set(s, cache = new Map());
  if (cache.has(player)) return cache.get(player);
  let best: Unit | null = null;
  let value = 0;
  if (s.units.some(u => u.player !== player && active(u) && worm(u)) ||
      s.units.some(u => u.player === player && u.dead && !u.isItem &&
      (u.isLeader || u.points >= 35 || u.linkRole === 'leader'))) {
    const ready = s.units.filter(u => u.player === player && active(u) &&
      (u.id === s.activation?.unitId ? !s.activation.usage.attackUsed : !u.activated)).map(u => availableAttacks(s, u));
    for (const foe of s.units) {
      if (!active(foe) || foe.player === player) continue;
      const hits = ready.map(({ actor, tiles }) => {
        let damage = miss;
        let expected = 0;
        for (const t of tiles) {
          if (t.reaction) continue;
          const law = attackLaw(s, actor, foe, t);
          const { dealt } = forecast(law, foe.hp);
          if (dealt > expected) { damage = law; expected = dealt; }
        }
        return { damage, expected };
      }).filter(h => h.expected > 0).sort((a, b) => b.expected - a.expected);
      if (!hits.length) continue;
      const { kill } = forecast(combineDamage(hits[0]!.damage, hits[1]?.damage ?? [1]), foe.hp);
      const gain = kill * (foe.points + (foe.isLeader ? 20 : 0)) * (foe.activated ? 0.7 : 1);
      if (kill >= 0.35 && gain > value) { best = foe; value = gain; }
    }
  }
  cache.set(player, best);
  return best;
};

const keyThreat = (s: GameState, leader: Unit, foes: Unit[]) => {
  const threats = foes.filter(e => !e.activated).map(enemy => {
    const law = replyLaw(s, enemy, leader);
    return { enemy, law, ...forecast(law, leader.hp) };
  }).filter(x => x.dealt > 0).sort((a, b) => b.kill - a.kill || b.dealt - a.dealt);
  let risk = threats[0]?.kill ?? 0;
  let attacker = threats[0]?.enemy;
  for (let i = 0; i < threats.length; i++) for (let j = 0; j < i; j++) {
    const pair = forecast(combineDamage(threats[i]!.law, threats[j]!.law), leader.hp).kill;
    if (pair > risk) { risk = pair; attacker = threats[j]!.enemy; }
  }
  return { risk, attacker };
};

// Передовой входит в зону, второй эшелон связывает ближайшего перехватчика.
// После захвата очки за вторую миниатюру не начисляются.
const escort = (s: GameState, moved: Unit, allies: Unit[], enemies: Unit[]) => {
  const goal = s.deploymentZones.find(z => z.player && z.player !== moved.player);
  if (!goal?.hexsons.length || moved.isLeader || !melee(moved)) return 0;
  const distance = (u: Unit) => Math.min(...unitFootprint(u, s.hexsonCenters).hexsons
    .flatMap(a => goal.hexsons.map(b => hexsonStepDistance(a, b))));
  const front = allies.filter(u => !u.isLeader && u.canRun !== false)
    .sort((a, b) => distance(a) - distance(b) || b.hp - a.hp)[0];
  if (!front || front.id === moved.id || distance(front) > 3) return 0;
  const intercept = enemies.filter(e => !e.activated && gap(s, e, front) <= 5)
    .sort((a, b) => gap(s, a, front) - gap(s, b, front))[0];
  if (!intercept) return 0;
  if (gap(s, moved, intercept) === 1 && gap(s, moved, front) <= 4) return 5;
  return gap(s, moved, front) <= 3 && gap(s, moved, intercept) < gap(s, front, intercept) ? 2 : 0;
};

// Бонус получает тот, кто меняет контроль, а не каждый боец на занятой точке.
const objectiveMove = (s: GameState, moved: Unit, others: Unit[]) => {
  const footprint = unitFootprint(moved, s.hexsonCenters);
  const distance = (to: HexCoord) => Math.min(...footprint.hexes.map(h => hexDistance(h, to)));
  if (s.scenario === 'rescue' || s.scenario === 'ancientStones' || s.scenario === 'cursedArtifact') {
    const items = s.scenarioMarkers.filter(m => s.scenario === 'rescue'
      ? m.kind === 'prisoner' && (m.hp ?? 0) > 0 : m.kind === 'portable');
    if (items.some(m => m.carrierUnitId === moved.id)) {
      if (s.scenario === 'cursedArtifact') {
        const goal = s.deploymentZones.find(z => z.player && z.player !== moved.player);
        if (!goal?.hexsons.length) return 0;
        const d = Math.min(...footprint.hexsons.flatMap(h => goal.hexsons.map(c => hexsonStepDistance(h, c))));
        return Math.max(0, 10 - 2 * d);
      }
      return -10 * positionRisk(s, moved.player, moved, moved.position).lethal;
    }
    const free = items.filter(m => !m.carrierUnitId);
    if (!free.length) return 0;
    // Сохраняем боевой порядок. За каждым свободным пленником идёт
    // ближайший неактивированный боец, лидер подбирает его при отсутствии замены.
    const goals = s.scenario === 'rescue' ? free.filter(m => !others.some(u => {
      if (u.player !== moved.player || u.activated || u.isLeader ||
          items.some(item => item.carrierUnitId === u.id)) return false;
      const gap = hexDistance(u.position, m.position);
      const current = s.units.find(unit => unit.id === moved.id)!;
      return gap <= (moved.isLeader ? u.runMovement ?? u.movement : hexDistance(current.position, m.position) - 1);
    })) : free;
    if (!goals.length) return 0;
    const d = Math.min(...goals.map(m => distance(m.position)));
    if (d <= 1 && takeItemCandidates(s, moved).some(c =>
        c.kind === 'marker' && goals.some(m => m.id === c.targetId))) return 10;
    if (s.scenario === 'rescue' && (moved.isLeader || d > 3)) return 0;
    return Math.max(0, 5 - d * 0.75);
  }
  if (s.scenario === 'domination') {
    let best = 0;
    for (const m of s.scenarioMarkers) {
      if (m.kind !== 'common' || m.owner === moved.player) continue;
      const center = hexsonOf(m.position, s.hexsonCenters);
      // В Доминации захват возможен, только если в Гексоне нет противника.
      if (others.some(u => unitFootprint(u, s.hexsonCenters).hexsons.some(
          h => h.q === center.q && h.r === center.r))) continue;
      const d = Math.min(...footprint.hexsons.map(h => hexsonStepDistance(h, center)));
      best = Math.max(best, d === 0 ? 9 : 5 - d * 1.5);
    }
    return best;
  }
  const hunter = s.scenario === 'whirlwindHunter';
  if (!hunter && s.scenario !== 'source') return 0;
  let best = 0;
  const targets = hunter ? s.whirlwinds.filter(w => w.initial || w.special)
    .map(w => ({ center: w.position, full: w.etherCrystals > 0 })) :
    s.scenarioMarkers.filter(m => m.kind === 'common')
      .map(m => ({ center: hexsonOf(m.position, s.hexsonCenters), full: false }));
  for (const { center, full } of targets) {
    const d = Math.min(...footprint.hexsons.map(c => hexsonStepDistance(c, center)));
    if (full) {
      // Учитываем реальную дальность от края следа, как в движке.
      if (moved.attackTiles.some(t => t.kind === 'investigate' && (t.pool?.attack ?? 0) >= 2 &&
          investigateReaches(s, moved, center, t.range))) best = Math.max(best, 5);
      continue;
    }
    const balance = others.reduce((n, u) => unitFootprint(u, s.hexsonCenters).hexsons.some(
      h => h.q === center.q && h.r === center.r) ? n + (u.player === moved.player ? u.points : -u.points) : n, 0);
    // Если один противник может перевесить гарнизон, удерживаем резерв.
    if (hunter && moved.faction === 'engeln' && d === 0) {
      const incoming = Math.max(0, ...others.filter(u => u.player !== moved.player && !u.activated &&
        !unitFootprint(u, s.hexsonCenters).hexsons.some(h => h.q === center.q && h.r === center.r) &&
        hexDistance(u.position, center) <= (u.runMovement ?? u.movement) + 1).map(u => u.points));
      if (balance > 0 && incoming >= balance && balance + moved.points > incoming) best = Math.max(best, 7);
      if (balance <= 0 && balance + moved.points === 0) best = Math.max(best, 8);
    }
    if (balance > 0 || balance + moved.points <= 0) continue;
    best = Math.max(best, d === 0 ? (hunter ? 14 : 8) : 5 - d * 1.5);
  }
  return best;
};

const worm = (u: Unit) => u.attackTiles.some(t => t.id.startsWith('lindwurm_blackthorn-action-'));
const carrying = (s: GameState, u: Unit) => s.scenarioMarkers.some(m =>
  m.carrierUnitId === u.id && (m.kind === 'portable' || m.kind === 'prisoner'));

// Сравниваем два последовательных ответа с шансом пережить первый удар.
// Поддержка учитывается только у союзника, способного атаковать с места.
const exchange = (s: GameState, moved: Unit, allies: Unit[], enemies: Unit[]) => {
  const ready = enemies.filter(e => !e.activated);
  if (ready.length < 2) return 0;
  const replies = ready.map(e => {
    const law = replyLaw(s, e, moved);
    return { e, law, ...forecast(law, moved.hp) };
  }).filter(x => x.dealt > 0).sort((a, b) => b.kill - a.kill || b.dealt - a.dealt);
  const [first, second] = replies;
  if (!first || !second) return 0;
  const lethal = forecast(combineDamage(first.law, second.law), moved.hp).kill;
  const extra = lethal - first.kill;
  if (extra < 0.1) return 0;
  let cover = 0;
  for (const u of allies) {
    if (u.activated) continue;
    const { actor, tiles } = availableAttacks(s, u);
    for (const t of tiles) {
      if (!t.reaction) cover = Math.max(cover,
        forecast(attackLaw(s, actor, second.e, t), second.e.hp).kill);
    }
  }
  const value = moved.isLeader || carrying(s, moved) ? 9 : Math.min(6, moved.points / 7);
  return -extra * value * (1 - 0.6 * cover);
};

// Для последнего захвата оставляем свободного бойца, пока соперник
// может ответить. Выбор точки учитывает уже стоящие на ней миниатюры.
const lateControl = (s: GameState, u: Unit, others: Unit[], activation: boolean) => {
  if (s.turn < 5 || !['whirlwindHunter', 'source', 'domination'].includes(s.scenario)) return 0;
  const hunter = s.scenario === 'whirlwindHunter';
  const targets = hunter ? s.whirlwinds.filter(w => (w.initial || w.special) && !w.etherCrystals)
    .map(w => w.position) : s.scenarioMarkers.filter(m => m.kind === 'common' &&
      (s.scenario !== 'domination' || m.owner !== u.player))
    .map(m => hexsonOf(m.position, s.hexsonCenters));
  const footprint = unitFootprint(u, s.hexsonCenters);
  let best = 0;
  for (const center of targets) {
    const inside = (v: Unit) => unitFootprint(v, s.hexsonCenters).hexsons.some(
      h => h.q === center.q && h.r === center.r);
    const here = footprint.hexsons.some(h => h.q === center.q && h.r === center.r);
    if (!here && (!activation || hexDistance(u.position, center) > u.movement + 1)) continue;
    const present = others.filter(inside);
    if (s.scenario === 'domination' && present.length) continue;
    const balance = present.reduce((n, v) => n + (u.player === v.player ? v.points : -v.points), 0);
    if (balance > 0 || balance + u.points <= 0) continue;
    const reply = others.some(e => !e.activated && e.player !== u.player && !inside(e) &&
      hexDistance(e.position, center) <= (e.runMovement ?? e.movement) + 1 &&
      (s.scenario === 'domination' || e.points >= balance + u.points));
    if (activation) {
      if (here) continue;
      if (!reply) return 4;
      if (others.some(a => a.player === u.player && !a.activated)) best = -2;
    } else best = Math.max(best, reply ? 3 : s.turn >= 6 ? 10 : 6);
  }
  return best;
};

const protectCarrier = (s: GameState, moved: Unit, allies: Unit[], enemies: Unit[]) => {
  if (!s.scenarioMarkers.some(m => m.carrierUnitId)) return 0;
  if (carrying(s, moved)) {
    const { risk, attacker } = keyThreat(s, moved, enemies);
    if (!attacker) return 0;
    const screened = allies.some(a => melee(a) && gap(s, a, moved) <= 3 &&
      gap(s, a, attacker) < gap(s, moved, attacker));
    return -risk * (screened ? 3 : 7);
  }
  if (!melee(moved)) return 0;
  let best = 0;
  for (const carrier of allies.filter(a => carrying(s, a))) {
    const { attacker, risk } = keyThreat(s, carrier, enemies);
    if (!attacker || gap(s, moved, carrier) > 3) continue;
    if (gap(s, moved, attacker) === 1) best = Math.max(best, 4 + 4 * risk);
    else if (gap(s, moved, attacker) < gap(s, carrier, attacker) &&
        !allies.some(a => a !== carrier && melee(a) && gap(s, a, attacker) === 1)) best = Math.max(best, 2);
  }
  return best;
};

// Учитываем фактическую зону атаки, включая поворот Региона.
// При выборе цели берём наименее опасный из доступных вариантов.
const collateral = (
  s: GameState, actor: Unit, target: Unit, tile: ActionTile,
  orientation?: number, center?: HexCoord,
) => {
  if (!tile.area || !tile.damage || s.scenario !== 'rescue') return 0;
  const prisoners = s.scenarioMarkers.filter(m => m.kind === 'prisoner' && (m.hp ?? 0) > 0);
  if (!prisoners.length) return 0;
  const cost = (origin: HexCoord, cells: HexCoord[]) => {
    const zone = attackZone(s, tile, origin, cells);
    let loss = 0;
    for (const m of prisoners) {
      if (!zone.marker(m)) continue;
      const carrier = s.units.find(u => u.id === m.carrierUnitId);
      // Урон указан за успех, поэтому даже граната с уроном 1
      // способна убить раненого пленника несколькими успехами.
      const prisoner = godCardVictim(s, 'marker-unit-' + m.id, actor.player);
      if (!prisoner) continue;
      const hit = forecast(damageLaw(s, actor, prisoner, tile), prisoner.hp);
      loss += 8 + 30 * hit.kill + 4 * hit.dealt + (carrier?.player === actor.player ? 8 : 0);
    }
    for (const a of s.units) {
      if (a !== actor && active(a) && a.player === actor.player && zone.unit(a) &&
          prisoners.some(m => m.carrierUnitId === a.id || hexDistance(a.position, m.position) === 1)) {
        const hit = forecast(damageLaw(s, actor, a, tile), a.hp);
        loss += 4 + 8 * hit.kill + hit.dealt;
      }
    }
    return loss;
  };
  if (tile.area === 'region') {
    const rotations = orientation === undefined ? regionAttackOrientations(target, s.hexsonCenters) : [orientation];
    return rotations.length ? Math.min(...rotations.map(i => cost(target.position,
      regionAttackHexesForOrientation(target, i, s.hexsonCenters)))) : 0;
  }
  const centers = center ? [center] : unitFootprint(target, s.hexsonCenters).hexsons;
  return centers.length ? Math.min(...centers.map(c => cost(c, []))) : 0;
};

// В Прорыве засчитывается только наибольшая глубина проникновения.
// Не отправляем ещё одного бойца на уже занятую линию ради тех же очков.
const breakthroughGain = (s: GameState, actor: Unit, moved: Unit, others: Unit[]) => {
  if (s.scenario !== 'breakthrough' || s.turn < 4) return 0;
  const zone = s.deploymentZones.find(z => z.player && z.player !== moved.player);
  if (!zone?.hexsons.length) return 0;
  const level = (u: Unit) => Math.max(0, 3 - Math.min(...unitFootprint(u, s.hexsonCenters).hexsons
    .flatMap(a => zone.hexsons.map(b => hexsonStepDistance(a, b)))));
  const held = Math.max(0, ...others.map(level));
  const delta = Math.max(held, level(moved)) - Math.max(held, level(actor));
  if (!delta) return 0;
  if (delta < 0) return delta * (s.turn >= 6 ? 6 : 2);
  const risk = positionRisk(s, moved.player, moved, moved.position).lethal;
  const weight = s.turn >= 6 ? 8 : s.turn === 5 ? 5 : 2;
  return delta * weight * (1 - risk) * (actor.isLeader ? 0.6 : 1);
};

const prisonerAtRisk = (s: GameState, target: Unit, damage: number) =>
  s.scenarioMarkers.some(m => m.kind === 'prisoner' && (m.hp ?? 0) > 0 && damage >= m.hp! &&
    unitFootprint(target, s.hexsonCenters).hexes.some(h => hexDistance(h, m.position) === 1));

export const squadOrders = (s: GameState, prompt: AgentPrompt, cmd: AgentCommand): number => {
  const id = cmd.type === 'selectAttackTarget' ? cmd.targetId :
    cmd.type === 'promptOption' && prompt.payload?.purpose === 'attackTarget' ? cmd.optionId : null;
  const step = cmd.type === 'move' ||
    (cmd.type === 'promptOption' && prompt.payload?.purpose === 'moveDestination');
  const begin = cmd.type === 'beginActivation';
  const investigate = ['whirlwindHunter', 'etherWells', 'lostRelic'].includes(s.scenario) && (cmd.type === 'selectAction' ||
    (cmd.type === 'promptOption' && prompt.payload?.purpose === 'investigateWhirlwind'));
  const rescue = (s.scenario === 'rescue' || s.scenario === 'exodus') && cmd.type === 'selectAction';
  const rotation = cmd.type === 'rotateRegionAttack' || cmd.type === 'confirmRegionAttack';
  const aimed = s.scenario === 'rescue' && (rotation || cmd.type === 'confirmAttack');
  if (!step && !id && !begin && !investigate && !rescue && !aimed) return 0;
  const actor = s.units.find(u => u.id === (begin ? cmd.unitId : s.activation?.unitId));
  if (!actor || actor.player !== prompt.player || !active(actor)) return 0;
  const player = actor.player;
  const leader = s.units.find(u => u.player === player && u.isLeader);
  const faction = leader?.faction ?? actor.faction;
  if (aimed) {
    const tile = actor.attackTiles.find(t => t.id === s.activation?.selectedActionId);
    const targetId = cmd.type === 'confirmAttack' ? cmd.targetId : s.activation?.selectedTargetId;
    const target = s.units.find(u => u.id === targetId);
    if (!tile || !target) return 0;
    return -collateral(s, actor, target, tile,
      cmd.type === 'rotateRegionAttack' ? cmd.orientation : s.activation?.regionOrientation,
      cmd.type === 'confirmAttack' ? cmd.areaHexson : undefined);
  }
  if (rescue) {
    const tile = actor.attackTiles.find(t => t.id === cmd.actionId);
    if (tile?.kind === 'takeItem' && takeItemCandidates(s, actor).some(c =>
        c.kind === 'marker' && s.scenarioMarkers.some(m => m.id === c.targetId && m.kind === 'prisoner'))) return 12;
    if (tile?.area && tile.damage) {
      const costs = s.units.filter(u => u.player !== player && active(u) &&
        forecast(attackLaw(s, actor, u, tile), u.hp).dealt > 0).map(u => collateral(s, actor, u, tile));
      if (costs.length && Math.min(...costs) > 0) return -Math.min(...costs);
    }
    if (faction !== 'engeln') return 0;
    const action = actor.attackTiles.find(t => t.id === cmd.actionId);
    if (action?.kind !== 'rangedAttack' || !action.damage) return 0;
    // У промаха есть цена даже при одиночном выстреле. Переброс может
    // попасть в смежного пленника. При безопасной альтернативе выбираем цель позже.
    const targets = s.units.filter(u => u.player !== player && active(u) &&
      forecast(attackLaw(s, actor, u, action), u.hp).dealt > 0);
    return targets.length && targets.every(u => prisonerAtRisk(s, u, action.damage!)) ? -12 : 0;
  }
  if (investigate) {
    if (faction !== 'engeln') return 0;
    if (cmd.type === 'promptOption') {
      const w = s.whirlwinds.find(x => x.id === cmd.optionId);
      if (!w?.etherCrystals) return -10;
      if (s.scenario !== 'whirlwindHunter') return Math.min(3, 5 / w.etherCrystals);
      return w.special || w.initial ? 6 / w.etherCrystals : 0;
    }
    const action = actor.attackTiles.find(t => t.id === cmd.actionId);
    if (action?.kind !== 'investigate') return 0;
    const reachable = s.whirlwinds.filter(w => w.etherCrystals > 0 &&
      investigateReaches(s, actor, w.position, action.range));
    if (!reachable.length) return -10;
    if (s.scenario === 'whirlwindHunter' && !reachable.some(w => w.initial || w.special)) return 0;
    if (s.scenario === 'etherWells' && actor.carriedCrystals) return 0;
    if (s.scenario === 'lostRelic' && s.stats[player].crystals >
        s.stats[player === 'player1' ? 'player2' : 'player1'].crystals) return 0;

    // Сначала устраняем непосредственную угрозу. Исследование выгоднее
    // всего, если можно забрать последние кристаллы за одно действие.
    if (s.units.some(e => e.player !== player && active(e) && gap(s, actor, e) === 1)) return 0;
    const finish = reachable.some(w => w.etherCrystals <= (action.pool?.attack ?? 1));
    return Math.max(0, (finish ? 6 : 2) - positionRisk(s, player, actor, actor.position).lethal * 8);
  }
  const enemies = s.units.filter(u => u.player !== player && active(u));
  if (!enemies.length && s.scenario !== 'breakthrough' && faction !== 'engeln' && faction !== 'keld' && faction !== 'galiath') return 0;
  const enemyFaction = s.units.find(u => u.player !== player && u.isLeader)?.faction;
  const priory = faction === 'priory_of_hope';
  const counterThorn = enemyFaction === 'blackthorn' && enemies.some(worm);
  const rally = priory && leader?.dead;
  const protect = priory || faction === 'keld' || faction === 'castilla' || faction === 'galiath' || (faction === 'engeln' && enemyFaction === 'chasm');
  const vsCastilla = faction === 'engeln' && enemyFaction === 'castilla';
  const commander = leader && active(leader) ? leader : undefined;
  if (id) {
    const foe = enemies.find(u => u.id === id);
    const tile = actor.attackTiles.find(t => t.id === s.activation?.selectedActionId);
    if (!foe || !tile) return 0;
    const { kill, dealt } = forecast(attackLaw(s, actor, foe, tile), foe.hp);
    if (!dealt) return 0;
    let score = guardOpening(s, actor, foe, kill) + (regroupTarget(s, player) === foe ? 2 + 3 * kill : 0);
    // Сначала освобождаем гекс пленника для ещё не ходившего носителя.
    if ((s.scenario === 'exodus' || s.scenario === 'rescue') && kill > 0) {
      for (const m of s.scenarioMarkers) {
        if (m.kind !== 'prisoner' || !m.hp || (m.carrierUnitId && m.carrierUnitId !== foe.id)) continue;
        const at = m.carrierUnitId ? foe.position : m.position;
        if (hexDistance(foe.position, at) > 1) continue;
        const follow = s.units.some(a => a !== actor && active(a) && a.player === player && !a.activated &&
          !carrying(s, a) && a.attackTiles.some(t => t.kind === 'takeItem') &&
          hexDistance(a.position, at) <= (a.canStep === false ? 0 : a.movement) + 1);
        if (follow) { score += kill * (m.carrierUnitId ? 7 : 4); break; }
      }
    }
    // Если залп ещё возможен, добивание наездника спасает и соседей цели.
    if (faction === 'engeln' && s.scenario === 'wildHunt' && foe.scenarioRole === 'huntTarget') {
      score += 7 * kill + Math.min(2, dealt);
    }
    if (vsCastilla && !foe.activated && artillery(foe) && commander) {
      const threat = forecast(replyLaw(s, foe, commander), commander.hp);
      score += kill * Math.min(5, 1 + threat.dealt + 4 * threat.kill);
    }
    if (protect && commander && !foe.activated) {
      const threat = forecast(replyLaw(s, foe, commander), commander.hp);
      score += Math.min(5, (threat.dealt + 5 * threat.kill) * kill);
    }
    if (faction === 'engeln' && s.scenario === 'rescue' && tile.kind === 'rangedAttack' &&
        prisonerAtRisk(s, foe, tile.damage ?? 0)) {
      // Не позволяем нескольким бонусам фокусировки перевесить потерю
      // пленника при наличии другого легального выстрела с уроном.
      const alternative = enemies.some(e => e !== foe && prompt.options.some(o => o.id === e.id) &&
        !prisonerAtRisk(s, e, tile.damage ?? 0) && forecast(attackLaw(s, actor, e, tile), e.hp).dealt > 0);
      score -= alternative && !foe.isLeader ? 40 : 12;
    }
    score -= collateral(s, actor, foe, tile);
    if (faction === 'chasm' && !foe.activated && melee(actor) &&
        s.units.some(a => a !== actor && a.player === player && active(a) && melee(a) &&
          gap(s, a, foe) === 1)) score += 2 + 3 * kill;
    if (faction === 'broomgar_horde' && s.units.some(u => u !== actor && active(u) &&
        u.player === player && melee(u) && gap(s, u, foe) === 1)) score += 2 + 3 * kill;
    if (rally && regroupTarget(s, player) === foe) score += 3 + kill * 3;
    if (counterThorn && worm(foe)) {
      if (kill >= 0.4 || regroupTarget(s, player) === foe) score += 4 + 3 * kill;
      else if (kill < 0.1 && prompt.options.some(o => enemies.some(e => e.id === o.id &&
          !worm(e) && forecast(attackLaw(s, actor, e, tile), e.hp).kill >= 0.6))) score -= 3;
    }
    if (faction === 'krigmark' && foe.stateMarkers.includes('poisoned')) score += Math.min(2, dealt);
    if (faction === 'chasm' && !foe.activated && shooter(foe)) score += kill * 3;
    return score;
  }
  if (begin) {
    const endgame = guardPriority(s, actor) + packPriority(s, actor) + lateControl(s, actor, s.units.filter(u => u !== actor && active(u)), true);
    if (rally) {
      const target = regroupTarget(s, player);
      if (target) {
        const ready = availableAttacks(s, actor);
        if (ready.tiles.some(t => !t.reaction &&
            forecast(attackLaw(s, ready.actor, target, t), target.hp).dealt > 0)) return 5 + endgame;
      }
    }
    if (vsCastilla && actor === commander && enemies.some(e => !e.activated && artillery(e))) {
      return endgame + 8 * keyThreat(s, actor, enemies).risk;
    }
    if (commander && (faction === 'castilla' || faction === 'keld') && actor !== commander) {
      // Перехватываем угрозу до её активации, если союзник уже может стрелять.
      const { attacker, risk } = keyThreat(s, commander, enemies);
      if (attacker && risk > 0.1) {
        const ready = availableAttacks(s, actor);
        const kill = Math.max(0, ...ready.tiles.filter(t => !t.reaction).map(t =>
          forecast(attackLaw(s, ready.actor, attacker, t), attacker.hp).kill));
        return endgame + 10 * risk * kill;
      }
    }
    if (faction === 'broomgar_horde' && actor.statuses.includes('hunger')) {
      const ready = availableAttacks(s, actor);
      const kills = ready.tiles.filter(t => !t.reaction && t.kind === 'meleeAttack')
        .flatMap(t => enemies.filter(e => !e.activated).map(e =>
          forecast(attackLaw(s, ready.actor, e, t), e.hp).kill));
      return endgame + 4 * Math.max(0, ...kills);
    }
    if (!protect || actor !== commander) return endgame;
    const danger = keyThreat(s, actor, enemies);
    // Дать заслону время перехватить атакующего. Переставляем лидера
    // вперёд в очереди только при высокой угрозе без готовой помощи.
    if (priory && (danger.risk < 0.65 || s.units.some(u => u !== actor && active(u) &&
        u.player === player && !u.activated && melee(u) && danger.attacker &&
        gap(s, u, danger.attacker) <= u.movement + 1))) return endgame;
    return endgame + 10 * danger.risk;
  }
  const [q, r] = cmd.type === 'promptOption' ? cmd.optionId.split(',').map(Number) : [];
  const to: HexCoord = cmd.type === 'move' ? cmd.to : { q: q!, r: r! };
  if (!Number.isFinite(to.q) || !Number.isFinite(to.r)) return 0;
  const moved = { ...actor, position: to };
  const allies = s.units.filter(u => u.player === player && active(u));
  const others = allies.filter(u => u !== actor);
  const near = (u: Unit) => gap(s, moved, u);
  let score = harvestMove(s, actor, moved) + exchange(s, moved, others, enemies) + protectCarrier(s, moved, others, enemies) +
    lateControl(s, moved, [...others, ...enemies], false);
  if (faction === 'keld' && mobile(actor) && !actor.isLeader) {
    // Оцениваем выход к изолированному флангу, пока остаётся время на удар.
    const board = { ...s, units: s.units.map(u => u.id === actor.id ? moved : u) };
    const attacks = availableAttacks(board, moved).tiles.filter(t => !t.reaction);
    const ready = enemies.filter(e => !e.activated);
    const danger = Math.max(0, ...ready.map(e => forecast(replyLaw(board, e, moved), moved.hp).kill));
    const pressure = Math.max(0, ...enemies.map(e => {
      const supported = others.some(a => !a.activated && gap(s, a, e) <= pace(a) + 1 && melee(a));
      const isolated = !ready.some(a => a !== e && gap(s, a, e) <= 2 && melee(a));
      const hit = Math.max(0, ...attacks.map(t => {
        const h = forecast(attackLaw(board, moved, e, t), e.hp);
        return h.dealt * 0.6 + h.kill * 3;
      }));
      return Math.min(4, hit) * (supported || isolated ? 1 : 0.4) +
        (melee(moved) && shooter(e) && near(e) === 1 && !e.activated ? 2 : 0);
    }));
    if (pressure > 0) score += pressure * (1 - danger) - 2 * danger;
    else if (!s.scenarioMarkers.some(m => m.carrierUnitId === actor.id || hexDistance(actor.position, m.position) <= 1) && s.turn <= 3 && !shooter(moved)) {
      const prey = enemies.filter(e => shooter(e) && !others.some(a => gap(s, a, e) === 1));
      if (prey.some(e => near(e) <= pace(moved) + 1 && gap(s, actor, e) > pace(moved) + 1))
        score += 2 * (1 - danger) - 3 * danger;
    }
  }
  if (faction === 'castilla') {
    // Прикрываем уязвимого стрелка со стороны ближайшего мобильного противника.
    const raiders = enemies.filter(e => !e.activated && melee(e) && (e.movement >= 4 || (e.runMovement ?? 0) >= 6));
    if (raiders.length) {
      const board = { ...s, units: s.units.map(u => u.id === actor.id ? moved : u) };
      if (shooter(moved) || actor.isLeader) {
        const risk = Math.max(0, ...raiders.map(e => {
          const hit = forecast(replyLaw(board, e, moved), moved.hp);
          const screened = others.some(a => melee(a) && near(a) <= 2 && gap(s, a, e) < near(e));
          return (hit.kill * 5 + hit.dealt * 0.55) * (screened ? 0.35 : 1);
        }));
        score -= Math.min(5, risk);
      } else if (melee(moved)) {
        const guard = others.some(a => (a.isLeader || shooter(a)) && near(a) <= 3 &&
          raiders.some(e => near(e) === 1 && gap(s, a, e) > 1 && gap(s, a, e) <= e.movement + 1));
        if (guard) score += 3 * (1 - positionRisk(board, player, moved, to).lethal);
      }
    }
    if (s.scenario === 'wildHunt' && actor.scenarioRole === 'huntTarget')
      score -= 6 * positionRisk(s, player, moved, to).lethal;
    if (!actor.isLeader && s.scenario === 'whirlwindHunter')
      score += Math.max(-2, Math.min(3, objectiveMove(s, moved, [...others, ...enemies])));
    if (!actor.isLeader && (s.scenario === 'exodus' || s.scenario === 'portals') &&
        !s.scenarioMarkers.some(m => m.carrierUnitId === actor.id)) {
      const escort = s.scenarioMarkers.find(m => m.carrierUnitId &&
        (m.kind === 'prisoner' || m.isCharge));
      const carrier = escort && s.units.find(u => u.id === escort.carrierUnitId);
      if (carrier && melee(moved)) {
        if (carrier.player !== player && near(carrier) === 1) score += 4;
        if (carrier.player === player && near(carrier) <= 2 && enemies.some(e => !e.activated &&
            gap(s, e, carrier) > near(e) && near(e) <= 2)) score += 3;
      }
    }
  }
  if (commander && (priory || faction === 'galiath')) {
    const leaderAt = actor === commander ? moved : commander;
    const board = { ...s, units: s.units.map(u => u.id === actor.id ? moved : u) };
    const threats = enemies.filter(e => !e.activated).map(e => {
      const law = replyLaw(board, e, leaderAt);
      const hit = forecast(law, leaderAt.hp);
      return { e, law, value: hit.kill * 3 + hit.dealt / leaderAt.hp };
    }).filter(t => t.value > 0).sort((a,b) => b.value - a.value).slice(0, 2);
    const risk = forecast(threats.reduce((p, t) => combineDamage(p, t.law), miss), leaderAt.hp);
    if (actor === commander && risk.kill > 0.1) {
      const holding = s.scenarioMarkers.some(m => m.carrierUnitId === actor.id ||
        (m.kind === 'common' && hexDistance(m.position, to) <= 1));
      score -= risk.kill * (holding && s.turn >= 5 ? 2 : 6);
    } else if (actor !== commander && melee(actor)) {
      const shields = (a: Unit, e: Unit) => gap(s, a, commander) <= 3 &&
        gap(s, a, e) < gap(s, commander, e) && gap(s, a, e) <= 2;
      for (const { e, value } of threats) {
        if (!melee(e) || others.some(a => a !== commander && melee(a) && shields(a, e))) continue;
        score += (Number(shields(moved, e)) - Number(shields(actor, e))) * Math.min(3, 2 * value);
      }
    }
  }
  if (counterThorn) {
    const predator = enemies.find(e => worm(e) && !e.activated && near(e) <= e.movement + 1);
    if (predator && (moved.isLeader || shooter(moved)) && !others.some(a => melee(a) &&
        gap(s, a, predator) === 1)) {
      const threat = forecast(replyLaw(s, predator, moved), moved.hp);
      score -= Math.min(6, threat.dealt + 4 * threat.kill);
    }
  }
  if (rally) {
    const target = regroupTarget(s, player);
    if (target && near(target) === 1 && melee(moved)) score += 4;
    else if (melee(moved) && enemies.some(e => near(e) === 1 && others.some(a =>
        melee(a) && gap(s, a, e) <= 2))) score += 2;
  }
  if (faction === 'keld' || faction === 'broomgar_horde' || faction === 'galiath' || (faction === 'engeln' &&
      (s.scenario === 'rescue' || s.scenario === 'whirlwindHunter'))) {
    score += objectiveMove(s, moved, [...others, ...enemies]);
  }
  if (vsCastilla && commander) {
    // Не посылаем лидера в одиночку под перекрёстный огонь. Штурмовая
    // группа может связать одно орудие, оставив второе свободным.
    const batteries = enemies.filter(e => !e.activated && artillery(e) &&
      !others.some(u => gap(s, u, e) === 1));
    if (batteries.length) {
      const engaged = melee(actor) && batteries.some(gun => near(gun) === 1);
      const exposed = batteries.filter(gun => near(gun) > 1 &&
        forecast(replyLaw(s, gun, moved), moved.hp).dealt > 0);
      if (actor === commander && exposed.length) {
        const covered = others.some(u => melee(u) && near(u) <= 3 &&
          exposed.some(gun => gap(s, u, gun) < near(gun)));
        if (!covered) score -= Math.min(6, exposed.length * 3);
      } else if (actor !== commander && engaged) {
        // Базовая тактика уже поощряет контакт. Дополнительный бонус
        // оправдан, если после перехвата не остаётся свободной батареи.
        if (batteries.every(gun => near(gun) === 1)) {
          const danger = positionRisk(s, player, moved, to);
          if (danger.lethal < 0.4 && danger.attackers <= 2) score += 2;
        }
      } else if (actor !== commander && near(commander) === 1 && exposed.length) {
        score -= 2;
      }
    }
  }
  if (protect && commander) {
    const { risk, attacker } = keyThreat(s, actor === commander ? moved : commander, enemies);
    if (priory && attacker && risk >= 0.15) {
      const screened = others.some(u => u !== commander && melee(u) && gap(s, u, commander) <= 3 &&
        gap(s, u, attacker) < gap(s, commander, attacker));
      if (actor === commander && !others.some(u => melee(u) && near(u) <= 3 &&
          gap(s, u, attacker) < near(attacker))) score -= 2 + 4 * risk;
      if (actor !== commander && melee(actor) && !screened && near(commander) <= 3 &&
          near(attacker) < gap(s, commander, attacker)) score += 3 + 3 * risk;
    }
    if (actor === commander && (!priory || risk >= 0.15)) {
      const exposed = enemyFaction === 'krigmark' || moved.stateMarkers.includes('poisoned');
      score -= risk * (exposed ? 15 : 10);
      if (attacker && near(attacker) <= 5 && !others.some(u => melee(u) && near(u) <= 3 &&
          gap(s, u, attacker) < near(attacker))) score -= risk * 5;
    } else if (actor !== commander && attacker && risk >= 0.15 && melee(actor) && near(attacker) === 1) score += 2 + risk * 4;
  }
  if (faction === 'engeln' && s.scenario === 'wildHunt' && actor.scenarioRole === 'huntTarget') {
    const risk = positionRisk(s, player, moved, to);
    score -= 10 * risk.lethal + Math.min(3, risk.threat);
  }
  if (commander) score += commandMission(s, actor, moved, commander);
  score += breakthroughGain(s, actor, moved, others);
  if (s.scenario === 'breakthrough' && (faction === 'galiath' || faction === 'keld' || faction === 'broomgar_horde')) score += escort(s, moved, allies, enemies);
  if (faction === 'engeln' && enemyFaction === 'chasm' && shooter(actor)) {
    const swarm = enemies.filter(e => !e.activated && near(e) <= 4).length;
    if (swarm >= 2) score -= Math.min(6, swarm * 1.5);
  }
  const touching = enemies.filter(e => near(e) === 1);
  switch (faction) {
    case 'castilla':
      if (commander) score += secondLine(s, actor, moved, commander) + castilianCover(s, actor, moved, commander);
      if (commander && screenedLeader(commander) && !torres(commander) && s.turn <= 2) {
        const leaderAt = actor === commander ? moved : commander;
        for (const enemy of enemies.filter(e => !e.activated)) {
          const threat = forecast(replyLaw(s, enemy, leaderAt), leaderAt.hp);
          if (!threat.dealt) continue;
          const guards = (a: Unit) => a.id !== commander.id && melee(a) &&
            gap(s, a, leaderAt) <= 3 && gap(s, a, enemy) < gap(s, leaderAt, enemy);
          if (others.some(guards)) continue;
          const value = Math.min(4, threat.dealt + 4 * threat.kill);
          if (actor === commander) score -= value;
          else if (guards(moved)) score += value;
        }
      }
      if (commander === actor) {
        const danger = positionRisk(s, player, moved, to);
        if (danger.attackers) {
          const covered = others.some(a => melee(a) && near(a) <= 3 &&
            enemies.some(e => !e.activated && gap(s, a, e) < near(e)));
          score -= Math.min(7, danger.threat * (covered ? 0.4 : 1) + 2 * Math.max(0, danger.attackers - 1));
        }
        if (enemies.some(artillery)) score -= salvoRisk(s, moved);
      } else if (commander && melee(actor)) {
        const { attacker, risk } = keyThreat(s, commander, enemies);
        if (attacker && near(attacker) === 1 && !others.some(a => a !== commander &&
            melee(a) && gap(s, a, attacker) === 1)) score += 2 + 4 * risk;
      }
      if (commander && actor !== commander && melee(actor) && near(commander) <= 3 &&
          enemies.some(e => !e.activated && near(e) < gap(s, commander, e) && gap(s, commander, e) <= 5)) score += 3;
      if (artillery(actor)) {
        if (touching.length) score -= 4;
        else if (others.some(u => melee(u) && near(u) <= 3 && enemies.some(e => gap(s, u, e) < near(e)))) score += 2;
      } else if (melee(actor) && touching.some(e => others.some(g => artillery(g) && gap(s, e, g) <= 4))) score += 3;
      break;
    case 'chasm':
      if (!actor.isLeader && melee(actor)) {
        // Второй боец поддерживает контакт, первый связывает стрелка.
        const open = enemies.filter(e => !e.activated && (shooter(e) || e.isLeader));
        if (touching.some(e => !shooter(e) && others.some(a => melee(a) && gap(s, a, e) === 1))) score += 3;
        else if (!touching.length && open.length) {
          const distance = (u: Unit) => Math.min(...open.map(e => gap(s, u, e)));
          const advance = distance(actor) - distance(moved);
          if (advance > 0 && others.some(a => melee(a) && near(a) <= 3)) {
            score += Math.min(3, advance) * (1 - positionRisk(s, player, moved, to).lethal);
          }
        }
      }
      if (!actor.isLeader && actor.points <= 20 && touching.some(e => shooter(e) &&
          !others.some(u => gap(s, u, e) === 1))) score += 4;
      break;
    case 'priory_of_hope':
      if (melee(actor) && touching.some(e => others.some(u => gap(s, u, e) === 1))) score += 2;
      break;
    case 'broomgar_horde':
      if (commander) score += packMove(s, actor, moved, commander);
      if (commander && /^Курош(?: |$)/i.test(commander.name) && !commander.activated &&
          commander.attackTiles.some(t => /ЗАПАС ЕДЫ/i.test(t.name) && t.range >= 3) &&
          actor !== commander && melee(actor) && actor.keywords?.some(k => /Брумгар/i.test(k))) {
        const protectedNow = gap(s, actor, commander) <= 3;
        const fighting = touching.length > 0;
        const hungry = actor.statuses.includes('hunger');
        if (near(commander) <= 3 && !actor.statuses.includes('rampage') &&
            (fighting || actor.hp < actor.maxHp)) score += fighting && hungry ? 1 : 2;
        if (protectedNow && near(commander) > 3 && fighting && !hungry &&
            !others.some(a => melee(a) && near(a) <= 2)) {
          score -= Math.min(4, positionRisk(s, player, moved, to).lethal * 6);
        }
      }
      if (melee(actor) && touching.length) {
        const supported = touching.some(e => others.some(u => melee(u) && (gap(s, u, e) === 1 ||
          (!u.activated && gap(s, u, e) <= u.movement + 1))));
        if (supported) score += 3;
        else if (others.length) score -= Math.min(7, 9 * positionRisk(s, player, moved, to).lethal);
      }
      if (actor.linkGroupId && others.some(u => u.linkGroupId === actor.linkGroupId && near(u) <= 3)) score += 2;
      else if (melee(actor) && touching.length && others.some(u => near(u) <= 3 && melee(u))) score += 1.5;
      break;
    case 'keld':
      if (commander && actor !== commander && melee(actor)) {
        const danger = keyThreat(s, commander, enemies);
        if (danger.attacker && near(danger.attacker) === 1 &&
            !others.some(a => a !== commander && gap(s, a, danger.attacker!) === 1)) {
          score += Math.min(5, 1 + danger.risk * 6);
        }
      }
      if (shooter(actor) && !touching.length && enemies.some(e => actor.attackTiles.some(t =>
          t.kind === 'rangedAttack' && !t.reaction && attackDistance(moved, e, s.hexsonCenters, 'ranged') <= t.range &&
          forecast(attackLaw(s, moved, e, t), e.hp).dealt > 0))) {
        const risk = positionRisk(s, player, moved, to);
        const covered = others.some(u => melee(u) && near(u) <= 3 &&
          enemies.some(e => gap(s, u, e) < near(e)));
        score += Math.max(0, 3 - risk.threat) + (covered ? 2 : 0) - 5 * risk.lethal;
      } else if (melee(actor) && touching.some(e => !e.activated &&
          others.some(u => shooter(u) && gap(s, u, e) <= 4))) {
        score += 3;
      }
      break;
    case 'krigmark':
      if (melee(actor) && touching.some(e => e.stateMarkers.includes('poisoned'))) score += 3;
      break;
  }
  return score;
};
