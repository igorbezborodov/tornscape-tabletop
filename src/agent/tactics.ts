import {
  MAX_TURNS, masterOfTricksBonus, officerCandidatesFor, autoActivationCompanionsFor, rushFollowUpTiles, attackZone, canSeeInState, autoMovePathFor, canPerformFreeAttack, counterOptionsFor, freeAttackChoicesFor,
  godCardTargetCandidates, godCardCost, specialActionAvailable, type GameState,
} from '../store/gameStore';
import {
  specialActionCategory, specialActionCost, specialActionTargets, specialCleanseMarkers,
} from '../lib/specialActions';
import { movementProfile, footprintHazardContacts } from '../lib/movementRules';
import { canReceiveStateMarker, effectiveMovement, effectiveRunMovement } from '../lib/stateMarkers';
import { actionById, actionsFor, checkActionLegality } from '../lib/actions';
import { hexDistance, hexKey, hexNeighbors, hexsonNeighbors, hexsonOf } from '../lib/hex';
import {
  attackDistance, anchorPathBetween, minHexDistanceBetween, regionAttackHexesForOrientation, regionAttackOrientations, footprintsOverlap, reachableAnchors, unitDistance, unitFootprint, unitsAdjacent,
} from '../lib/footprint';
import { damageLaw, combineDamage, forecast, miss, pool, type DamageLaw } from './odds';
import { attackLaw, activationBudget, replyLaw, enemyThreat, expectedDamageOf } from './sequence';
import { hasDustShield, hasDefenseMask, hasMachineImmunity, hasWalkingArmor, officerKeywords, flightLevel, highPlatformLevel, hasAbility, hasKeyword, hasScenarioArtifact } from '../lib/abilities';
import { scoreForecast } from './scoreForecast';
import { scoreMatch } from '../lib/scenarios';
import type { ActionTile, GodCardInput, HexCoord, PlayerId, Unit } from '../types/game';

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

const other = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

export type EnemyProfile = {
  formation: 'ranged' | 'assault' | 'mixed';
  ranged: number;
  melee: number;
  maxRangedRange: number;
  maxDamage: number;
  leaders: number;
  totalPoints: number;
};

/** Краткий разбор ростера оппонента по видимым миниатюрам. */
export const enemyProfileFor = (
  state: GameState,
  player: PlayerId,
): EnemyProfile => {
  const enemies = state.units.filter(
    unit => unit.player !== player && !unit.isItem && alive(unit),
  );
  const ranged = enemies.filter(hasShot);
  const melee = enemies.filter(unit =>
    (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack'),
  );
  return {
    formation: ranged.length * 2 > enemies.length ? 'ranged' :
      melee.filter(unit => !hasShot(unit)).length * 2 > enemies.length ? 'assault' : 'mixed',
    ranged: ranged.length,
    melee: melee.length,
    maxRangedRange: ranged.reduce(
      (best, unit) =>
        Math.max(
          best,
          ...(unit.attackTiles ?? [])
            .filter(tile => tile.kind === 'rangedAttack')
            .map(tile => tile.range),
        ),
      0,
    ),
    maxDamage: enemies.reduce(
      (best, unit) =>
        Math.max(
          best,
          ...(unit.attackTiles ?? [])
            .filter(tile => tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack')
            .map(tile => tile.damage ?? 0),
        ),
      0,
    ),
    leaders: enemies.filter(unit => unit.isLeader).length,
    totalPoints: enemies.reduce((sum, unit) => sum + unit.points, 0),
  };
};

/**
 * Ожидаемая угроза Гексу: сколько урона враги смогут нанести сейчас или
 * следующим ходом, с учётом дальности, видимости и Укрытия.
 */
export const positionRisk = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: { q: number; r: number },
  support?: ReadonlySet<Unit>,
) => {
  const hypothetical = { ...unit, position: hex };
  let threat = 0;
  let attackers = 0;
  let unsupported = 0;
  let lethal = 0;
  for (const enemy of state.units) {
    if (enemy.player !== player && alive(enemy)) {
      const damage = enemyThreat(state, enemy, hypothetical, false, (law, reach) => {
        if (!enemy.activated) lethal = Math.max(lethal, reach * forecast(law, unit.hp).kill);
      });
      threat += damage;
      if (damage > 0 && !enemy.activated) {
        attackers++;
        if (support && !support.has(enemy)) unsupported += damage;
      }
    }
  }
  return { threat, attackers, unsupported, lethal };
};

export const threatAt = (
  ...args: Parameters<typeof positionRisk>
): number => positionRisk(...args).threat;

// В начале партии не жертвуем материалом ради небольшого отставания.
export const riskWeight = (lead: number, turnsLeft: number) => {
  const urgency = turnsLeft <= 1 ? 1 : turnsLeft === 2 ? 0.6 : 0.15;
  return 1 + Math.max(-1, Math.min(1, lead / 2)) * urgency * 0.45;
};

/** Сдвиг разницы ПО при гибели бойца, включая смену преимущества по потерям. */
export const casualtySwing = (state: GameState, unit: Unit): number => {
  const owner = unit.player;
  const foe = other(owner);
  const stats = state.stats;
  const before = scoreMatch(state.scenario, stats);
  const after = scoreMatch(state.scenario, {
    ...stats,
    [owner]: { ...stats[owner], leaderAlive: stats[owner].leaderAlive && !unit.isLeader },
    [foe]: { ...stats[foe], lossesPoints: stats[foe].lossesPoints + unit.points },
  });
  return Math.max(0, before[owner] - before[foe] - after[owner] + after[foe]);
};

export const lossWeightFor = (state: GameState, player: PlayerId) => {
  const vp = scoreForecast(state).next;
  return riskWeight(vp[player] - vp[other(player)], MAX_TURNS - state.turn + 1);
};

export type BattlePlanMode = 'pressure' | 'objective' | 'defend';
export type BattlePlan = {
  mode: BattlePlanMode;
  remainingTurns: number;
  ownVp: number;
  opponentVp: number;
  projectedVp: number;
  targetPriority: 'leader' | 'objective' | 'attrition';
  enemy: EnemyProfile;
};

/** План на остаток партии: ПО, оставшиеся ходы, лидер и цели. */
export const battlePlanFor = (
  state: GameState,
  player: PlayerId,
): BattlePlan => {
  const score = scoreMatch(state.scenario, state.stats);
  const ownVp = score[player] ?? 0;
  const opponentVp = score[other(player)] ?? 0;
  const remainingTurns = Math.max(0, MAX_TURNS - state.turn + 1);
  const enemy = enemyProfileFor(state, player);
  const projectedVp = scoreForecast(state).next[player];
  const enemyLeader = state.units.some(
    unit => unit.player !== player && unit.isLeader && alive(unit),
  );
  const markers = state.scenarioMarkers.filter(
    marker => marker.owner === player || marker.owner === null,
  ).length;
  const mode: BattlePlanMode =
    remainingTurns <= 2 && ownVp > opponentVp + 2
      ? 'defend'
      : ownVp + 2 < opponentVp
        ? 'pressure'
        : markers > 0
          ? 'objective'
          : 'pressure';
  const targetPriority =
    enemyLeader && (mode === 'pressure' || enemy.ranged > enemy.melee)
      ? 'leader'
      : markers > 0
        ? 'objective'
        : 'attrition';
  return {
    mode,
    remainingTurns,
    ownVp,
    opponentVp,
    projectedVp,
    targetPriority,
    enemy,
  };
};

const SUPPORT_ABILITY =
  /АУРА|ЛИДЕР|ОФИЦЕР|ЗНАМЕНОСЕЦ|ЛЕТОПИСЕЦ|ПРОВОДНИК|КОНТРОЛЛЕР|МАНИПУЛЯТОР|ИНСПИРИР|БАЛЛАДА|НАПАРНИК|ЯЗЫК ЗВЕРЕЙ|ПРИСУТСТВИЕ|КАПИТАН|СТЕНА ЩИТОВ|СВЯЗАНН|СОВМЕСТНАЯ/i;

/** Насколько миниатюра полезна как «поддержка» и её стоит активировать раньше. */
export const unitSupportValue = (unit: Unit): number => {
  let value = unit.isLeader ? 2.5 : 0;
  for (const ability of unit.abilities ?? []) {
    if (SUPPORT_ABILITY.test(ability.name)) value += 2;
  }
  for (const tile of unit.attackTiles ?? []) {
    if (tile.kind === 'summon') value += 1.5;
    if (tile.kind === 'concentrate' || tile.kind === 'healWounds') value += 0.5;
    if (tile.control) value += 0.5;
  }
  if ((unit.equipment ?? []).some(item => !item.discarded)) value += 0.3;
  if (hasKeyword(unit, 'ПЕРСОНАЖ')) value += 0.3;
  if (hasAbility(unit, 'КАПИТАН ГВАРДИИ')) value += 1;
  return value;
};

/** Синергия с союзниками: связки, ауры, группы активации. */
export const synergyScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const allies = state.units.filter(
    ally =>
      ally.player === player &&
      ally.id !== unit.id &&
      alive(ally) &&
      unitDistance(unit, ally, state.hexsonCenters) <= 2,
  );
  let value = 0;
  for (const ally of allies) {
    if (unit.linkGroupId && ally.linkGroupId === unit.linkGroupId) value += 1.5;
    if (
      hasKeyword(unit, 'ОФИЦЕР') ||
      hasKeyword(ally, 'ОФИЦЕР')
    ) {
      value += 0.5;
    }
    if (
      (unit.abilities ?? []).some(ability => SUPPORT_ABILITY.test(ability.name)) ||
      (ally.abilities ?? []).some(ability => SUPPORT_ABILITY.test(ability.name))
    ) {
      value += 0.4;
    }
  }
  return value;
};

/** Общая цель для отряда со стрелками. Учитываем только ещё доступные действия. */
type FirePlan = {
  target: Unit;
  formation: EnemyProfile['formation'];
  killChance: number;
  assignments: ReadonlyMap<string, Unit>;
  shots: Shots;
  /** Для каждого стрелка — противники, угрожающие его напарникам. */
  cover: ReadonlyMap<string, ReadonlyMap<Unit, number>>;
  coveredByPartner: ReadonlyMap<string, ReadonlySet<Unit>>;
  damage: number;
  contributors: ReadonlySet<string>;
  shooters: ReadonlySet<string>;
  /** Противник в контакте или способный атаковать стрелка после движения. */
  interceptor?: Unit;
  protectedShooter?: Unit;
  guard?: Unit;
  lethal: boolean;
};

const hasShot = (unit: Unit): boolean =>
  unit.attackTiles.some(tile => tile.kind === 'rangedAttack' && !tile.reaction);

export const availableAttacks = (state: GameState, unit: Unit) => {
  const active = state.activation?.unitId === unit.id ? state.activation : null;
  const actor = active ? unit : { ...unit, timeMarkers: activationBudget(unit) };
  const usage = active?.usage ?? { actionIds: [], attackUsed: false, timeSpent: 0 };
  const actions = actionsFor(actor, state.terrain.get(hexKey(actor.position)));
  const declared = actions.find(tile => tile.id === active?.selectedActionId &&
    (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack'));
  const tiles = (declared ? [declared] : actions).filter(tile =>
    (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') &&
    checkActionLegality(actor, tile, usage).allowed,
  );
  return { actor, tiles, active, actions, usage };
};

type FieldCell = {
  threat: number;
  attackers: number;
  exits: number;
  nextAttack: number;
  score: number;
};

// Ленивый расчёт только для рассматриваемых клеток. После смены состояния
// маршруты, угрозы и доступные атаки вычисляются заново.
const fields = new WeakMap<GameState, Map<Unit, Map<string, FieldCell>>>();
// Сохраняем хотя бы один свободный выход для ещё не активированного лидера.
const escapeCells = new WeakMap<GameState, Map<PlayerId, ReturnType<typeof unitFootprint>[]>>();
export const blocksLeaderExit = (state: GameState, moved: Unit) => {
  if (moved.isLeader || moved.isItem) return false;
  const leader = state.units.find(u => u.player === moved.player && u.isLeader && alive(u) && !u.activated);
  if (!leader || leader.canStep === false || hexDistance(leader.position, moved.position) > 8) return false;
  let board = escapeCells.get(state);
  if (!board) escapeCells.set(state, board = new Map());
  let exits = board.get(leader.player);
  if (!exits) {
    const route = movementProfile(state, leader);
    const cells = route.step === 'hexson' ? hexsonNeighbors(leader.position) : hexNeighbors(leader.position);
    const occupied = state.units.filter(u => u !== leader && alive(u) && !u.isItem)
      .map(u => unitFootprint(u, state.hexsonCenters));
    exits = cells.filter(h => route.isAnchor(h) && route.canStop(h) &&
      !footprintHazardContacts(state, leader, h).length)
      .map(position => unitFootprint({ ...leader, position }, state.hexsonCenters))
      .filter(fp => !occupied.some(other => footprintsOverlap(fp, other)) &&
        !state.whirlwinds.some(w => fp.hexsons.some(h => hexKey(h) === hexKey(w.position))));
    board.set(leader.player, exits);
  }
  return exits.length > 0 && exits.every(fp => footprintsOverlap(fp, unitFootprint(moved, state.hexsonCenters)));
};

export const fieldCell = (state: GameState, actor: Unit, to: HexCoord): FieldCell => {
  let units = fields.get(state);
  if (!units) fields.set(state, units = new Map());
  let cells = units.get(actor);
  if (!cells) units.set(actor, cells = new Map());
  const key = hexKey(to);
  const known = cells.get(key);
  if (known) return known;
  const { threat, attackers, lethal } = positionRisk(state, actor.player, actor, to);
  const moved = { ...actor, position: to };
  const path = movementProfile(state, moved);
  const neighbors = path.step === 'hexson' ? hexsonNeighbors(to) : hexNeighbors(to);
  const exits = neighbors.filter(h => path.isAnchor(h) && path.canPass(h) && path.canStop(h)).length;
  let nextAttack = 0;
  if (state.turn < MAX_TURNS) {
    // Не переносим использованные действия текущей активации на следующий ход.
    const fresh = { ...moved, timeMarkers: 0, activated: false };
    fresh.timeMarkers = activationBudget(fresh);
    const usage = { actionIds: [], attackUsed: false, timeSpent: 0 };
    for (const tile of fresh.attackTiles) {
      if (tile.reaction || !checkActionLegality(fresh, tile, usage).allowed) continue;
      for (const enemy of state.units) {
        if (enemy.player === actor.player || enemy.isItem || !alive(enemy)) continue;
        const { kill, dealt } = forecast(attackLaw(state, fresh, enemy, tile), enemy.hp);
        nextAttack = Math.max(nextAttack, Math.min(1, dealt / 4) + kill);
      }
    }
  }
  const weight = lossWeightFor(state, actor.player);
  const trap = threat > 0 && actor.canStep ? Math.max(0, 3 - exits) * 0.45 : 0;
  const focus = Math.min(2, Math.max(0, attackers - 1) * threat / Math.max(1, actor.hp));
  const premium = lethal ? lossPremium(actor, lethal, casualtySwing(state, actor)) : 0;
  let carry = 0;
  if (actor.isLeader && state.turn < MAX_TURNS && state.units.some(u => u.player !== actor.player && alive(u) && u.activated)) {
    // Уже походивший стрелок может открыть следующий ход до отхода лидера.
    let firstShot = 0;
    for (const foe of state.units) {
      if (!foe.activated || !alive(foe) || foe.player === actor.player || foe.isItem) continue;
      const hit = forecast(replyLaw(state, { ...foe, activated: false, timeMarkers: 0 }, moved), moved.hp);
      firstShot = Math.max(firstShot, hit.kill);
    }
    if (firstShot) carry = firstShot * (1 - initiativeChance(state, actor.player)) * (3 + finishValue(state, actor));
  }
  const score = nextAttack * 0.65 + escortValue(state, moved) - (blocksLeaderExit(state, moved) ? 2 : 0) - weight * (trap + focus + premium + Math.max(carry, batteryRisk(state, moved)) + salvoRisk(state, moved));
  const cell = { threat, attackers, exits, nextAttack, score };
  cells.set(key, cell);
  return cell;
};

const firePlans = new WeakMap<GameState, Map<PlayerId, FirePlan | null>>();

/** Урон сверх оставшихся жизней ничего не приносит. Цена миниатюры влияет
 * и на частичный урон, и на потерю последней жизни обеих сторон. */
export const tradeValue = (target: Unit, damage: number, hp = target.hp) => {
  if (hp <= 0 || damage <= 0) return 0;
  const cost = Math.min(4, Math.max(0, target.points) / 50);
  const lost = Math.min(hp, damage);
  return lost + cost * lost / Math.max(1, target.maxHp) +
    (damage >= hp ? 5 + cost + Number(target.isLeader) + Number(!target.activated) : 0);
};

/** Цена добивания растёт к концу партии, особенно если оно меняет победителя. */
export const finishValue = (state: GameState, victim: Unit): number => {
  const swing = casualtySwing(state, victim);
  if (!swing) return 0;
  const score = scoreMatch(state.scenario, state.stats);
  const deficit = score[victim.player] - score[other(victim.player)];
  const turns = MAX_TURNS - state.turn;
  const decisive = deficit >= 0 && swing > deficit;
  return (swing + (decisive ? 3 : 0)) * (turns <= 0 ? 1.5 : turns === 1 ? 0.85 : 0.25);
};

/** Одна и та же потеря оплачивается только один раз даже при двух попаданиях. */
export const exchangeValue = (target: Unit, law: DamageLaw, finish: number, hp = target.hp) =>
  law.reduce((sum, p, damage) => sum + p * (tradeValue(target, damage, hp) +
    (damage >= hp ? finish : 0)), 0);

/** Доплата за риск потери дорогой фигуры либо резкого сдвига ПО.
 * Средний ущерб уже учтён. Здесь важен разброс исхода «жив / погиб». */
export const lossPremium = (unit: Unit, kill: number, swing: number) => {
  const stakes = Math.min(7, swing * 0.55 + Number(unit.isLeader) * 2 +
    Math.max(0, unit.points - 25) / 20);
  return stakes * kill * (1 - kill);
};

/** Оцениваем один лучший залп, включая выстрел по соседу вне прямой
 * видимости перемещаемой фигуры. Взаимоисключающие повороты не суммируем. */
export const salvoRisk = (state: GameState, moved: Unit) => {
  let worst = 0;
  for (const enemy of state.units) {
    if (enemy.player === moved.player || enemy.activated || !alive(enemy)) continue;
    for (const tile of enemy.attackTiles) {
      if (tile.kind !== 'rangedAttack' || (tile.area !== 'region' && tile.area !== 'area')) continue;
      const gun = { ...enemy, attackTiles: [tile] };
      for (const ally of state.units) {
        if (ally.id === moved.id || ally.player !== moved.player || ally.isItem || !alive(ally)) continue;
        if (tile.area === 'region' && unitDistance(ally, moved, state.hexsonCenters) > 1) continue;
        const kind = tile.damageType ?? 'physical';
        if (ally.damageImmunities?.includes(kind) || moved.damageImmunities?.includes(kind)) continue;
        for (const primary of [ally, moved]) {
          const secondary = primary === ally ? moved : ally;
          const overlaps = tile.area === 'region'
            ? regionAttackOrientations(primary, state.hexsonCenters).some(i => attackZone(state, tile, primary.position,
                regionAttackHexesForOrientation(primary, i, state.hexsonCenters)).unit(secondary))
            : unitFootprint(primary, state.hexsonCenters).hexsons.some(center =>
                attackZone(state, tile, center, []).unit(secondary));
          if (!overlaps) continue;
          enemyThreat(state, gun, primary, false, (law, reach) => {
            const extra = damageLaw(state, gun, secondary, tile);
            const direct = exchangeValue(primary, law, 0);
            const splash = exchangeValue(secondary, extra, 0);
            if (!direct || !splash) return;
            const stakes = Number(secondary.isLeader) + Math.min(2, secondary.points / 50);
            worst = Math.max(worst, reach * Math.min(5, splash * 0.65 + stakes * 0.45));
          });
        }
      }
    }
  }
  return worst;
};

const bombardment = (tile: ActionTile) => tile.kind === 'rangedAttack' &&
  !tile.reaction && (tile.area === 'region' || tile.area === 'area');
export const artillery = (unit: Unit) => unit.attackTiles.some(tile => bombardment(tile) &&
  !(tile.oneShot && unit.stateMarkers.includes('discharged')));

// У мобильной батареи картечь и ядро конкурируют за одну атаку.
// Проверяем видимость из точки выстрела, а не только до шага орудия.
const batteries = new WeakMap<GameState, Map<string, number>>();
export const batteryRisk = (state: GameState, leader: Unit): number => {
  if (!leader.isLeader || !alive(leader)) return 0;
  let cache = batteries.get(state);
  if (!cache) batteries.set(state, cache = new Map());
  const key = [leader.id, hexKey(leader.position), leader.orientation, leader.hp].join('/');
  const known = cache.get(key);
  if (known !== undefined) return known;
  const board = { ...state, units: state.units.map(u => u.id === leader.id ? leader : u) };
  let worst = 0;
  for (const gun of board.units) {
    if (gun.player === leader.player || !alive(gun) || gun.isItem || !artillery(gun)) continue;
    if (gun.activated && state.turn >= MAX_TURNS) continue;
    const fresh = gun.activated ? { ...gun, activated: false, timeMarkers: 0 } : gun;
    const { actor, actions, usage, tiles } = availableAttacks(board, fresh);
    const shots = tiles.filter(t => t.kind === 'rangedAttack' && !t.reaction && t.damage);
    if (!shots.length) continue;
    const step = actions.find(t => t.kind === 'step' && checkActionLegality(actor, t, usage).allowed);
    const range = Math.max(...shots.map(t => t.range));
    const distance = attackDistance(actor, leader, state.hexsonCenters, 'ranged');
    if (distance > range + (step?.range ?? 0)) continue;
    const value = (from: Unit, options: ActionTile[]) => {
      if (attackDistance(from, leader, state.hexsonCenters, 'ranged') > range ||
          !canSeeInState(board, from, leader).visible) return 0;
      const engaged = board.units.some(u => u.player !== gun.player && alive(u) && !u.isItem &&
        unitsAdjacent(from, u, state.hexsonCenters));
      let best = 0;
      for (const tile of options) {
        if (engaged && !tile.assault) continue;
        if (attackDistance(from, leader, state.hexsonCenters, 'ranged') > tile.range) continue;
        const { kill, dealt } = forecast(damageLaw(board, from, leader, tile), leader.hp);
        best = Math.max(best, dealt * 0.65 + 7 * kill);
      }
      return best;
    };
    let danger = value(actor, shots);
    if (step && danger < 3) {
      const after = { ...actor, timeMarkers: actor.timeMarkers - step.timeCost };
      const used = { ...usage, timeSpent: usage.timeSpent + step.timeCost, actionIds: [...usage.actionIds, step.id] };
      const follow = shots.filter(t => checkActionLegality(after, t, used).allowed);
      if (follow.length) {
        const path = movementProfile(board, actor);
        const cells = reachableAnchors(actor.position, step.range, path.step, path.isAnchor, path.canPass, path.canStop);
        for (const position of cells) {
          const moved = { ...after, position };
          const footprint = unitFootprint(moved, board.hexsonCenters);
          if (board.units.some(u => u.id !== gun.id && alive(u) && !u.isItem &&
            footprintsOverlap(footprint, unitFootprint(u, board.hexsonCenters)))) continue;
          danger = Math.max(danger, value(moved, follow) * 0.8);
          if (danger >= 3) break;
        }
      }
    }
    const timing = gun.activated ? 1 - initiativeChance(state, leader.player) : 1;
    worst = Math.max(worst, danger * timing);
  }
  cache.set(key, worst);
  return worst;
};

/** Отдельные активации: выстрел и последующее добивание другим бойцом.
 * Сохраняем вероятность не успеть выйти на дистанцию каждого удара. */
export const combinedAssault = (state: GameState, leader: Unit) => {
  const guns: { actor: Unit; law: DamageLaw }[] = [];
  const blades: typeof guns = [];
  for (const actor of state.units) {
    if (actor.player === leader.player || actor.activated || actor.isItem || !alive(actor)) continue;
    for (const group of [guns, blades]) {
      const tiles = actor.attackTiles.filter(t => group === guns ? bombardment(t) :
        t.kind === 'meleeAttack' && !t.reaction);
      if (!tiles.length) continue;
      const law = replyLaw(state, { ...actor, attackTiles: tiles }, leader);
      if (law !== miss) group.push({ actor, law });
    }
  }
  let worst = 0;
  let gun: Unit | undefined;
  let finisher: Unit | undefined;
  for (const shot of guns) for (const hit of blades) {
    if (shot.actor === hit.actor) continue;
    const kill = forecast(combineDamage(shot.law, hit.law), leader.hp).kill;
    if (kill > worst) {
      worst = kill;
      gun = shot.actor;
      finisher = hit.actor;
    }
  }
  return { kill: worst, gun, finisher };
};

const spacing = (state: GameState, a: Unit, b: Unit) => minHexDistanceBetween(
  unitFootprint(a, state.hexsonCenters), unitFootprint(b, state.hexsonCenters));

/** При закрытой расстановке учитываем состав, а не координаты ещё не выставленных врагов. */
export const deploymentSafety = (state: GameState, placed: Unit) => {
  const ready = state.units.some(u => u.player !== placed.player && !u.isItem && !u.dead && u.hp > 0 &&
    !u.reserve && !u.activated && !u.flankReady && !u.ambushReady && artillery(u));
  if (!ready) return 0;
  const allies = state.units.filter(u => u.id !== placed.id && u.player === placed.player &&
    !u.isItem && alive(u));
  const guard = allies.find(u => u.isLeader);
  const clustered = allies.some(u => spacing(state, u, placed) <= 1 &&
    (u.isLeader || placed.isLeader || placed.points >= 30));
  const zone = state.deploymentZones.find(z => z.player !== placed.player);
  const depth = zone?.hexsons.length ? Math.min(...zone.hexsons.map(h => hexDistance(placed.position, h))) : 0;
  const rear = placed.isLeader ? depth * 0.85 - 4 : 0;
  const escort = guard && !placed.isLeader && placed.attackTiles.some(t => t.kind === 'meleeAttack') &&
    spacing(state, guard, placed) === 2 ? 0.9 : 0;
  return rear + escort - (clustered ? 2 : 0) - salvoRisk(state, placed) -
    (placed.isLeader ? 7 * combinedAssault(state, placed).kill : 0);
};

/** Перестраиваем охрану при смене угрозы. Второй сопровождающий
 * не получает бонуса за ту же позицию между врагом и лидером. */
export const escortValue = (state: GameState, moved: Unit) => {
  if (!state.units.some(u => u.player !== moved.player && alive(u) && !u.activated && artillery(u))) return 0;
  if (moved.isLeader) return -7 * combinedAssault(state, moved).kill;
  if (!moved.attackTiles.some(t => t.kind === 'meleeAttack')) return 0;
  const leader = state.units.find(u => u.player === moved.player && u.isLeader && alive(u));
  if (!leader || spacing(state, moved, leader) > 3) return 0;
  const { kill, finisher } = combinedAssault(state, leader);
  if (!finisher) return 0;
  const between = (u: Unit) => {
    const gap = spacing(state, u, leader);
    return gap >= 2 && gap <= 3 && spacing(state, u, finisher) < spacing(state, leader, finisher);
  };
  if (!between(moved) || state.units.some(u => u.player === moved.player && u.id !== moved.id &&
      !u.isLeader && !u.isItem && alive(u) && u.attackTiles.some(t => t.kind === 'meleeAttack') && between(u))) return 0;
  return Math.min(3, 0.75 + 5 * kill);
};

type Shots = Map<string, Map<Unit, DamageLaw>>;

const shotValue = (target: Unit, law: DamageLaw) =>
  law.reduce((sum, p, damage) => sum + p * tradeValue(target, damage), 0);

/** Сначала распределяем стрелков с узким выбором, затем сравниваем
 * варианты пары. Пересчитываем оставшиеся жизни перед следующей парой. */
const assignShots = (
  shots: Shots, priority: Map<Unit, number>, plan: FirePlan, meleeDamage: DamageLaw,
) => {
  const assigned = new Map<string, Unit>();
  const reserved = new Map<Unit, DamageLaw>([[plan.target, meleeDamage]]);
  const prior = (target: Unit) => reserved.get(target) ?? miss;
  const value = (target: Unit, law: DamageLaw) => {
    const before = prior(target);
    const after = combineDamage(before, law);
    const extra = forecast(after, target.hp).dealt - forecast(before, target.hp).dealt;
    return shotValue(target, after) - shotValue(target, before) +
      (priority.get(target) ?? 0) * extra / target.hp;
  };
  const queue = [...shots].sort(([a, x], [b, y]) => x.size - y.size || a.localeCompare(b));
  if (queue.length < 2) return assigned;
  for (let i = 0; i < queue.length; i += 2) {
    const [id, options] = queue[i]!;
    const partner = queue[i + 1];
    let best = -Infinity;
    let selected: [Unit, Unit | undefined] | undefined;
    for (const [a, hit] of options) {
      for (const [b, extra] of partner?.[1] ?? [[undefined, miss] as const]) {
        const score = (b === a ? value(a, combineDamage(hit, extra)) : value(a, hit) + (b ? value(b, extra) : 0)) +
          (plan.cover.get(id)?.get(a) ?? 0) * 0.5 +
          (partner && b ? (plan.cover.get(partner[0])?.get(b) ?? 0) * 0.5 : 0);
        if (score > best) {
          best = score;
          selected = [a, b];
        }
      }
    }
    if (!selected) continue;
    const [a, b] = selected;
    const apply = (actor: string, target: Unit, law: DamageLaw) => {
      if (forecast(prior(target), target.hp).kill >= 1 - 1e-9) return;
      assigned.set(actor, target);
      reserved.set(target, combineDamage(prior(target), law));
    };
    apply(id, a, options.get(a)!);
    if (partner && b) apply(partner[0], b, partner[1].get(b)!);
  }
  return assigned;
};

export const squadFirePlan = (state: GameState, player: PlayerId): FirePlan | null => {
  let plans = firePlans.get(state);
  if (!plans) {
    plans = new Map();
    firePlans.set(state, plans);
  }
  if (plans.has(player)) return plans.get(player)!;
  const fighters = state.units.filter(unit => alive(unit) && !unit.isItem);
  const allies = fighters.filter(unit => unit.player === player);
  if (allies.length < 2 || !fighters.some(hasShot)) {
    plans.set(player, null);
    return null;
  }

  const ready = allies.filter(unit => !unit.activated).map(unit => availableAttacks(state, unit));
  const marksmen = allies.filter(hasShot);
  const shots: Shots = new Map();
  const priority = new Map<Unit, number>();
  const cover = new Map<string, Map<Unit, number>>();
  if (marksmen.length >= 2) {
    for (const ally of marksmen) {
      const danger = new Map<Unit, number>();
      for (const enemy of fighters) {
        if (enemy.player === player || enemy.activated) continue;
        const damage = enemyThreat(state, enemy, ally);
        if (damage > 0) danger.set(enemy, Math.min(3, tradeValue(ally, damage) / 3));
      }
      for (const partner of marksmen) {
        if (partner === ally) continue;
        const threats = cover.get(partner.id) ?? new Map<Unit, number>();
        for (const [enemy, weight] of danger) threats.set(enemy, Math.max(weight, threats.get(enemy) ?? 0));
        cover.set(partner.id, threats);
      }
    }
  }
  let interceptor: Unit | undefined;
  let protectedShooter: Unit | undefined;
  let urgency = 0;
  for (const ally of marksmen) {
    for (const foe of fighters) {
      if (foe.player === player || !foe.attackTiles.some(tile => tile.kind === 'meleeAttack')) continue;
      const contact = unitDistance(foe, ally, state.hexsonCenters) <= 1;
      const damage = enemyThreat(state, foe, ally, true);
      if (!contact && !damage) continue;
      const danger = damage >= ally.hp ? 6 : contact ? 3 : 2 * damage / ally.hp;
      if (danger > urgency) {
        urgency = danger;
        interceptor = foe;
        protectedShooter = ally;
      }
    }
  }
  // Одного ближайшего бойца достаточно для прикрытия.
  const foe = interceptor;
  const guard = foe && allies.filter(ally => !hasShot(ally) &&
    (!ally.activated || unitDistance(ally, foe, state.hexsonCenters) <= 1) &&
    ally.attackTiles.some(tile => tile.kind === 'meleeAttack' && !tile.reaction))
    .sort((a, b) => unitDistance(a, foe, state.hexsonCenters) -
      unitDistance(b, foe, state.hexsonCenters))[0];
  let best: FirePlan | null = null;
  const { formation } = enemyProfileFor(state, player);
  const leader = allies.find(u => u.isLeader);
  const assault = leader && fighters.some(u => u.player !== player && artillery(u))
    ? combinedAssault(state, leader) : null;
  let meleeDamage = miss;
  let bestScore = -Infinity;
  for (const target of fighters) {
    if (target.player === player) continue;
    const contributors = new Set<string>();
    const shooters = new Set<string>();
    let damage = 0;
    let melee = miss;
    let combined = miss;
    for (const { actor, tiles } of ready) {
      let hit = miss;
      let bestValue = 0;
      for (const tile of tiles) {
        const law = attackLaw(state, actor, target, tile);
        const value = shotValue(target, law);
        if (value <= 0) continue;
        if (tile.kind === 'rangedAttack') {
          shooters.add(actor.id);
          const options = shots.get(actor.id) ?? new Map<Unit, DamageLaw>();
          if (value > shotValue(target, options.get(target) ?? miss)) options.set(target, law);
          shots.set(actor.id, options);
        }
        if (value > bestValue) { bestValue = value; hit = law; }
      }
      if (!bestValue) continue;
      contributors.add(actor.id);
      damage += forecast(hit, Infinity).dealt;
      combined = combineDamage(combined, hit);
      if (!shooters.has(actor.id)) melee = combineDamage(melee, hit);
    }
    const { kill: killChance, dealt } = forecast(combined, target.hp);
    const lethal = killChance >= 0.5;
    const shooter = hasShot(target);
    // Подавление назначается только тем, у кого есть реальный выстрел.
    const counterBattery = shooters.size && !target.activated && artillery(target) ?
      (assault?.gun === target ? 2 + 5 * assault.kill :
        leader && enemyThreat(state, target, leader) > 0 ? 2 : 0.75) : 0;
    // Слабому лидеру за линией стрелков (в т.ч. Ангельн и Приорат)
    // опасен даже один залп. Подавляем только реально достижимую батарею.
    const saveLeader = counterBattery && leader && leader.hp <= 6 ?
      forecast(replyLaw(state, target, leader), leader.hp).kill * (2 + 5 * killChance) : 0;
    const pressure = saveLeader + counterBattery + (formation === 'ranged' && shooter && !target.activated ? 2 :
      formation === 'assault' && interceptor === target ? 2 : 0);
    const carrier = state.scenarioMarkers.some(marker => marker.carrierUnitId === target.id);
    priority.set(target, pressure + (interceptor === target ? urgency : 0) + (shooter ? 3 : 0) +
      (target.isLeader ? 2 : 0) + (carrier ? 4 : 0));
    const score =
      pressure + killChance * 8 + dealt / target.hp * 4 +
      (interceptor === target ? urgency : 0) +
      (damage > 0 ? 3 : 0) + (shooter ? 3 : 0) + (target.isLeader ? 2 : 0) + (carrier ? 4 : 0) +
      (target.activated ? 0 : 1) + (1 - target.hp / target.maxHp) * 2 +
      Math.min(2, target.points / 80);
    if (score > bestScore || (score === bestScore && best && target.id < best.target.id)) {
      bestScore = score;
      meleeDamage = melee;
      best = { target, formation, killChance, damage, contributors, shooters, lethal, interceptor, protectedShooter, guard,
        cover, shots, coveredByPartner: new Map(), assignments: new Map() };
    }
  }
  if (best) {
    const assignments = assignShots(shots, priority, best, meleeDamage);
    if (shots.size === 1 && artillery(best.target) && !best.target.activated) {
      for (const [id, options] of shots) if (options.has(best.target)) assignments.set(id, best.target);
    }
    best.assignments = assignments;
    const support = new Map<string, Set<Unit>>();
    for (const ally of marksmen) {
      const reachable = new Set<Unit>();
      for (const [id, options] of shots) {
        if (id !== ally.id) for (const enemy of options.keys()) reachable.add(enemy);
      }
      if (reachable.size) support.set(ally.id, reachable);
    }
    best.coveredByPartner = support;
  }
  plans.set(player, best);
  return best;
};

/** Считаем выход из смежности по покидаемому Гексу. Один противник
 * может ударить эту миниатюру только один раз за активацию. */
/** Риск объявления действия на месте до его разрешения. */
export const stationaryExposure = (state: GameState, actor: Unit) => {
  if (state.freeAttackPolicy?.[other(actor.player)] === 'decline') return 0;
  let law = miss;
  for (const enemy of state.units) {
    if (enemy.player === actor.player || !alive(enemy) || enemy.isItem ||
        !unitsAdjacent(enemy, actor, state.hexsonCenters) ||
        !canPerformFreeAttack(state, enemy, actor.id, actor)) continue;
    let worst = miss;
    let max = 0;
    for (const { tile } of freeAttackChoicesFor(state, enemy, actor)) {
      const hit = damageLaw(state, enemy, actor, tile);
      const f = forecast(hit, actor.hp);
      const value = f.dealt + 5 * f.kill;
      if (value > max) { max = value; worst = hit; }
    }
    law = combineDamage(law, worst);
  }
  const f = forecast(law, actor.hp);
  return f.dealt * 0.65 + f.kill * (actor.isLeader ? 13 : 7);
};

export const freeAttackRisk = (
  state: GameState, unit: Unit, path: HexCoord[], kind: ActionTile['kind'],
) => {
  if (kind === 'leap' || flightLevel(unit) >= 2 || state.freeAttackPolicy?.[other(unit.player)] === 'decline') return 0;
  let total = 0;
  for (const enemy of state.units) {
    if (enemy.player === unit.player || enemy.isItem || !alive(enemy)) continue;
    let worst = 0;
    for (let i = 1; i < path.length; i++) {
      const before = { ...unit, position: path[i - 1]! };
      if (!unitsAdjacent(enemy, before, state.hexsonCenters) ||
          unitsAdjacent(enemy, { ...unit, position: path[i]! }, state.hexsonCenters) ||
          !canPerformFreeAttack(state, enemy, unit.id, before)) continue;
      for (const { tile } of freeAttackChoicesFor(state, enemy, before)) {
        worst = Math.max(worst, expectedDamageOf(state, enemy, before, tile));
      }
    }
    total += worst;
  }
  return total;
};

/** Встречная атака возможна только при объявлении ближней атаки. */
const counterDamage = (state: GameState, actor: Unit, tile: ActionTile) => {
  const damage = new Map<string, number>();
  if (tile.kind !== 'meleeAttack') return damage;
  for (const option of counterOptionsFor(state, actor)) {
    const enemy = state.units.find(item => item.id === option.unitId)!;
    let best = 0;
    for (const choice of option.tiles) {
      const attack = enemy.attackTiles.find(item => item.id === choice.id)!;
      best = Math.max(best, expectedDamageOf(state, enemy, actor, attack));
    }
    if (best > 0) damage.set(enemy.id, best);
  }
  return damage;
};

// Встречный удар расходует активацию. Учитываем его с меньшим весом,
// а при сравнении с обычным ответом того же бойца возвращаем эту часть оценки.
const counterWeight = 0.5;
const totalDamage = (hits: Map<string, number>) =>
  [...hits.values()].reduce((sum, damage) => sum + damage, 0);

export const counterRisk = (state: GameState, actor: Unit, tile: ActionTile) =>
  totalDamage(counterDamage(state, actor, tile));

// За один запуск горения бросаются два красных кубика. Хотя бы один
// критический успех (11/36) оставляет маркер на следующую активацию.
export function burnRisk(unit: Unit, activations: number) {
  if (activations <= 0 || !canReceiveStateMarker(unit) || hasDustShield(unit) ||
      hasAbility(unit, 'ПРИЗРАЧНЫЙ') || unit.damageImmunities?.includes('fire') ||
      unit.stateMarkers.includes('burning')) return 0;
  let chance = hasWalkingArmor(unit) ? 0.5 : 1;
  if (unit.technique || hasAbility(unit, 'ТЕХНИКА')) chance *= 0.5;
  if (unit.technique) chance *= 0.5;
  const damage = 4 / 3 * (1 - (11 / 36) ** activations) / (1 - 11 / 36);
  const lethal = unit.hp === 1 ? 8 / 9 : unit.hp === 2 ? 4 / 9 : 0;
  return chance * (damage + lethal * (unit.isLeader ? 5 : 2));
}

// Снять горение нужно до следующей активации пострадавшего.
export function fireCost(state: GameState, actor: Unit, hex: HexCoord) {
  const risk = burnRisk(actor, MAX_TURNS - state.turn);
  if (!risk || flightLevel(actor) > 0) return 0;
  if (actor.equipment?.some(e => !e.discarded && ['frost_potion','potion_of_purity'].includes(e.slug))) {
    return Math.min(risk, 0.9 + risk * 0.25);
  }
  const victim = { ...actor, position: hex, stateMarkers: [...actor.stateMarkers, 'burning' as const] };
  const board = { ...state, units: state.units.map(u => u.id === actor.id ? victim : u) };
  let best = risk;
  for (const ally of state.units) {
    if (ally.player !== actor.player || !alive(ally) || ally.activated || ally.id === actor.id) continue;
    for (const tile of ally.attackTiles) {
      if (tile.kind !== 'special' || tile.reaction || specialActionCategory(tile) !== 'heal' || !specialActionAvailable(board, ally, tile) ||
          !specialActionTargets(board, ally, tile).some(u => u.id === actor.id)) continue;
      const price = specialActionCost(tile);
      // Критический успех лечения разрешает снять один маркер.
      const critical = 1 - (5 / 6) ** (tile.pool?.attack ?? 1);
      const cost = tile.timeCost * 0.45 + (price?.amount ?? 0) * 0.4;
      best = Math.min(best, cost + risk * (1 - critical));
    }
  }
  return best;
}

const inspiringLeader = (unit: Unit) => unit.isLeader &&
  unit.attackTiles.some(t => t.kind === 'special' && specialActionCategory(t) === 'inspire');

const fireTeams = new WeakMap<GameState, Set<PlayerId>>();
export const fireManeuver = (state: GameState, unit: Unit) => {
  let teams = fireTeams.get(state);
  if (!teams) {
    teams = new Set<PlayerId>();
    if ([...state.terrain.values()].some(t => t.type === 'flame')) {
      for (const leader of state.units) if (alive(leader) && inspiringLeader(leader)) teams.add(leader.player);
    }
    fireTeams.set(state, teams);
  }
  return teams.has(unit.player);
};

export const crossesFlame = (state: GameState, unit: Unit, anchor: HexCoord) =>
  footprintHazardContacts(state, unit, anchor).some(({ hex, terrain }) =>
    terrain.type === 'flame' && !state.whirlwinds.some(w =>
      hexKey(w.position) === hexKey(hexsonOf(hex, state.hexsonCenters))));

type Route = { path: HexCoord[]; risk: number };
const routes = new WeakMap<GameState, Map<string, Route>>();
// Прогноз выхода и исполнение Шага используют один и тот же обход.
export function ambushTerrainRisk(state: GameState, unit: Unit, route: HexCoord[], kind: ActionTile['kind']) {
  const active = state.activation?.unitId === unit.id ? state.activation : null;
  const seen = new Set<string>(active?.hazardsTriggered);
  let risk = 0;
  for (const cell of route.slice(kind === 'leap' ? -1 : 1)) {
    if (state.whirlwinds.some(w => hexKey(w.position) === hexKey(cell))) risk += unit.hp;
    if (flightLevel(unit) > 0) continue;
    for (const { terrain } of footprintHazardContacts(state, unit, cell)) {
      if (seen.has(terrain.type)) continue;
      seen.add(terrain.type);
      risk += terrain.type === 'flame' || terrain.type === 'swamp' ? Math.max(4, unit.hp) : 2;
    }
  }
  return risk;
}

// Прогноз не должен бросать кубики и вызывать обработчик «Разгула».
export function swampPoisonChance(unit: Unit) {
  if (!canReceiveStateMarker(unit) || unit.technique || unit.stateMarkers.includes('poisoned') ||
      hasAbility(unit, 'ПРИЗРАЧНЫЙ') || hasAbility(unit, 'БОЛОТНЫЙ ШАГАТЕЛЬ') ||
      hasMachineImmunity(unit) || hasDefenseMask(unit)) return 0;
  return hasWalkingArmor(unit) ? 0.5 : 1;
}

const routeFor = (state: GameState, unit: Unit, move: ActionTile, to: HexCoord, range: number) => {
  let cache = routes.get(state);
  if (!cache) {
    cache = new Map();
    routes.set(state, cache);
  }
  const key = [unit.id, move.id, range, hexKey(to)].join(':');
  const known = cache.get(key);
  if (known) return known;
  const profile = movementProfile(state, unit, move.kind === 'leap');
  const find = (avoid: (cell: HexCoord) => boolean) => anchorPathBetween(
    unit.position, to, profile.step, profile.isAnchor, profile.canPass, avoid);
  const vortex = (cell: HexCoord) => state.whirlwinds.some(w => hexKey(w.position) === hexKey(cell));
  const avoidFire = move.kind !== 'leap' && flightLevel(unit) === 0 &&
    !(state.activation?.unitId === unit.id && state.activation.hazardsTriggered.includes('flame'));
  const burns = (path: HexCoord[]) => avoidFire &&
    path.slice(1).some(cell => crossesFlame(state, unit, cell));
  const avoidSwamp = move.kind !== 'leap' && flightLevel(unit) === 0 &&
    !state.activation?.hazardsTriggered?.includes('swamp');
  const poison = (route: HexCoord[]) => avoidSwamp &&
    route.slice(1).some(h => footprintHazardContacts(state, unit, h).some(c => c.terrain.type === 'swamp')) ? swampPoisonChance(unit) : 0;
  const preferred = find(vortex);
  const path = preferred && preferred.length - 1 > range
    ? find(() => false) : preferred;
  if (!path || path.length - 1 > range) return null;
  // Пламенная Земля атакует один раз за активацию независимо от числа клеток.
  const postAmbush = unit.ambushEnteredTurn === state.turn - 1 || unit.ambushEnteredTurn === state.turn;
  const exposure = (route: HexCoord[]) => {
    const free = freeAttackRisk(state, unit, route, move.kind);
    if (!postAmbush) return free + (burns(route) ? fireCost(state, unit, to) : 0) + 2 * poison(route);
    return free + ambushTerrainRisk(state, unit, route, move.kind);
  };
  const risk = exposure(path);
  let result = { path, risk };
  if (risk > 0 && range > 1) {
    const detour = find(cell => vortex(cell) || footprintHazardContacts(state, unit, cell).length > 0 ||
      state.units.some(enemy => enemy.player !== unit.player && alive(enemy) &&
        unitsAdjacent(enemy, { ...unit, position: cell }, state.hexsonCenters) &&
        canPerformFreeAttack(state, enemy, unit.id, unit, cell)));
    if (detour && detour.length - 1 <= range) {
      const alternative = exposure(detour);
      if (alternative < risk) result = { path: detour, risk: alternative };
    }
  }
  cache.set(key, result);
  return result;
};

export const agentRoute = (state: GameState, to: HexCoord): Route | null => {
  const active = state.activation;
  const unit = state.units.find(item => item.id === active?.unitId);
  if (!unit || !active?.selectedActionId || !active.reachable.some(h => hexKey(h) === hexKey(to))) return null;
  const tile = actionById(unit, active.selectedActionId, state.terrain.get(hexKey(unit.position)));
  if (!tile || !['step', 'run', 'rush', 'leap', 'raidMove'].includes(tile.kind)) return null;
  const range = tile.range - (active.usage.rotationCost ?? 0);
  return routeFor(state, unit, tile, to, range);
};

export const agentMovePath = (state: GameState, to: HexCoord) =>
  agentRoute(state, to)?.path ?? autoMovePathFor(state, to);

/** Сравниваем карты и их цели одной оценкой, в том числе перед обменом Эфира. */
export const supportTargetValue = (state: GameState, slug: string, ally: Unit) => {
  if (!alive(ally) || ally.isItem) return 0;
  if (slug === 'healing' || slug === 'recovery' || slug === 'wave_of_life') {
    const restored = Math.min(slug === 'recovery' ? 2 : 1, ally.maxHp - ally.hp);
    if (restored <= 0) return 0;
    const threat = threatAt(state, ally.player, ally, ally.position);
    const saves = threat >= ally.hp && threat < ally.hp + restored;
    return restored * 2 + (saves ? 5 : 0) + Number(ally.isLeader) +
      (ally.hp <= 2 ? 1 : 0) + Math.min(1, threat / 4);
  }
  if (ally.activated && ally.id !== state.activation?.unitId) return 0;
  if (slug === 'acceleration') {
    if ((!ally.canStep && !ally.canRun) || ally.statuses.includes('entangled') ||
        ally.noStepRunUntilActivation || ally.noStepRunUntilTurn) return 0;
    const distances = state.units.filter(e => alive(e) && !e.isItem && e.player !== ally.player)
      .map(e => unitDistance(ally, e, state.hexsonCenters));
    if (!distances.length || Math.min(...distances) <= 1) return 0;
    return Math.min(...distances) > ally.movement + 1 ? 3 : 1;
  }
  const { actor, tiles } = availableAttacks(state, ally);
  let gain = 0;
  for (const tile of tiles) {
    if (!tile.pool || (slug === 'accuracy' && tile.kind !== 'rangedAttack')) continue;
    const boosted = { ...tile, pool: { ...tile.pool, attack: tile.pool.attack + (slug === 'inspiration' ? 2 : 1) } };
    for (const enemy of state.units) {
      if (!alive(enemy) || enemy.isItem || enemy.player === ally.player) continue;
      const after = shotValue(enemy, attackLaw(state, actor, enemy, boosted));
      if (after > 0) gain = Math.max(gain, after - shotValue(enemy, attackLaw(state, actor, enemy, tile)));
    }
  }
  if (slug === 'inspiration') gain += Math.min(3, threatAt(state, ally.player, ally, ally.position));
  return gain;
};

export const supportCardValue = (state: GameState, player: PlayerId, card: GodCardInput) => {
  if (!['healing', 'recovery', 'wave_of_life', 'inspiration', 'accuracy', 'acceleration'].includes(card.slug)) {
    return undefined;
  }
  const mass = card.slug === 'wave_of_life';
  const targets = mass ? state.units : godCardTargetCandidates(state, card, player);
  const values = targets.filter(u => u.player === player).map(u => supportTargetValue(state, card.slug, u));
  const benefit = mass ? values.reduce((sum, v) => sum + v, 0) : Math.max(0, ...values);
  if (benefit <= 0) return 0;
  return Math.max(0, 6 + benefit * 1.8 - godCardCost(card) * 0.35);
};

export const safeOrderTarget = (state: GameState, tile: ActionTile, target: Unit) =>
  !state.pendingReactivation && !(target.activated && target.reactivations >= 1) &&
  !(/ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name) && target.hp <= 1);

type Strike = {
  actor: Unit;
  target: Unit;
  damage: number;
  tileId: string;
  move?: { id: string; to: HexCoord; range: number };
  support?: 'heal' | 'inspire' | 'order' | 'reactivate' | 'cleanse';
  risk?: number;
  counters?: Map<string, number>;
  cost?: number;
  benefit?: number;
  prepared?: Unit;
  healing?: number;
  healLaw?: DamageLaw;
  law?: DamageLaw;
  inspiredLaw?: DamageLaw;
};

/** Учитываем только связки с одним перемещением и оплаченным действием после него. */
export const activationOptions = (state: GameState, unit: Unit, enemies: Unit[], allowSupport = true, patient?: Unit) => {
  const { actor, actions, active, usage } = availableAttacks(state, unit);
  const declared = active?.selectedActionId;
  const best = new Map<string, Strike>();
  const afterRun = hasScenarioArtifact(actor, 'stoneOtraaks') ? [] :
    (actor.specialAttackTiles ?? []).filter(tile => tile.requiresRunAction);
  const usable = [...actions, ...afterRun].filter(tile => tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack' ||
    (allowSupport && tile.kind === 'special' &&
      ['heal', 'inspire', 'order', 'reactivate', 'cleanse'].includes(specialActionCategory(tile) ?? '')));
  const consider = (from: Unit, tile: ActionTile, move?: Strike['move']) => {
    const travelRisk = () => {
      if (!move) return 0;
      const step = actions.find(item => item.id === move.id)!;
      return routeFor(state, unit, step, move.to, move.range)?.risk ?? Infinity;
    };
    const category = tile.kind === 'special' ? specialActionCategory(tile) : null;
    if (category === 'heal' || category === 'inspire' || category === 'order' ||
        category === 'reactivate' || category === 'cleanse') {
      const immediate = category === 'order' || category === 'reactivate';
      if (!specialActionAvailable(state, from, tile)) return;
      for (const target of specialActionTargets(state, from, tile)) {
        if (target.id === unit.id || (immediate ? !safeOrderTarget(state, tile, target) : target.activated && !(target === patient && category === 'heal'))) continue;
        const key = tile.id + ':' + target.id;
        if (best.get(key)?.risk === 0) continue;
        const risk = travelRisk();
        if (risk >= unit.hp || risk >= (best.get(key)?.risk ?? Infinity)) continue;
        const price = specialActionCost(tile);
        const cost = price?.variable ? target.hp : price?.amount ?? 0;
        let prepared: Unit | undefined;
        let benefit = 0;
        if (immediate) {
          const wound = Number(/ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name));
          prepared = { ...target, activated: false, hp: target.hp - wound };
          benefit = (target.activated ? 3 : 1) - wound;
        } else if (category === 'cleanse') {
          const markers = specialCleanseMarkers(tile);
          const stateMarkers = target.stateMarkers.filter(marker => !markers.includes(marker));
          benefit = (target.stateMarkers.length - stateMarkers.length) * 1.5;
          if (!benefit) continue;
          prepared = { ...target, stateMarkers };
        }
        const pool = tile.pool ?? { attack: 1, mastery: 0, agility: 0 };
        const healing = category === 'heal' ? Math.min(target.maxHp - target.hp,
          (2 * (pool.attack + Number(!!unit.inspiredUntilTurn)) + pool.mastery + pool.agility) / 3) : 0;
        if (category === 'heal' && healing <= 0) continue;
        best.set(key, { actor: unit, target, tileId: tile.id, support: category, healing,
          healLaw: category === 'heal' && target === patient ? healingLaw(tile, unit) : undefined,
          damage: 0, move, risk, cost, prepared, benefit });
      }
      return;
    }
    const pool = tile.pool ?? { attack: 0, mastery: 0, agility: 0 };
    for (const target of enemies) {
      const current = best.get(target.id);
      if (current?.tileId === tile.id && current.risk === 0) continue;
      const law = attackLaw(state, from, target, tile);
      const damage = forecast(law, Infinity).dealt;
      if (!damage) continue;
      const travel = travelRisk();
      if (travel >= unit.hp) continue;
      const counters = counterDamage(state, from, tile);
      const risk = travel + totalDamage(counters) * counterWeight;
      if (current && shotValue(target, law) - risk <= shotValue(target, current.law ?? miss) - (current.risk ?? 0)) continue;
      const inspiredLaw = attackLaw(state, from, target,
        { ...tile, pool: { ...pool, attack: pool.attack + 1 } });
      best.set(target.id, { actor: unit, target, damage, tileId: tile.id, move, law, inspiredLaw, risk, counters });
    }
  };
  for (const tile of usable) {
    if ((!declared || declared === tile.id) && checkActionLegality(actor, tile, usage).allowed) {
      consider(actor, tile);
    }
  }
  for (const move of actions) {
    if (move.kind !== 'step' && move.kind !== 'run' && move.kind !== 'rush') continue;
    if ((declared && declared !== move.id) || !checkActionLegality(actor, move, usage).allowed) continue;
    const after = { ...actor, timeMarkers: actor.timeMarkers - move.timeCost };
    const terrain = state.terrain.get(hexKey(actor.position));
    const range = (move.kind === 'rush' ? move.range : move.kind === 'run' ? effectiveRunMovement(actor, terrain) :
      effectiveMovement(actor, terrain)) - (usage.rotationCost ?? 0);
    const used = { ...usage, timeSpent: usage.timeSpent + move.timeCost, actionIds: [...usage.actionIds, move.id] };
    const subsequent = move.kind === 'rush' ? rushFollowUpTiles(actor, move)
      .filter(t => t.kind === 'meleeAttack' || t.kind === 'rangedAttack') : usable;
    const follow = subsequent.filter(tile => checkActionLegality(after, tile, used).allowed &&
      (tile.kind === 'special' || enemies.some(enemy => {
        if (best.get(enemy.id)?.tileId === tile.id) return false;
        if (actor.size !== 'infantry' || enemy.size !== 'infantry') return true;
        // Верхняя граница в Гексах, до дорогого поиска маршрутов по полю.
        const reach = tile.kind === 'rangedAttack' ? tile.range * 3 + 2 : tile.range;
        return hexDistance(actor.position, enemy.position) <= range + reach;
      })));
    if (!follow.length) continue;
    const profile = movementProfile(state, actor);
    const cells = declared && active ? active.reachable : reachableAnchors(actor.position,
      Math.max(0, range), profile.step, profile.isAnchor,
      profile.canPass, profile.canStop);
    for (const to of cells) {
      const moved = { ...after, position: to };
      if (state.terrain.size && footprintHazardContacts(state, actor, to).length) continue;
      for (const tile of follow) {
        if (tile.kind === 'rangedAttack' && !tile.assault &&
            enemies.some(e => unitsAdjacent(moved, e, state.hexsonCenters))) continue;
        consider(moved, tile, { id: move.id, to, range });
      }
    }
  }
  return [...best.values()];
};

// При равенстве бросают заново. Из дополнительных кубиков оставляют три лучших.
export const initiativeChance = (state: GameState, player: PlayerId) => {
  const tricks = masterOfTricksBonus(state.units);
  const dice = (p: PlayerId) => 3 + tricks[p] + (state.initiativeBonus[p] ?? 0);
  const rank = (r: ReturnType<typeof pool>[number]) =>
    4 * Math.min(3, r.critical) + Math.min(Math.max(0, 3 - r.critical), r.normal);
  let win = 0;
  let loss = 0;
  for (const a of pool('attack', dice(player))) for (const b of pool('attack', dice(other(player)))) {
    if (rank(a) > rank(b)) win += a.p * b.p;
    if (rank(a) < rank(b)) loss += a.p * b.p;
  }
  return win + loss ? win / (win + loss) : 0.5;
};

// Одну конечную позицию нельзя одновременно отдать двум атакующим.
const compatible = (state: GameState, a: Strike, b: Strike) => a.actor.id !== b.actor.id && (
  !a.move || !b.move || !footprintsOverlap(
    unitFootprint({ ...a.actor, position: a.move.to }, state.hexsonCenters),
    unitFootprint({ ...b.actor, position: b.move.to }, state.hexsonCenters)));

export const leaderDanger = (state: GameState, leader: Unit) => {
  const candidates = state.units.filter(enemy => enemy.player !== leader.player &&
    alive(enemy) && !enemy.activated && !enemy.isItem && enemyThreat(state, enemy, leader) > 0);
  if (candidates.length < 2) return null;
  const hits = candidates.flatMap(enemy => activationOptions(state, enemy, [leader], false));
  const lines: { actors: Unit[]; law: DamageLaw }[] = [];
  for (const [i, first] of hits.entries()) {
    lines.push({ actors: [first.actor], law: first.law! });
    for (let j = i + 1; j < hits.length; j++) {
      const second = hits[j]!;
      if (!compatible(state, first, second)) continue;
      const pair = combineDamage(first.law!, second.law!);
      lines.push({ actors: [first.actor, second.actor], law: pair });
      for (let k = j + 1; k < hits.length; k++) {
        const third = hits[k]!;
        if (compatible(state, first, third) && compatible(state, second, third)) {
          lines.push({ actors: [first.actor, second.actor, third.actor], law: combineDamage(pair, third.law!) });
        }
      }
    }
  }
  if (!lines.some(line => line.actors.length >= 2)) return null;
  const risk = (hp: number, removed?: Unit) => {
    let worst = 0;
    for (const line of lines) {
      if (removed && line.actors.some(u => u.id === removed.id)) continue;
      worst = Math.max(worst, forecast(line.law, hp).kill);
    }
    return worst;
  };
  return { leader, kill: risk(leader.hp), risk };
};

type Danger = NonNullable<ReturnType<typeof leaderDanger>>;

const rescueGain = (danger: Danger, hit: Strike) => {
  const { leader, kill, risk } = danger;
  if (hit.actor === leader) return 0;
  if (hit.support === 'heal' && hit.target === leader && hit.healLaw) {
    return hit.healLaw.reduce((sum, p, n) =>
      sum + p * (kill - risk(Math.min(leader.maxHp, leader.hp + n))), 0);
  }
  if (!hit.law) return 0;
  return forecast(hit.law, hit.target.hp).kill * (kill - risk(leader.hp, hit.target));
};

// При лечении любой успех, включая критический, восстанавливает одну жизнь.
const healingLaw = (tile: ActionTile, actor: Unit) => {
  const dice = tile.pool ?? { attack: 1, mastery: 0, agility: 0 };
  let law = miss;
  for (const type of ['attack', 'mastery', 'agility'] as const) {
    const n = dice[type] + Number(type === 'attack' && !!actor.inspiredUntilTurn);
    const outcomes: number[] = [];
    for (const roll of pool(type, n)) {
      const healed = roll.normal + roll.critical;
      outcomes[healed] = (outcomes[healed] ?? 0) + roll.p;
    }
    law = combineDamage(law, outcomes);
  }
  return law;
};

type Combination = {
  rescue?: number;
  first: Strike;
  reply?: Pick<Strike, 'actor' | 'target' | 'damage'>;
  next?: Strike;
  secondReply?: Pick<Strike, 'actor' | 'target' | 'damage'>;
  value: number;
  /** Выигрыш относительно другого первого бойца или другой цели в текущей активации. */
  advantage: number;
};

const groupOf = (unit: Unit) => unit.temporaryActivationGroupId ?? unit.linkGroupId ??
  unit.coActivationGroupId ?? (unit.compositeGroupId ? `composite:${unit.compositeGroupId}` : null);

/** Две разные активации. Для каждого начала ищем худший ответ с лучшим
 * доступным продолжением. После реального действия расчёт строится заново. */
const searchCombination = (state: GameState, player: PlayerId): Combination | null => {
  const fighters = state.units.filter(unit => alive(unit) && !unit.isItem);
  const allies = fighters.filter(unit => unit.player === player);
  const ready = allies.filter(unit => !unit.activated);
  if (!ready.length || allies.length < 2) return null;
  const leader = allies.find(unit => unit.isLeader);
  const forecastLeader = leader && leaderDanger(state, leader);
  const danger = forecastLeader && forecastLeader.kill >= 0.25 ? forecastLeader : null;
  if (!danger && ready.length === 1 && ![...ready[0]!.attackTiles, ...(ready[0]!.temporaryActionTiles ?? [])]
    .some(tile => tile.kind === 'special' && ['order', 'reactivate'].includes(specialActionCategory(tile) ?? ''))) {
    return null;
  }
  const enemies = fighters.filter(unit => unit.player !== player);
  const active = ready.find(unit => unit.id === state.activation?.unitId);
  const attacks = active ? activationOptions(state, active, enemies, true, danger?.leader) : [];
  if (state.activation && !attacks.length) return null;
  for (const unit of ready) {
    if (unit !== active) attacks.push(...activationOptions(state, unit, enemies, true, danger?.leader));
  }
  if (!danger && new Set(attacks.map(hit => hit.actor.id)).size < 2 && !attacks.some(hit => hit.prepared)) return null;
  const consecutive = state.cardEffects.some(effect => effect.cardSlug === 'reconnaissance' &&
    effect.trigger === 'activationEnd' && effect.player === other(player));
  const replies = enemies.filter(enemy => !enemy.activated && !consecutive).flatMap(enemy => {
    const { tiles } = availableAttacks(state, enemy);
    const actor = { ...enemy, attackTiles: tiles };
    return allies.map(target => ({
      actor: enemy, target, source: actor, law: replyLaw(state, actor, target),
    }));
  });
  const lossWeight = lossWeightFor(state, player);
  // Считаем угрозу после Шага только один раз для пары враг/позиция.
  const projected = new Map<string, DamageLaw>();
  const finish = new Map(fighters.map(u => [u, finishValue(state, u)]));
  const stakes = new Map(allies.map(u => [u, casualtySwing(state, u)]));
  const price = (u: Unit, law: DamageLaw, hp = u.hp) =>
    exchangeValue(u, law, finish.get(u) ?? 0, hp) + (u.player === player
      ? lossPremium(u, forecast(law, hp).kill, stakes.get(u) ?? 0) : 0);
  const incoming = (reply: typeof replies[number], hit: Strike) => {
    if (!hit.move || reply.target !== hit.actor) return reply.law;
    const key = [reply.actor.id, hit.actor.id, hexKey(hit.move.to)].join(':');
    let value = projected.get(key);
    if (value === undefined) {
      value = replyLaw(state, reply.source, { ...hit.actor, position: hit.move.to });
      projected.set(key, value);
    }
    return value;
  };
  const openings = new Map<Unit, Combination>();
  for (const first of attacks) {
    if (state.activation && first.actor.id !== state.activation.unitId) continue;
    const group = groupOf(first.actor);
    if (state.pendingActivationGroupId && group !== state.pendingActivationGroupId) continue;
    const grouped = group && ready.some(ally => ally !== first.actor && groupOf(ally) === group);
    const initial = first.law ?? miss;
    const survival = 1 - forecast(initial, first.target.hp).kill;
    const firstValue = price(first.target, initial);
    const moved = first.move && { ...first.actor, position: first.move.to };
    const immediate = first.support === 'order' || first.support === 'reactivate';
    const continuations = first.prepared
      ? activationOptions(state, first.prepared, enemies, false)
      : attacks;
    // Достаточно двух лучших продолжений от разных бойцов: за один ответ
    // противник может выбить только одного из них.
    const choices = new Map<Unit, { hit: Strike; score: number }>();
    for (const hit of continuations) {
      if (hit.support || hit.actor === first.actor || (grouped && groupOf(hit.actor) !== group)) continue;
      if (first.support && first.target.id !== hit.actor.id) continue;
      if (moved && hit.move && footprintsOverlap(unitFootprint(moved, state.hexsonCenters),
          unitFootprint({ ...hit.actor, position: hit.move.to }, state.hexsonCenters))) continue;
      const law = (first.support === 'inspire' ? hit.inspiredLaw : hit.law) ?? miss;
      const damage = forecast(law, Infinity).dealt;
      const extra = hit.target === first.target
        ? price(hit.target, combineDamage(initial, law)) - firstValue
        : price(hit.target, law);
      let risk = hit.risk ?? 0;
      for (const [id, counter] of hit.counters ?? []) {
        if (first.counters?.has(id) || (survival < 1e-9 && id === first.target.id)) {
          risk -= counter * counterWeight;
        }
      }
      const score = extra - (hit.move ? 0.4 : 0) -
        lossWeight * tradeValue(hit.actor, risk);
      const actor = first.prepared ? first.target : hit.actor;
      if (score > (choices.get(actor)?.score ?? 0)) choices.set(actor, { hit: { ...hit, actor, damage, law, risk }, score });
    }
    const [main, backup] = [...choices.values()].sort((a, b) => b.score - a.score);
    const saved = danger ? rescueGain(danger, first) : 0;
    const benefit = saved * (8 + (leader ? finish.get(leader) ?? 0 : 0)) * lossWeight;
    const sacrifice = first.support ? tradeValue(first.actor, first.risk ?? 0) + (first.cost ?? 0) * 0.4 : 0;
    const rescue = saved >= 0.1 && benefit > sacrifice ? benefit : 0;
    if (first.support && !main && !rescue) continue;
    const opening = (first.support ? first.healing ?? 0 : firstValue) -
      (first.move ? 0.4 : 0) - lossWeight * tradeValue(first.actor, first.risk ?? 0) +
      (first.benefit ?? 0) - (first.cost ?? 0) * 0.4;
    const line: Combination = {
      first, next: main?.hit, value: opening + 0.8 * (main?.score ?? 0), advantage: 0,
    };
    for (const reply of grouped || immediate ? [] : replies) {
      const responseChance = reply.actor === first.target ? survival : 1;
      if (responseChance < 1e-9) continue;
      const response = incoming(reply, first);
      if (response === miss) continue;
      const hp = reply.target.hp + (reply.target === first.target ? first.healing ?? 0 : 0);
      const { kill, dealt: damage } = forecast(response, hp);
      if (!damage) continue;
      const skippedCounter = first.counters?.get(reply.actor.id) ?? 0;
      const refund = (hit: Strike, counter: number) => counter ?
        tradeValue(hit.actor, hit.risk ?? 0) -
        tradeValue(hit.actor, (hit.risk ?? 0) - counterWeight * counter) : 0;
      // Третья активация зависит от того, пережил ли союзник первый ответ.
      // В четвёртой учитываем накопленный урон и вероятность гибели атакующего.
      const continuation = (lost: boolean) => {
        const next = lost && reply.target === main?.hit.actor ? backup : main;
        const skipped = skippedCounter ? 0 : next?.hit.counters?.get(reply.actor.id) ?? 0;
        let follow: Combination['secondReply'];
        let danger = 0;
        if (next) for (const second of replies) {
          if (second.actor === reply.actor || first.counters?.has(second.actor.id) ||
              next.hit.counters?.has(second.actor.id)) continue;
          const same = second.target === reply.target;
          if (same && lost) continue;
          const harm = incoming(second, second.target === next.hit.actor ? next.hit : first);
          if (harm === miss) continue;
          const prior = second.actor === first.target ? initial : miss;
          const hits = second.actor === next.hit.target ? combineDamage(prior, next.hit.law ?? miss) : prior;
          const chance = 1 - forecast(hits, second.actor.hp).kill;
          // При гибели после первого удара прирост нулевой. Нормируем на ветку выживания.
          const cost = chance * (same
            ? (price(reply.target, combineDamage(response, harm), hp) -
              price(reply.target, response, hp)) / Math.max(1e-9, 1 - kill)
            : price(second.target, harm, second.target.hp +
              (second.target === first.target ? first.healing ?? 0 : 0)));
          if (cost > danger) {
            danger = cost;
            follow = { actor: second.actor, target: second.target, damage: forecast(harm, Infinity).dealt };
          }
        }
        const score = 0.8 * (next ? next.score + lossWeight * refund(next.hit, skipped) : 0) -
          lossWeight * 0.45 * danger;
        return { next, follow, score };
      };
      const aliveBranch = continuation(false);
      const deadBranch = kill > 0 ? continuation(true) : aliveBranch;
      const { next, follow } = kill >= 0.5 ? deadBranch : aliveBranch;
      const onReply = opening + lossWeight * (refund(first, skippedCounter) - price(reply.target, response, hp)) +
        (1 - kill) * aliveBranch.score + kill * deadBranch.score +
        // Стоимость ещё не сыгравшей активации уже реализована первым бойцом.
        (reply.target === first.actor ? kill * lossWeight : 0);
      const noReply = opening + 0.8 * (main?.score ?? 0);
      const value = noReply + responseChance * (onReply - noReply);
      if (value < line.value) {
        line.value = value;
        // В описании показываем наиболее вероятную ветку.
        line.reply = responseChance >= 0.5 ? { actor: reply.actor, target: reply.target, damage } : undefined;
        line.secondReply = responseChance >= 0.5 ? follow : undefined;
        line.next = responseChance >= 0.5 ? next?.hit : main?.hit;
      }
    }
    if (rescue) {
      line.rescue = rescue;
      line.value += rescue;
    }
    const key = state.activation ? first.target : first.actor;
    if (line.value > (openings.get(key)?.value ?? -Infinity)) openings.set(key, line);
  }
  const [best, alternative] = [...openings.values()].sort((a, b) => b.value - a.value);
  if (!best) return null;
  if (alternative) best.advantage = best.value - alternative.value;
  return best;
};

const combinations = new WeakMap<GameState, Map<PlayerId, Combination | null>>();
export const activationCombination = (state: GameState, player: PlayerId): Combination | null => {
  let plans = combinations.get(state);
  if (!plans) {
    plans = new Map();
    combinations.set(state, plans);
  }
  if (!plans.has(player)) plans.set(player, searchCombination(state, player));
  return plans.get(player)!;
};

type GuardMove = { unitId: string; actionId: string; to: HexCoord; value: number };
const guards = new WeakMap<GameState, Map<PlayerId, GuardMove | null>>();

// Сравниваем позиции по лучшей доступной атаке каждого врага.
// После перестроения заново ищем обходы и выстрелы с другой позиции.
const planGuard = (state: GameState, player: PlayerId): GuardMove | null => {
  const leader = state.units.find(u => u.player === player && u.isLeader && alive(u));
  if (!leader) return null;
  const targets = state.units.filter(u => u.player !== player && alive(u) && !u.isItem);
  const enemies = targets.filter(u => !u.activated);
  const threats = enemies.filter(u => enemyThreat(state, u, leader) > 0);
  const battery = batteryRisk(state, leader);
  if (!threats.length && battery < 1.5) return null;
  const incoming = (board: GameState, target: Unit, foes: Unit[]) =>
    foes.flatMap(u => activationOptions(board, u, [target], false));
  const hits = incoming(state, leader, threats);
  const score = scoreMatch(state.scenario, state.stats);
  const protectLead = state.turn >= MAX_TURNS - 2 && score[player] > score[other(player)];
  const danger = (attacks: Strike[]) => {
    const sequence: Strike[] = [];
    for (const hit of [...attacks].sort((a, b) => b.damage - a.damage)) {
      if (sequence.every(earlier => compatible(state, earlier, hit))) sequence.push(hit);
      if (sequence.length === 3) break;
    }
    const law = sequence.reduce((sum, hit) => combineDamage(sum, hit.law ?? miss), miss);
    const { kill, dealt } = forecast(law, leader.hp);
    return dealt + kill * ((protectLead ? 10 : 6) + finishValue(state, leader));
  };
  const before = Math.max(danger(hits), battery);
  if (before < 1.5) return null;
  const lanes = new Set<string>();
  for (const hit of hits) {
    if (!hit.move) continue;
    const move = availableAttacks(state, hit.actor).actions.find(m => m.id === hit.move!.id);
    if (!move) continue;
    const route = routeFor(state, hit.actor, move, hit.move.to, hit.move.range);
    for (const cell of route?.path.slice(1) ?? []) {
      for (const hex of unitFootprint({ ...hit.actor, position: cell }, state.hexsonCenters).hexes) {
        lanes.add(hexKey(hex));
      }
    }
  }
  let best: GuardMove | null = null;
  for (const unit of state.units) {
    if (unit.player !== player || !alive(unit) || unit.isItem || unit.activated ||
        (state.activation && state.activation.unitId !== unit.id) ||
        (state.pendingActivationGroupId && groupOf(unit) !== state.pendingActivationGroupId)) continue;
    const retreat = unit === leader;
    const screen = hasAbility(unit, 'ЖИВАЯ СТЕНА') || hasAbility(unit, 'ИСПОЛИН') || highPlatformLevel(unit) > 0;
    if (!retreat && !screen && !lanes.size) continue;
    const { actor, actions, active, usage } = availableAttacks(state, unit);
    const move = actions.find(m => m.kind === 'step');
    if (!move || (active?.selectedActionId && active.selectedActionId !== move.id) ||
        !checkActionLegality(actor, move, usage).allowed) continue;
    const profile = movementProfile(state, actor);
    const range = effectiveMovement(actor, state.terrain.get(hexKey(actor.position))) - (usage.rotationCost ?? 0);
    const cells = active?.selectedActionId ? active.reachable : reachableAnchors(actor.position,
      range, profile.step, profile.isAnchor, profile.canPass, profile.canStop);
    // Сравниваем доступное добивание с тем, которое останется после шага.
    const attackValue = (board: GameState, from: Unit, spent: boolean) => {
      const used = spent ? { ...usage, timeSpent: usage.timeSpent + move.timeCost,
        actionIds: [...usage.actionIds, move.id] } : usage;
      let value = 0;
      for (const tile of actions) {
        if (tile.reaction || (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') ||
            !checkActionLegality(from, tile, used).allowed) continue;
        for (const target of targets) {
          const chance = forecast(attackLaw(board, from, target, tile), target.hp).kill;
          if (chance > 0) value = Math.max(value, chance * (3 + finishValue(state, target)));
        }
      }
      return value;
    };
    const now = attackValue(state, actor, false);
    const options: { to: HexCoord; board: GameState; cost: number; estimate: number }[] = [];
    for (const to of cells) {
      const moved = { ...unit, position: to };
      const footprint = unitFootprint(moved, state.hexsonCenters);
      const blocks = footprint.hexes.some(hex => lanes.has(hexKey(hex)));
      if (!retreat && ((!blocks && !screen) || blocksLeaderExit(state, moved))) continue;
      if (footprintHazardContacts(state, actor, to).length ||
          footprint.hexes.some(hex => state.whirlwinds.some(v => hexKey(v.position) === hexKey(hex))) ||
          state.units.some(u => u !== unit && alive(u) && !u.isItem &&
            footprintsOverlap(footprint, unitFootprint(u, state.hexsonCenters)))) continue;
      const board = { ...state, units: state.units.map(u => u === unit ? moved : u) };
      if (!retreat && !blocks && !hits.some(hit =>
        !canSeeInState(board, hit.move ? { ...hit.actor, position: hit.move.to } : hit.actor, leader).visible)) continue;
      const risk = routeFor(state, unit, move, to, range)?.risk ?? Infinity;
      if (risk >= unit.hp) continue;
      const exposure = threatAt(board, player, moved, to);
      const cost = tradeValue(unit, risk) + (retreat ? 0 : 0.45 * tradeValue(unit, exposure));
      options.push({ to, board, cost, estimate: cost + (retreat ? exposure + batteryRisk(state, moved) : 0) });
    }
    // Ограничиваем дорогой пересчёт путей, особенно для больших отрядов.
    for (const { to, board, cost } of options.sort((a, b) => a.estimate - b.estimate).slice(0, 3)) {
      const target = retreat ? board.units.find(u => u.id === leader.id)! : leader;
      const after = Math.max(danger(incoming(board, target, enemies)),
        retreat ? batteryRisk(state, target) : batteryRisk(board, target));
      const gain = before - after;
      const remaining = { ...actor, position: to, timeMarkers: actor.timeMarkers - move.timeCost };
      const missed = now > 0 ? Math.max(0, now - attackValue(board, remaining, true)) : 0;
      const value = Math.min(9, gain * 1.4 * lossWeightFor(state, player) - cost - missed);
      if (gain >= 1 && value > (best?.value ?? 1)) best = { unitId: unit.id, actionId: move.id, to, value };
    }
  }
  return best;
};

export const leaderGuard = (state: GameState, player: PlayerId) => {
  let plans = guards.get(state);
  if (!plans) guards.set(state, plans = new Map());
  if (!plans.has(player)) plans.set(player, planGuard(state, player));
  return plans.get(player)!;
};


// Бонус за построение применяется и при выставлении бойца после офицера,
// и при обратном порядке. Во время движения готовим также следующий ход.
const isOfficer = (u: Unit) => officerKeywords(u.abilities).length > 0;
const autoOfficer = (u: Unit) => hasAbility(u, 'БОЕВОЙ ВОЖАК') || hasAbility(u, 'ТЕНЬ ШАКТАНА') ||
  hasAbility(u, 'ЗА ТОЛЕРО') || /ШАКТАН/i.test(u.name) ||
  u.abilities?.some(a => /ОПТИЧЕСКИЙ МАНИПУЛЯТОР/i.test(a.name));

export const formationValue = (state: GameState, moved: Unit) => {
  if (moved.isItem) return 0;
  const officers = state.units.filter(u => u.player === moved.player &&
    (u.id === moved.id || alive(u)) && (isOfficer(u) || autoOfficer(u)));
  if (!officers.length) return 0;
  const board = { ...state, units: state.units.map(u => {
    const placed = u.id === moved.id ? moved : u;
    return placed.player === moved.player && placed.activated ? { ...placed, activated: false } : placed;
  }) };
  let best = 0;
  for (const u of officers) {
    const officer = u.id === moved.id ? moved : u;
    const members = isOfficer(officer) ? officerCandidatesFor(board, officer) : autoActivationCompanionsFor(board, officer);
    if (u.id !== moved.id && !members.some(v => v.id === moved.id)) continue;
    const limit = isOfficer(officer) ? 2 : members.length;
    const available = u.id === moved.id ? Math.min(limit, members.length) : Number(members.length <= limit);
    best = Math.max(best, available * 1.4);
  }
  return best;
};

type OfficerPlan = { ids: string[]; value: number };
const officersByBoard = new WeakMap<GameState, Map<string, OfficerPlan>>();
export const officerPlan = (state: GameState, officer: Unit): OfficerPlan => {
  const empty: OfficerPlan = { ids: [], value: 0 };
  if (state.pendingActivationGroupId || officer.activated || !alive(officer)) return empty;
  let cache = officersByBoard.get(state);
  if (!cache) officersByBoard.set(state, cache = new Map());
  const cached = cache.get(officer.id);
  if (cached) return cached;
  const selectable = isOfficer(officer);
  const candidates = selectable ? officerCandidatesFor(state, officer) : autoActivationCompanionsFor(state, officer);
  if (!candidates.length) return empty;
  const foes = state.units.filter(u => u.player !== officer.player && alive(u) && !u.isItem);
  const plans = [officer, ...candidates].map(unit => ({
    unit, hits: activationOptions(state, unit, foes, false),
  }));
  const main = plans[0]!;
  // Сравниваем индивидуальную и совместную вероятность добивания.
  // В одной группе между союзниками нет обычной активации соперника.
  let best = empty;
  const evaluate = (members: typeof plans) => {
    const group = [main, ...members];
    // Сравниваем согласованные наборы атак. Каждый участник занимает
    // одно место и наносит удар лишь по одной цели. Урон сверх HP не ценится.
    type Branch = { shots: Strike[]; value: number };
    let lines: Branch[] = [{ shots: [], value: 0 }];
    for (const item of group) {
      const next = [...lines];
      for (const line of lines) for (const hit of item.hits) {
        if (!hit.law || line.shots.some(prev => !compatible(state, prev, hit))) continue;
        const target = hit.target;
        const prior = line.shots.filter(prev => prev.target.id === target.id)
          .reduce((law, prev) => combineDamage(law, prev.law!), miss);
        const after = combineDamage(prior, hit.law);
        const first = forecast(prior, target.hp);
        const last = forecast(after, target.hp);
        const gain = (last.kill - first.kill) *
          (finishValue(state, target) + (target.activated ? 2 : 5)) +
          (last.dealt - first.dealt) * 0.8 - (hit.risk ?? 0);
        if (gain > 0) next.push({ shots: [...line.shots, hit], value: line.value + gain });
      }
      lines = next.sort((a, b) => b.value - a.value).slice(0, 12);
    }
    const solo = Math.max(0, ...main.hits.map(hit => {
      const result = forecast(hit.law!, hit.target.hp);
      return result.kill * (finishValue(state, hit.target) + (hit.target.activated ? 2 : 5)) +
        result.dealt * 0.8 - (hit.risk ?? 0);
    }));
    const value = Math.max(0, lines[0]!.value - solo) + 0.35 * members.length;
    if (value > best.value) best = { ids: members.map(m => m.unit.id), value };
  };
  if (!selectable) evaluate(plans.slice(1));
  else for (let i = 1; i < plans.length; i++) {
    evaluate([plans[i]!]);
    for (let j = i + 1; j < plans.length; j++) evaluate([plans[i]!, plans[j]!]);
  }
  cache.set(officer.id, best);
  return best;
};

// Лидер с «Вдохновением» (обе версии Ричарда) может подготовить удар
// союзника. После любой активации заново проверяем, живо ли орудие.
type AssaultOrder = { gun: Unit; hit: Strike; weight: number };
const assaultCache = new WeakMap<GameState, Map<PlayerId, AssaultOrder | null>>();
export const assaultOrder = (state: GameState, player: PlayerId): AssaultOrder | null => {
  let plans = assaultCache.get(state);
  if (!plans) assaultCache.set(state, plans = new Map());
  if (plans.has(player)) return plans.get(player)!;
  const leader = state.units.find(u => u.player === player && u.isLeader && alive(u) &&
    u.attackTiles.some(t => t.kind === 'special' && specialActionCategory(t) === 'inspire'));
  plans.set(player, null);
  if (!leader) return null;
  const guns = state.units.filter(u => u.player !== player && alive(u) && !u.isItem && artillery(u));
  if (!guns.length) return null;
  let best: AssaultOrder | null = null;
  for (const ally of state.units) {
    if (ally.player !== player || ally.isLeader || !alive(ally) || ally.activated || ally.isItem ||
        (state.pendingActivationGroupId && !state.activation && groupOf(ally) !== state.pendingActivationGroupId) ||
        (state.activation && state.activation.unitId !== leader.id && state.activation.unitId !== ally.id)) continue;
    for (const hit of activationOptions(state, ally, guns, false)) {
      const gun = hit.target;
      const { kill, dealt } = forecast(hit.law!, gun.hp);
      const pressure = !gun.activated && enemyThreat(state, gun, leader) > 0;
      const weight = Math.min(7, (pressure ? 1.5 : 0) + kill * 5 + Math.min(2, dealt * 0.6)
        - (hit.risk ?? 0) - (gun.activated ? 1 : 0));
      if (weight > (best?.weight ?? 1)) best = { gun, hit, weight };
    }
  }
  plans.set(player, best);
  return best;
};

// Тяжёлый оглушающий удар может снять все жизни пешего Ричарда.
// Проверяем подход по реальному полю после переноса лидера, включая экраны.
const hammerCache = new WeakMap<GameState, Map<string, number>>();
export const hammerRisk = (state: GameState, leader: Unit, only?: Unit): number => {
  if (!inspiringLeader(leader)) return 0;
  let cache = hammerCache.get(state);
  if (!cache) hammerCache.set(state, cache = new Map());
  const key = [leader.id, leader.hp, hexKey(leader.position), only?.id].join(':');
  const known = cache.get(key);
  if (known !== undefined) return known;
  let worst = 0;
  for (const enemy of only ? [only] : state.units) {
    if (!alive(enemy) || enemy.player === leader.player || enemy.isItem || enemy.activated) continue;
    const hammer = enemy.attackTiles.find(t => t.kind === 'meleeAttack' && !t.reaction &&
      (t.damage ?? 0) >= 5 && (t.effectOnCritical === 'stunned' || t.targetMarkers?.includes('stunned')));
    if (!hammer) continue;
    const gap = attackDistance(enemy, leader, state.hexsonCenters, 'melee') - hammer.range;
    const step = effectiveMovement(enemy, state.terrain.get(hexKey(enemy.position)));
    const reach = activationBudget(enemy) >= hammer.timeCost + 2
      ? Math.max(step, effectiveRunMovement(enemy, state.terrain.get(hexKey(enemy.position)))) : step;
    if (gap > reach) continue;
    const board = { ...state, units: state.units.map(u => u.id === leader.id ? leader : u) };
    const hit = activationOptions(board, enemy, [leader], false)
      .find(h => h.tileId === hammer.id);
    if (!hit?.law) continue;
    const { kill, dealt } = forecast(hit.law, leader.hp);
    const danger = (kill * 10 + Math.min(3, dealt)) * (hit.move ? 0.85 : 1);
    worst = Math.max(worst, danger);
  }
  cache.set(key, worst);
  return worst;
};
