/**
 * Перебор последовательностей атак бота: сколько ударов, по каким целям и
 * в каком порядке успевает нанести Миниатюра за оставшиеся Маркеры Времени.
 *
 * Модуль отдельный от общей эвристики, чтобы перебор можно было тестировать
 * и бенчмаркать без загрузки всей оценки позиции.
 */
import { canSeeInState, type GameState } from '../store/gameStore';
import { actionsFor, checkActionLegality, type ActivationUsage } from '../lib/actions';
import { hasHadirLabas, hasScenarioArtifact } from '../lib/abilities';
import {
  ACTIVATION_TIME_MARKERS,
  MAX_TIME_MARKERS,
  effectiveMovement,
  effectiveRunMovement,
} from '../lib/stateMarkers';
import { hexDistance, hexKey, hexsonStepDistance } from '../lib/hex';
import { isCoverTerrain } from '../types/game';
import { attackDistance, isHexsonMover, unitFootprint } from '../lib/footprint';
import { combineDamage, damageLaw, forecast, miss, type DamageLaw } from './odds';
import type { ActionTile, HexCoord, Unit } from '../types/game';

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

export const attackLaw = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
): DamageLaw => {
  if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') return miss;
  const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
  const distance = attackDistance(
    attacker,
    target,
    state.hexsonCenters,
    kind,
  );
  if (distance > tile.range) return miss;
  if (!canSeeInState(state, attacker, target).visible) return miss;
  return damageLaw(state, attacker, target, tile);
};

export const expectedDamageOf = (...args: Parameters<typeof attackLaw>) =>
  forecast(attackLaw(...args), Infinity).dealt;

export type SequenceStep = {
  targetId: string;
  tileId: string;
  timeCost: number;
  damage: number;
  killChance: number;
};

/** Ожидаемые маркеры после начала активации, без случайных бонусов. */
export const activationBudget = (unit: Unit): number => {
  const gain = unit.reserveActivationPenalty
    ? Math.max(0, ACTIVATION_TIME_MARKERS - 1)
    : hasScenarioArtifact(unit, 'stoneOtraaks') ? 3 : ACTIVATION_TIME_MARKERS;
  return Math.min(MAX_TIME_MARKERS, unit.timeMarkers + gain + (hasHadirLabas(unit) ? 1 : 0));
};

// Стрельба измеряется в Гексонах, а пехота идёт по Гексам.
// Кэшируем минимальное перемещение до каждого Гексона без учёта препятствий.
const firingOrigins = new WeakMap<GameState, Map<Unit, { center: HexCoord; cost: number }[]>>();

const movementToRange = (state: GameState, enemy: Unit, target: Unit, tile: ActionTile) => {
  let byUnit = firingOrigins.get(state);
  if (!byUnit) {
    byUnit = new Map();
    firingOrigins.set(state, byUnit);
  }
  let origins = byUnit.get(enemy);
  if (!origins) {
    const from = unitFootprint(enemy, state.hexsonCenters);
    origins = [...state.hexsonCenters].map(key => {
      const [q, r] = key.split(',').map(Number);
      const center = { q: q!, r: r! };
      // Радиус Гексона — один Гекс от центра.
      const cost = Math.min(...from.hexes.map(hex => hexDistance(hex, center))) - 1;
      return { center, cost };
    }).sort((a, b) => a.cost - b.cost);
    byUnit.set(enemy, origins);
  }
  const targets = unitFootprint(target, state.hexsonCenters).hexsons;
  return origins.find(({ center }) => targets.some(to =>
    (tile.kind === 'rangedAttack' ? hexsonStepDistance(center, to) : hexDistance(center, to) / 3)
      <= tile.range,
  ))?.cost ?? Infinity;
};

/** Одна лучшая угроза от противника. Альтернативные атаки не складываются. */
export const enemyThreat = (
  state: GameState, enemy: Unit, target: Unit, meleeOnly = false,
  onBest?: (law: DamageLaw, weight: number) => void,
): number => {
  if (enemy.isItem) return 0;
  let best = 0;
  const terrain = state.terrain.get(hexKey(target.position));
  const covered = terrain && isCoverTerrain(terrain.type);
  const origin = state.terrain.get(hexKey(enemy.position));
  const budget = state.activation?.unitId === enemy.id ? enemy.timeMarkers : activationBudget(enemy);
  for (const tile of enemy.attackTiles) {
    if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') continue;
    if (tile.oneShot && enemy.stateMarkers.includes('discharged')) continue;
    const melee = tile.kind === 'meleeAttack';
    if (meleeOnly && (!melee || tile.reaction || enemy.activated)) continue;
    const distance = attackDistance(enemy, target, state.hexsonCenters, melee ? 'melee' : 'ranged');
    let weight = 1;
    if (enemy.activated) {
      // После активации остаётся только риск провокации вблизи.
      if (tile.reaction || (!melee && !tile.assault) || distance > Math.min(1, tile.range)) continue;
      weight = 0.35;
    } else {
      const remaining = (tile.reaction ? enemy.timeMarkers : budget) - tile.timeCost;
      if (remaining < 0) continue;
      if (distance > tile.range || tile.requiresRunAction) {
        if (tile.reaction || enemy.statuses.includes('entangled')) continue;
        if (enemy.noStepRunUntilTurn || enemy.noStepRunUntilActivation || remaining < 1) continue;
        const gap = !isHexsonMover(enemy.size) && (!melee || isHexsonMover(target.size))
          ? movementToRange(state, enemy, target, tile)
          : distance - tile.range;
        const step = !tile.requiresRunAction && remaining >= 1 && enemy.canStep !== false &&
          gap <= effectiveMovement(enemy, origin);
        const run = remaining >= 2 && enemy.canRun !== false && !enemy.statuses.includes('rampage') &&
          enemy.scenarioArtifact !== 'cursedHorn' && gap <= effectiveRunMovement(enemy, origin);
        if (!step && !run) continue;
        weight = step ? 0.65 : 0.45;
      }
    }
    if (!canSeeInState(state, enemy, target).visible) continue;
    const law = damageLaw(state, enemy, target, tile);
    const reach = weight * (covered && !melee ? 0.55 : 1);
    const damage = forecast(law, Infinity).dealt * reach;
    if (damage > best) {
      best = damage;
      onBest?.(law, reach);
    }
  }
  return best;
};

/** Вес выхода на дистанцию и укрытия переносим в вероятность нулевого урона. */
export const replyLaw = (state: GameState, enemy: Unit, target: Unit): DamageLaw => {
  let result = miss;
  enemyThreat(state, enemy, target, false, (law, reach) => {
    result = reach === 1 ? law : law.map((p, i) => p * reach + (i === 0 ? 1 - reach : 0));
  });
  return result;
};

export type SequencePlan = {
  /** Ценность последовательности без ответа врага. */
  attackValue: number;
  /** Лучший ожидаемый ответ выжившего врага. */
  reply: number;
  /** Итог: атака минус дисконтированный ответ. */
  value: number;
  kills: number;
  /** Лучшая найденная серия ударов — для отладочного вывода. */
  sequence: SequenceStep[];
};

const SEQUENCE_MAX_DEPTH = 3;
/** Убывание ценности следующих ударов: первый удар уже выбран. */
const SEQUENCE_DECAY = [1, 0.45, 0.25];
const SEQUENCE_KILL_POINTS = 0.8;
const SEQUENCE_KILL_BONUS = 6;
const SEQUENCE_REPLY_WEIGHT = 0.1;
let sequencePlanCache = new WeakMap<
  GameState,
  Map<string, SequencePlan>
>();

/** Сброс кэша планов: для бенчмарков и тестов холодного перебора. */
export const clearSequencePlanCache = (): void => {
  sequencePlanCache = new WeakMap<GameState, Map<string, SequencePlan>>();
};

/**
 * Перебор последовательностей атак в пределах бюджета Маркеров Времени:
 * доступные цели, совместимые быстрые атаки, добивания и порядок действий.
 * Первый удар тоже оплачивается из бюджета, поэтому при выборе Действия или
 * цели передаётся полный запас Маркеров Времени, а не остаток после удара:
 * иначе при нулевом остатке оценка всех вариантов была бы нулевой.
 * Оценка учитывает лучший ответ выжившего врага. Кэшируется по состоянию.
 */
export const planAttackSequence = (
  state: GameState,
  unit: Unit,
  position: HexCoord,
  budget: number,
  options: {
    /** Зафиксировать цель первого удара (выбор цели). */
    firstTargetId?: string;
    /** Зафиксировать плитку первого удара (выбор Действия). */
    firstTileId?: string;
    depthLimit?: number;
  } = {},
): SequencePlan => {
  const cacheKey = [
    unit.id,
    position.q,
    position.r,
    budget,
    options.firstTargetId ?? '',
    options.firstTileId ?? '',
    options.depthLimit ?? '',
  ].join(':');
  const cached = sequencePlanCache.get(state)?.get(cacheKey);
  if (cached) return cached;

  const enemies = state.units.filter(
    enemy => enemy.player !== unit.player && !enemy.isItem && alive(enemy),
  );
  const enemyById = new Map(enemies.map(enemy => [enemy.id, enemy]));
  const moved = { ...unit, position, timeMarkers: budget };
  const initialUsage = state.activation?.unitId === unit.id ? state.activation?.usage : undefined;
  const usage: ActivationUsage = initialUsage ?? { actionIds: [], attackUsed: false, timeSpent: 0 };
  const selected = state.activation?.unitId === unit.id ? state.activation?.selectedActionId : undefined;
  const afterRun = selected === 'run' && budget < unit.timeMarkers && !usage.actionIds.includes('run');
  const startUsage = afterRun ? { ...usage, actionIds: [...usage.actionIds, 'run'] } : usage;
  const tiles = actionsFor(moved, state.terrain.get(hexKey(position))).filter(tile =>
    (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') &&
    checkActionLegality(moved, tile, startUsage).allowed,
  );
  const candidates = tiles.flatMap(tile => enemies.map(enemy => ({
    tile,
    targetId: enemy.id,
    tileId: tile.id,
    timeCost: tile.timeCost,
    law: attackLaw(state, moved, enemy, tile),
  }))).filter(option => option.law.length > 1);
  const replies = new Map(enemies.map(enemy => [enemy.id, enemyThreat(state, enemy, moved)]));
  const replyAfter = (kills: Map<string, number>) => {
    let reply = 0;
    for (const [id, damage] of replies) {
      reply = Math.max(reply, damage * (1 - (kills.get(id) ?? 0)));
    }
    return reply;
  };
  const maxDepth = Math.max(
    1,
    Math.min(options.depthLimit ?? SEQUENCE_MAX_DEPTH, 4),
  );
  const initialReply = replyAfter(new Map());
  let best: SequencePlan = {
    value: -initialReply * SEQUENCE_REPLY_WEIGHT,
    attackValue: 0,
    reply: initialReply,
    kills: 0,
    sequence: [],
  };

  const walk = (
    remaining: number,
    depth: number,
    value: number,
    laws: Map<string, DamageLaw>,
    kills: Map<string, number>,
    sequence: SequenceStep[],
    used: ActivationUsage,
  ): void => {
    const reply = replyAfter(kills);
    const net = value - reply * SEQUENCE_REPLY_WEIGHT;
    if (net > best.value) {
      best = { value: net, attackValue: value, reply, kills: [...kills.values()].filter(p => p >= 0.5).length, sequence };
    }
    if (depth >= maxDepth) return;
    for (const option of candidates) {
      if (depth > 0 && !checkActionLegality(
        { ...moved, timeMarkers: remaining }, option.tile, used,
      ).allowed) continue;
      if (option.timeCost > remaining) continue;
      if (
        depth === 0 &&
        options.firstTileId &&
        option.tileId !== options.firstTileId
      ) {
        continue;
      }
      if (
        depth === 0 &&
        options.firstTargetId &&
        option.targetId !== options.firstTargetId
      ) {
        continue;
      }
      const target = enemyById.get(option.targetId);
      if (!target) continue;
      const prior = laws.get(target.id) ?? miss;
      const before = forecast(prior, target.hp);
      if (before.kill >= 1 - 1e-9) continue;
      const combined = combineDamage(prior, option.law);
      const after = forecast(combined, target.hp);
      const damage = after.dealt - before.dealt;
      if (damage <= 0) continue;
      // Повторный удар получает только прирост вероятности добивания.
      const gain = damage + (target.hp < target.maxHp ? 2 * (1 - before.kill) : 0) +
        (after.kill - before.kill) * (target.points * SEQUENCE_KILL_POINTS +
          SEQUENCE_KILL_BONUS + (replies.get(target.id) ?? 0) * 0.6);
      const nextLaws = new Map(laws).set(target.id, combined);
      const nextKills = new Map(kills).set(target.id, after.kill);
      const decay = SEQUENCE_DECAY[Math.min(depth, SEQUENCE_DECAY.length - 1)]!;
      const { tile, targetId, tileId, timeCost } = option;
      const step = { targetId, tileId, timeCost, damage, killChance: after.kill };
      walk(
        remaining - option.timeCost,
        depth + 1,
        value + gain * decay,
        nextLaws,
        nextKills,
        [...sequence, step],
        {
          actionIds: [...used.actionIds, tile.id],
          attackUsed: used.attackUsed || !tile.fastAttack,
          timeSpent: used.timeSpent + tile.timeCost,
        },
      );
    }
  };

  if (budget >= 0) walk(budget, 0, 0, new Map(), new Map(), [], startUsage);
  const plan = best;
  let bucket = sequencePlanCache.get(state);
  if (!bucket) {
    bucket = new Map();
    sequencePlanCache.set(state, bucket);
  }
  bucket.set(cacheKey, plan);
  return plan;
};

/** Человекочитаемый разбор плана: порядок целей, урон, ответ и итог. */
export const describeSequencePlan = (
  state: GameState,
  plan: SequencePlan,
): string => {
  const nameOf = (id: string) =>
    state.units.find(unit => unit.id === id)?.name ?? id;
  const steps =
    plan.sequence.length > 0
      ? plan.sequence
          .map(
            (step, index) =>
              `${index + 1}. «${nameOf(step.targetId)}»: ${step.damage.toFixed(2)} урона за ${step.timeCost} МВ, шанс добивания к этому шагу ${(step.killChance * 100).toFixed(1)}%`,
          )
          .join('\n')
      : 'ударов нет';
  return [
    `Серия: ${steps}`,
    `Атака ${plan.attackValue.toFixed(2)} − ответ ${plan.reply.toFixed(2)} × ${SEQUENCE_REPLY_WEIGHT} = ${plan.value.toFixed(2)}`,
    `Целей с шансом добивания ≥50%: ${plan.kills}`,
  ].join('\n');
};
