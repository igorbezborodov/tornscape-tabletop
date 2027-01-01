import { hexKey } from '../lib/hex';
import { isCoverTerrain } from '../types/game';
import type { GameState } from '../store/gameStore';
import type { Unit } from '../types/game';
import { unitsAdjacent, unitDistance } from '../lib/footprint';
import { combineDamage, forecast, miss } from './odds';
import { attackLaw, replyLaw } from './sequence';
import { availableAttacks } from './tactics';

export const zealot = (u: Unit) => u.isLeader && u.faction === 'castilla' && /^Торкемад(?:,| |$)/i.test(u.name);
const live = (u: Unit) => u.deployed && !u.reserve && !u.underground && !u.dead && u.hp > 0 && !u.isItem;
const gunner = (u: Unit) => u.attackTiles.some(t => !t.reaction && t.kind === 'rangedAttack' && t.damage);

// Отсекаем стрелков, которых уже связал союзник. Штурмовое оружие
// при этом достаёт соседнюю цель, а Высокий может стрелять поверх.
export function crossfire(s: GameState, leader: Unit) {
  const board = { ...s, units: s.units.map(u => u.id === leader.id ? leader : u) };
  const enemies = board.units.filter(u => live(u) && u.player !== leader.player && !u.activated && gunner(u));
  const threats = enemies.map(enemy => {
    const engaged = board.units.some(a => live(a) && a.player === leader.player &&
      unitsAdjacent(a, enemy, board.hexsonCenters));
    const high = enemy.abilities?.some(a => a.name === 'ВЫСОКИЙ');
    const guns = enemy.attackTiles.filter(t => t.kind === 'rangedAttack' && !t.reaction &&
      (!engaged || high || (t.assault && unitsAdjacent(leader, enemy, board.hexsonCenters))));
    const law = guns.length ? replyLaw(board, { ...enemy, attackTiles: guns }, leader) : miss;
    return { enemy, law, ...forecast(law, leader.hp) };
  }).filter(x => x.dealt > 0).sort((a,b) => b.kill - a.kill || b.dealt - a.dealt);
  let lethal = threats[0]?.kill ?? 0;
  let pair = threats.slice(0, 2);
  for (const [i,a] of threats.entries()) for (const b of threats.slice(i + 1)) {
    const kill = forecast(combineDamage(a.law, b.law), leader.hp).kill;
    if (kill > lethal) { lethal = kill; pair = [a,b]; }
  }
  return { lethal, pair, loss: pair.reduce((n,x) => n + x.dealt, 0) };
}

export const facingBattery = (s: GameState, actor: Unit) => actor.faction === 'castilla' &&
  actor.isLeader && /Торрес/.test(actor.name) && s.units.some(u => u.isLeader &&
    u.player !== actor.player && (u.faction === 'krigmark' ||
      s.units.filter(e => live(e) && e.player !== actor.player && gunner(e)).length >= 2));

export function batteryDeployment(s: GameState, placed: Unit) {
  if (!facingBattery(s, placed) && !zealot(placed)) return 0;
  const terrain = s.terrain.get(hexKey(placed.position));
  const cover = terrain && isCoverTerrain(terrain.type) ? 3 : 0;
  const { lethal, loss, pair } = crossfire(s, placed);
  return cover - 8 * lethal - Math.min(5, loss) - (pair.length === 2 ? 2 : 0);
}

export function castilianCover(s: GameState, actor: Unit, moved: Unit, commander: Unit) {
  const ranged = zealot(commander);
  const axe = facingBattery(s, commander);
  if (!ranged && !axe) return 0;
  const leader = actor === commander ? moved : commander;
  const { lethal, pair, loss } = crossfire(s, leader);
  if (actor !== commander) {
    if (!actor.attackTiles.some(t => t.kind === 'meleeAttack' && !t.reaction)) return 0;
    return pair.some(x => unitsAdjacent(moved, x.enemy, s.hexsonCenters))
      ? Math.min(7, 2 + lethal * 6 + loss * 0.4) : 0;
  }
  const penalty = lethal * 10 + Math.min(5, loss) * (pair.length > 1 ? 1 : 0.5);
  if (axe) {
    const danger = pair.length > 1 || lethal > 0.25;
    const intercept = pair.some(t => unitsAdjacent(leader, t.enemy, s.hexsonCenters));
    const protectedStrike = !intercept && s.units.some(e => live(e) && e.player !== actor.player &&
      gunner(e) && unitDistance(leader, e, s.hexsonCenters) === 2 &&
      s.units.some(a => live(a) && a.player === actor.player && a.id !== actor.id &&
        unitsAdjacent(a, e, s.hexsonCenters)));
    return (protectedStrike ? 4 * (1 - lethal) : 0) - penalty - (danger && !intercept ? 4 : 0);
  }
  const foes = s.units.filter(u => live(u) && u.player !== leader.player);
  const ready = availableAttacks(s, leader);
  const shot = ready.tiles.some(t => t.kind === 'rangedAttack' && !t.reaction &&
    foes.some(e => forecast(attackLaw(s, leader, e, t), e.hp).dealt > 0));
  const close = foes.some(e => !e.activated && unitDistance(leader, e, s.hexsonCenters) <= 2);
  const pure = /Ревнитель Чистоты/i.test(leader.name);
  const terrain = s.terrain.get(hexKey(moved.position));
  const cover = terrain && isCoverTerrain(terrain.type) && foes.some(gunner);
  const supported = foes.some(e => unitDistance(leader, e, s.hexsonCenters) <= 2 &&
    s.units.some(a => live(a) && a.player === actor.player && a.id !== leader.id &&
      unitsAdjacent(a, e, s.hexsonCenters)));
  // Ревнитель сохраняет дистанцию. Другой Торкемад может остаться
  // у связанного врага, если напарник прикрывает его от ответа.
  const exposed = close && (pure || !supported || lethal > 0.2);
  return ((shot && !exposed ? (pure ? 5 : 3) : 0) + (cover && shot ? 2 : 0)) *
    (1 - lethal) - (exposed ? 4 : 0) - penalty;
}
