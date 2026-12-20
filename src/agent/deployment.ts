import { canSeeInState, type GameState } from '../store/gameStore';
import { hexDistance, hexKey } from '../lib/hex';
import { reachableAnchors, unitFootprint, footprintsOverlap } from '../lib/footprint';
import { effectiveMovement, effectiveRunMovement } from '../lib/stateMarkers';
import { footprintHazardContacts, movementProfile, unitInWhirlwind } from '../lib/movementRules';
import type { PlayerId, Unit } from '../types/game';
import { replyLaw } from './sequence';
import { combineDamage, forecast, miss } from './odds';
import { blocksLeaderExit } from './tactics';
import { deploymentPlacements } from './legal';

type Front = GameState['deploymentZones'][number];

// На закрытой расстановке проверяем огонь с флангов и центра чужой зоны.
// Позиции невыставленных врагов не читаем. Повторные маршруты к одной
// клетке с той же ориентацией используют один расчёт видимости.
const leaderEvaluator = (state: GameState, leader: Unit, front: Front) => {
  const shooters = state.units.filter(u => u.player !== leader.player && !u.dead && u.hp > 0 &&
    !u.reserve && !u.isItem && !u.flankReady && !u.ambushReady && !u.activated &&
    u.attackTiles.some(t => t.kind === 'rangedAttack' && !t.reaction &&
      !(t.oneShot && u.stateMarkers.includes('discharged'))));
  const sources = shooters.filter(u => u.deployed);
  const pending = shooters.find(u => !u.deployed);
  if (pending) {
    const sectors = front.hexsons;
    for (const index of new Set([0, Math.floor(sectors.length / 2), sectors.length - 1])) {
      sources.push({ ...pending, position: sectors[index], deployed: true });
    }
  }
  const cover = new Map<string, number>();
  const shelter = (unit: Unit) => {
    if (!sources.length || unit.size === 'huge') return 0;
    const key = hexKey(unit.position) + ':' + unit.orientation;
    const known = cover.get(key);
    if (known !== undefined) return known;
    const hidden = sources.filter(gun => canSeeInState(state, gun, unit).inDefenderBlindZone).length;
    const value = hidden / sources.length;
    cover.set(key, value);
    return value;
  };
  const occupied = state.units.filter(u => u.id !== leader.id && u.deployed && !u.dead && !u.reserve)
    .map(u => unitFootprint(u, state.hexsonCenters));
  const depth = (u: Unit) => Math.min(...front.hexsons.map(h => hexDistance(h, u.position)));
  return (placed: Unit) => {
    const terrain = state.terrain.get(hexKey(placed.position));
    const step = placed.canStep === false ? 0 : effectiveMovement(placed, terrain);
    const run = placed.canRun === false ? 0 : effectiveRunMovement(placed, terrain);
    const hidden = shelter(placed);
    // В первой волне учитываем только выставленных стрелков. Три образца
    // позиции ещё не выставленного орудия не означают три выстрела.
    const salvo = shooters.filter(u => u.deployed).reduce((law, u) => {
      const tiles = u.attackTiles.filter(t => t.kind === 'rangedAttack' && !t.reaction);
      return combineDamage(law, replyLaw(state, { ...u, attackTiles: tiles }, placed));
    }, miss);
    const lethal = forecast(salvo, placed.hp).kill;
    const exposure = lethal * 3;
    if (!step && !run) return 2 * hidden - exposure;
    const route = movementProfile(state, placed);
    const safe = (hex: Unit['position']) => !footprintHazardContacts(state, placed, hex).length &&
      !unitInWhirlwind(state, { ...placed, position: hex });
    // Короткий выход за одно действие. Не рассчитываем на выталкивание союзников.
    const options = reachableAnchors(placed.position, Math.min(3, step || run), route.step,
      route.isAnchor, h => safe(h) && route.canPass(h), h => {
        if (!safe(h) || !route.canStop(h)) return false;
        const footprint = unitFootprint({ ...placed, position: h }, state.hexsonCenters);
        return !occupied.some(other => footprintsOverlap(footprint, other));
      });
    if (!options.length) return 1.5 * hidden - 2 - exposure;
    const origin = depth(placed);
    let forward = false;
    let retreat = false;
    let protectedExit = 0;
    let sheltered = 0;
    for (const position of options) {
      const moved = { ...placed, position };
      const distance = depth(moved);
      if (distance < origin) forward = true;
      if (distance > origin) retreat = true;
      const protection = shelter(moved);
      if (protection > 0) sheltered++;
      protectedExit = Math.max(protectedExit, protection);
    }
    const slow = step < 3 && route.step === 'hex';
    const reliability = Math.min(1, sheltered / 3) * (1 - lethal);
    return hidden * (slow ? 1.8 : 1.2) + protectedExit * reliability * (step ? 0.55 : 0.25) - exposure -
      (forward ? 0 : slow ? 1.4 : 0.65) - (retreat ? 0 : 0.35);
  };
};

const evaluations = new WeakMap<GameState, Map<string, ReturnType<typeof leaderEvaluator>>>();
export const leaderPositionScore = (state: GameState, placed: Unit) => {
  const front = state.deploymentZones.find(z => z.player && z.player !== placed.player);
  if (!placed.isLeader) return blocksLeaderExit(state, placed) ? -2 : 0;
  if (!front?.hexsons.length) return 0;
  let cache = evaluations.get(state);
  if (!cache) evaluations.set(state, cache = new Map());
  let score = cache.get(placed.id);
  if (!score) {
    score = leaderEvaluator(state, placed, front);
    cache.set(placed.id, score);
  }
  return score(placed);
};

export const deploymentZoneScore = (state: GameState, player: PlayerId, id: string) => {
  const leader = state.units.find(u => u.player === player && u.isLeader && !u.dead);
  const front = state.deploymentZones.find(z => z.id !== id);
  if (!leader || !front?.hexsons.length) return 0;
  const board = { ...state, deploymentZones: state.deploymentZones.map(z =>
    z.id === id ? { ...z, player } : z) };
  const score = leaderEvaluator(board, leader, front);
  const anchors = new Map<string, number>();
  for (const { hex, orientation } of deploymentPlacements(board, leader)) {
    const placed = { ...leader, position: hex, orientation, deployed: true, reserve: false };
    if (unitInWhirlwind(board, placed) || footprintHazardContacts(board, placed, hex).length) continue;
    const key = hexKey(hex);
    anchors.set(key, Math.max(anchors.get(key) ?? -Infinity, score(placed)));
  }
  // Одна удачная клетка может понадобиться связке или крупной миниатюре.
  const best = [...anchors.values()].sort((a, b) => b - a).slice(0, 3);
  return best.length ? best.reduce((sum, value) => sum + value, 0) / best.length : -3;
};
