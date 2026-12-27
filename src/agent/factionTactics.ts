import { attackDistance, isHexsonMover, minHexDistanceBetween, unitFootprint } from '../lib/footprint';
import { hexDistance, hexKey, hexsonDistance, hexsonOf, hexsonStepDistance } from '../lib/hex';
import { canSeeInState, MAX_TURNS, type GameState } from '../store/gameStore';
import type { HexCoord, Unit } from '../types/game';
import { openingLane, approachDistance } from './approach';
import { attackLaw, replyLaw } from './sequence';
import { combineDamage, forecast } from './odds';
import { positionRisk } from './tactics';
import type { AgentCommand, AgentPrompt } from './types';

const onBoard = (u: Unit) =>
  u.deployed && !u.reserve && !u.underground && !u.dead && u.hp > 0 && !u.isItem;

// Сотрясение поражает всех вытолкнутых, включая своих. При пустом
// выходе сокращаем дистанцию до следующего удара.
const emergence = (s: GameState, moved: Unit, others: Unit[]) => {
  const body = unitFootprint(moved, s.hexsonCenters);
  let score = 0;
  let gap = Infinity;
  for (const other of others) {
    const d = minHexDistanceBetween(body, unitFootprint(other, s.hexsonCenters));
    if (other.player === moved.player) {
      if (!d) score -= other.isLeader || other.hp <= 3 ? 18 : 10;
      continue;
    }
    gap = Math.min(gap, d);
    if (!d) score += 12 + (other.hp <= 3 ? 2 : 0) + (other.isLeader ? 3 : 0);
    else if (attackDistance(moved, other, s.hexsonCenters, 'melee') <= 1) score += 2;
  }
  return score - Math.min(20, gap) * 0.45;
};

// В Прорыве засчитывается только лучший след. Остальные продолжают бой.
const runner = (s: GameState, actor: Unit, friends: Unit[]) => {
  const zone = s.deploymentZones.find(z => z.player && z.player !== actor.player)?.hexsons;
  if (!zone?.length || actor.isLeader) return;
  const distance = (u: Unit) => Math.min(...unitFootprint(u, s.hexsonCenters).hexsons
    .flatMap(a => zone.map(b => hexsonStepDistance(a, b))));
  const rank = (u: Unit) => distance(u) - Math.min(3, (u.runMovement ?? u.movement) /
    (isHexsonMover(u.size) ? 1 : 3)) * 0.65;
  const first = friends.filter(u => !u.isLeader && u.canRun !== false && u.scenarioArtifact !== 'cursedHorn')
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))[0];
  if (actor !== first || friends.some(u => u !== actor && !distance(u))) return;
  return distance;
};

const capture = (s: GameState, moved: Unit, others: Unit[]) => {
  if (s.scenario !== 'domination' || moved.isLeader) return 0;
  const occupies = (u: Unit, center: HexCoord) => unitFootprint(u, s.hexsonCenters).hexsons
    .some(c => hexKey(c) === hexKey(center));
  let best = 0;
  for (const m of s.scenarioMarkers) {
    if (m.kind !== 'common' || m.owner === moved.player) continue;
    const center = hexsonOf(m.position, s.hexsonCenters);
    if (others.some(u => occupies(u, center))) continue;
    const gain = occupies(moved, center) ? (s.turn % 2 ? 6 : 12)
      : Math.max(0, 4 - hexDistance(moved.position, center) * 0.5);
    best = Math.max(best, gain);
  }
  return best;
};

// Учитываем реальный шанс нанести урон, а не только дальность.
const firingValue = (s: GameState, actor: Unit, foes: Unit[]) => {
  let best = 0;
  for (const tile of actor.attackTiles) {
    if (tile.reaction || tile.kind !== 'rangedAttack') continue;
    for (const enemy of foes) {
      const { dealt, kill } = forecast(attackLaw(s, actor, enemy, tile), enemy.hp);
      best = Math.max(best, dealt + kill * (enemy.isLeader ? 5 : 2));
    }
  }
  return best;
};

// При дальнобойном командире сохраняем линию огня за заслоном.
// Для ближней поддержки важнее успеть выстрелить до ответа.
const longRange = (leader?: Unit) => leader?.attackTiles.some(
  t => !t.reaction && t.kind === 'rangedAttack' && t.range >= 3,
);

// Считаем две последовательные ответные активации, включая двух
// стрелков или двух бойцов ближнего боя. Одного врага нельзя учесть дважды.
const leaderDanger = (s: GameState, leader: Unit, foes: Unit[]) => {
  const threats = foes.filter(e => !e.activated).map(enemy => {
    const law = replyLaw(s, enemy, leader);
    return { enemy, law, ...forecast(law, leader.hp) };
  }).filter(t => t.dealt > 0).sort((a, b) => b.kill - a.kill || b.dealt - a.dealt);
  let kill = threats[0]?.kill ?? 0;
  for (let i = 0; i < threats.length; i++) {
    for (let j = 0; j < i; j++) {
      kill = Math.max(kill, forecast(combineDamage(threats[i]!.law, threats[j]!.law), leader.hp).kill);
    }
  }
  return { kill, attacker: threats[0]?.enemy };
};

const wormPriority = (s: GameState, actor: Unit) => {
  const surface = actor.attackTiles.find(t => t.kind === 'surface');
  if (!surface) return 0;
  const origin = actor.burrowOrigin ?? actor.position;
  const enemies = s.units.filter(u => u.player !== actor.player && onBoard(u));
  const inReach = enemies.some(e => !e.activated && unitFootprint(e, s.hexsonCenters).hexsons.some(
    h => hexsonDistance(h, hexsonOf(origin, s.hexsonCenters)) <= surface.range));
  return inReach ? 10 : 0;
};

export const factionTactics = (s: GameState, prompt: AgentPrompt, cmd: AgentCommand): number => {
  if (cmd.type === 'deployUnit') {
    const unit = s.units.find(u => u.id === cmd.unitId);
    if (!unit || !['blackthorn', 'engeln', 'galiath'].includes(unit.faction)) return 0;
    return openingLane(s, { ...unit, position: cmd.hex, orientation: cmd.orientation ?? unit.orientation });
  }
  if (cmd.type === 'beginActivation') {
    const unit = s.units.find(u => u.id === cmd.unitId);
    if (unit?.faction === 'blackthorn' && unit.underground) return wormPriority(s, unit);
    if (unit?.faction === 'engeln' && unit.isLeader && onBoard(unit)) {
      const foes = s.units.filter(u => u.player !== unit.player && onBoard(u));
      return leaderDanger(s, unit, foes).kill * 12;
    }
    if (!unit?.isLeader || unit.faction !== 'galiath' || longRange(unit) || !onBoard(unit)) return 0;
    const shot = firingValue(s, unit, s.units.filter(u => u.player !== unit.player && onBoard(u)));
    if (!shot) return 0;
    const risk = positionRisk(s, unit.player, unit, unit.position);
    return Math.min(7, shot + risk.attackers * 2);
  }
  const surface = prompt.kind === 'surface';
  const option = cmd.type === 'promptOption' && (surface || prompt.payload?.purpose === 'moveDestination');
  if (!option && cmd.type !== 'move' && cmd.type !== 'selectAction') return 0;
  const actor = s.units.find(u => u.id === s.activation?.unitId);
  if (!actor || actor.player !== prompt.player) return 0;
  const leader = s.units.find(u => u.player === actor.player && u.isLeader);
  const faction = leader?.faction ?? actor.faction;
  if (faction !== 'blackthorn' && faction !== 'engeln' && faction !== 'galiath') return 0;
  const friends = s.units.filter(u => u.player === actor.player && onBoard(u));
  const sprint = s.scenario === 'breakthrough' && runner(s, actor, friends);
  if (cmd.type === 'selectAction') {
    if (faction === 'blackthorn' && actor.attackTiles.some(t => t.id === cmd.actionId && t.kind === 'burrow')) {
      if (s.turn >= MAX_TURNS || s.scenarioMarkers.some(m => m.carrierUnitId === actor.id) ||
        (s.scenario === 'breakthrough' && s.turn >= MAX_TURNS - 1)) return -12;
      const targets = s.units.filter(u => u.player !== actor.player && onBoard(u));
      if (!targets.length || targets.some(e => attackDistance(actor, e, s.hexsonCenters, 'melee') <= 1)) return -3;
      return 6;
    }
    if (sprint && faction === 'galiath' && cmd.actionId === 'run') {
      return sprint(actor) === 0 ? -6 : s.turn >= MAX_TURNS - 1 ? 14 : 8;
    }
    return sprint && cmd.actionId === 'run' && sprint(actor) > 0 ? 5 : 0;
  }
  const [q, r] = option ? cmd.optionId.split(',').map(Number) : [];
  const to = cmd.type === 'move' ? cmd.to : { q: q!, r: r! };
  if (!Number.isFinite(to.q) || !Number.isFinite(to.r)) return 0;
  const moved = { ...actor, position: to, underground: false,
    orientation: surface ? actor.burrowOriginOrientation ?? actor.orientation : actor.orientation };
  const others = s.units.filter(u => u !== actor && onBoard(u));
  const foes = others.filter(u => u.player !== actor.player);
  let score = capture(s, moved, others);
  if (sprint) score += (sprint(actor) - sprint(moved)) * (s.turn === MAX_TURNS ? 13 : 7);
  if (sprint && faction === 'galiath' && actor.size === 'infantry') {
    const gain = approachDistance(s, actor, actor.position) - approachDistance(s, actor, to);
    const risk = positionRisk(s, actor.player, actor, to);
    score += gain * (s.turn === MAX_TURNS ? 3 : 1.6) - risk.lethal * 7;
    if (sprint(moved) === 0) score += 5;
  }
  if (surface) return score + emergence(s, moved, others);
  if (!foes.length) return score;

  // Для построения измеряем просвет между краями следов в Гексах,
  // независимо от размера телохранителя и командира.
  const gap = (a: Unit, b: Unit) => minHexDistanceBetween(
    unitFootprint(a, s.hexsonCenters), unitFootprint(b, s.hexsonCenters));
  const nearest = (u: Unit) => Math.min(...foes.map(e => gap(u, e)));
  if (faction === 'blackthorn') {
    // Стайная атака: подводим бойцов к уже связанному врагу.
    if (!actor.isLeader && !sprint && foes.some(e => gap(moved, e) === 1 &&
      friends.some(u => u !== actor && gap(u, e) === 1))) score += 3;
    return score;
  }
  if (faction === 'galiath' && !longRange(leader)) {
    if (!sprint && actor.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction)) {
      const risk = positionRisk(s, actor.player, actor, to);
      const retreat = s.activation?.usage.attackUsed;
      const shot = retreat && s.turn === MAX_TURNS ? 0 : firingValue(s, moved, foes);
      const danger = risk.lethal * 5 + risk.attackers + risk.threat * 0.6;
      score += Math.min(4, shot * (retreat ? 0.6 : 1.5)) -
        Math.min(9, danger * (actor.isLeader ? 1.5 : 0.6));
    } else if (!actor.isLeader && leader && onBoard(leader) && !sprint &&
      foes.some(e => !e.activated && gap(e, leader) <= 5 && gap(moved, e) === 1)) {
      score += 3;
    }
    return score;
  }
  if (faction === 'engeln' && leader && onBoard(leader) && !sprint) {
    const { kill, attacker } = leaderDanger(s, actor === leader ? moved : leader, foes);
    if (actor === leader) score -= kill * 11;
    else if (attacker && kill > 0.1 && actor.attackTiles.some(t => t.kind === 'meleeAttack')) {
      if (gap(moved, attacker) === 1) score += 2 + kill * 4;
      else if (gap(moved, leader) <= 3 && gap(moved, attacker) < gap(leader, attacker)) score += kill * 3;
    }
  }
  if (leader && onBoard(leader) && leader.hp <= 8 && !sprint) {
    const danger = nearest(leader);
    if (actor === leader) {
      const d = nearest(moved);
      const screen = friends.some(u => u !== actor && gap(moved, u) <= 3 && nearest(u) < d);
      if (screen && d <= 9) score += 2;
      if (d <= 6) {
        const risk = positionRisk(s, actor.player, actor, to);
        score -= Math.min(8, risk.lethal * 6 + (screen ? 0 : risk.attackers * 1.5));
      }
    } else if (danger <= 8 && actor.hp >= 4 && gap(moved, leader) <= 3 &&
      foes.some(e => gap(leader, e) === danger && gap(moved, e) < danger)) {
      score += faction === 'engeln' ? 3 : 2;
    }
  }
  if (faction === 'galiath' && s.turn < MAX_TURNS) {
    const range = Math.max(0, ...actor.attackTiles.filter(t => t.kind === 'rangedAttack' && !t.reaction)
      .map(t => t.range ?? 0));
    if (range && nearest(moved) > 1 && foes.some(e =>
      attackDistance(moved, e, s.hexsonCenters, 'ranged') <= range && canSeeInState(s, moved, e).visible)) {
      score += nearest(moved) >= 4 ? 4 : 2;
    }
  }
  return score;
};
