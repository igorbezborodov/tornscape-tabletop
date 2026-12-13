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
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import type { ActionTile, HexCoord, Unit } from '../types/game';

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

/** Ожидаемый урон одного удара без бонусов за добивание. */
export const expectedDamageOf = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
): number => {
  if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') return 0;
  const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
  const distance = attackDistance(
    attacker,
    target,
    state.hexsonCenters,
    kind,
  );
  if (distance > tile.range) return 0;
  if (!canSeeInState(state, attacker, target).visible) return 0;
  return damageOnHit(attacker, target, tile, state);
};

const damageOnHit = (attacker: Unit, target: Unit, tile: ActionTile, state: GameState) => {
  const damage = tile.damage ?? 1;
  const attackDice = (tile.pool?.attack ?? 0) + (tile.pool?.mastery ?? 0);
  // Защита по арке: у Больших миниатюр и машин пул зависит от того,
  // какой стороной они стоят к атакующему; след и ориентация влияют на урон.
  const defenseDice = defenseDiceForArc(
    target,
    defenseArcFor(target, attacker, state.hexsonCenters),
  );
  let defense = defenseDice + (target.defenseBonus ?? 0);
  if (!target.ignoreArmorRules && !target.ignoreArmorPiercing) {
    if (tile.armorPiercing === 1 && defense > 0) {
      defense = Math.max(1, defense - 1);
    } else if (tile.armorPiercing === 2) {
      defense = Math.max(0, defense - 2);
    }
  }
  return Math.max(
    0.3,
    damage * ((attackDice + 1) / 2 - defense * 0.3),
  );
};

export type SequenceStep = {
  targetId: string;
  tileId: string;
  timeCost: number;
  damage: number;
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
    const damage = damageOnHit(enemy, target, tile, state);
    best = Math.max(best, damage * weight * (covered && !melee ? 0.55 : 1));
  }
  return best;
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
    damage: expectedDamageOf(state, moved, enemy, tile),
  }))).filter(option => option.damage > 0);
  const replies = new Map(enemies.map(enemy => [enemy.id, enemyThreat(state, enemy, moved)]));
  const replyAfter = (kills: Set<string>) => {
    let reply = 0;
    for (const [id, damage] of replies) {
      if (!kills.has(id)) reply = Math.max(reply, damage);
    }
    return reply;
  };
  const maxDepth = Math.max(
    1,
    Math.min(options.depthLimit ?? SEQUENCE_MAX_DEPTH, 4),
  );
  const initialReply = replyAfter(new Set());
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
    hp: Map<string, number>,
    kills: Set<string>,
    sequence: SequenceStep[],
    used: ActivationUsage,
  ): void => {
    const reply = replyAfter(kills);
    const net = value - reply * SEQUENCE_REPLY_WEIGHT;
    if (net > best.value) {
      best = { value: net, attackValue: value, reply, kills: kills.size, sequence };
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
      const currentHp = hp.get(target.id) ?? target.hp;
      if (currentHp <= 0) continue;
      const dealt = Math.min(option.damage, currentHp);
      const lethal = option.damage >= currentHp;
      let gain = dealt + (target.hp < target.maxHp ? 2 : 0);
      if (lethal) {
        gain +=
          target.points * SEQUENCE_KILL_POINTS +
          SEQUENCE_KILL_BONUS +
          (replies.get(target.id) ?? 0) * 0.6;
      } else if (
        currentHp > target.maxHp / 2 &&
        currentHp - option.damage <= target.maxHp / 2
      ) {
        gain += 0.7;
      }
      const nextHp = new Map(hp);
      nextHp.set(target.id, Math.max(0, currentHp - option.damage));
      const nextKills = new Set(kills);
      if (lethal) nextKills.add(target.id);
      const decay = SEQUENCE_DECAY[Math.min(depth, SEQUENCE_DECAY.length - 1)]!;
      const { tile, ...step } = option;
      walk(
        remaining - option.timeCost,
        depth + 1,
        value + gain * decay,
        nextHp,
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

  if (budget >= 0) walk(budget, 0, 0, new Map(), new Set(), [], startUsage);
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
              `${index + 1}. «${nameOf(step.targetId)}»: ${step.damage.toFixed(2)} урона за ${step.timeCost} МВ`,
          )
          .join('\n')
      : 'ударов нет';
  return [
    `Серия: ${steps}`,
    `Атака ${plan.attackValue.toFixed(2)} − ответ ${plan.reply.toFixed(2)} × ${SEQUENCE_REPLY_WEIGHT} = ${plan.value.toFixed(2)}`,
    `Добито целей: ${plan.kills}`,
  ].join('\n');
};
