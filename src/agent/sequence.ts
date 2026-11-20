/**
 * Перебор последовательностей атак бота: сколько ударов, по каким целям и
 * в каком порядке успевает нанести Миниатюра за оставшиеся Маркеры Времени.
 *
 * Модуль отдельный от общей эвристики, чтобы перебор можно было тестировать
 * и бенчмаркать без загрузки всей оценки позиции.
 */
import { canSeeInState, type GameState } from '../store/gameStore';
import { attackDistance } from '../lib/footprint';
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

type SequenceOption = SequenceStep;

/** Кандидаты последовательности: лучшая и выбранная атаки на каждую цель. */
const sequenceOptionsFrom = (
  state: GameState,
  unit: Unit,
  position: HexCoord,
  preferredTileId?: string,
): SequenceOption[] => {
  const moved = { ...unit, position };
  return state.units
    .filter(enemy => enemy.player !== unit.player && alive(enemy))
    .flatMap(enemy => {
      // У миниатюры может быть несколько атакующих плиток (например,
      // ближний бой и стрельба). Для продолжения серии берём лучшую по
      // урону в единицу времени, но выбранную игроком плитку сохраняем
      // отдельным вариантом: иначе первый удар заявленным Действием
      // выпал бы из перебора.
      const usable = (unit.attackTiles ?? [])
        .filter(candidate => {
          if (
            candidate.kind !== 'meleeAttack' &&
            candidate.kind !== 'rangedAttack'
          ) {
            return false;
          }
          const kind =
            candidate.kind === 'rangedAttack' ? 'ranged' : 'melee';
          return (
            attackDistance(moved, enemy, state.hexsonCenters, kind) <=
              candidate.range &&
            canSeeInState(state, moved, enemy).visible
          );
        })
        .sort(
          (a, b) =>
            (b.damage ?? 1) / Math.max(1, b.timeCost ?? 1) -
            (a.damage ?? 1) / Math.max(1, a.timeCost ?? 1),
        );
      if (usable.length === 0) return [];
      const chosen = usable.slice(0, 1);
      const preferred = preferredTileId
        ? usable.find(tile => tile.id === preferredTileId)
        : undefined;
      if (preferred && preferred.id !== chosen[0]?.id) {
        chosen.push(preferred);
      }
      return chosen.map(tile => ({
        targetId: enemy.id,
        tileId: tile.id,
        timeCost: Math.max(1, tile.timeCost ?? 1),
        damage: expectedDamageOf(state, moved, enemy, tile),
      }));
    })
    .sort(
      (a, b) =>
        b.damage / Math.max(1, b.timeCost) -
        a.damage / Math.max(1, a.timeCost),
    )
    .slice(0, 8);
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
 * все доступные цели, повторные удары, добивания и порядок действий.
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
    enemy => enemy.player !== unit.player && alive(enemy),
  );
  const enemyById = new Map(enemies.map(enemy => [enemy.id, enemy]));
  const candidates = sequenceOptionsFrom(
    state,
    unit,
    position,
    options.firstTileId,
  );
  const maxDepth = Math.max(
    1,
    Math.min(options.depthLimit ?? SEQUENCE_MAX_DEPTH, 4),
  );
  let best = {
    value: 0,
    kills: new Set<string>(),
    sequence: [] as SequenceStep[],
  };

  const moved = { ...unit, position };
  /**
   * Ответ врага с учётом его Маркеров Времени: сколько ударов он успеет
   * нанести, может ли добежать до ближнего боя и не отыграл ли уже
   * Активацию (тогда остаются только Свободные Атаки).
   */
  const enemyReplyDamage = (enemy: Unit): number => {
    const timeMarkers = Math.max(0, enemy.timeMarkers ?? 0);
    let bestHit = 0;
    for (const tile of enemy.attackTiles ?? []) {
      if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') {
        continue;
      }
      const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      const cost = Math.max(1, tile.timeCost ?? 1);
      const distance = attackDistance(
        enemy,
        moved,
        state.hexsonCenters,
        kind,
      );
      if (distance > tile.range) {
        if (kind !== 'melee') continue;
        const charge =
          (enemy.runMovement ?? enemy.movement ?? 0) + tile.range;
        if (distance > charge) continue;
        bestHit = Math.max(bestHit, (tile.damage ?? 1) * 0.45);
        continue;
      }
      if (enemy.activated) {
        if (kind === 'melee') {
          bestHit = Math.max(
            bestHit,
            expectedDamageOf(state, enemy, moved, tile) * 0.35,
          );
        }
        continue;
      }
      const hits = Math.min(2, Math.floor(timeMarkers / cost));
      if (hits <= 0) continue;
      bestHit = Math.max(
        bestHit,
        expectedDamageOf(state, enemy, moved, tile) * hits,
      );
    }
    return bestHit;
  };

  const walk = (
    remaining: number,
    depth: number,
    value: number,
    hp: Map<string, number>,
    kills: Set<string>,
    sequence: SequenceStep[],
  ): void => {
    if (value > best.value) {
      best = { value, kills: new Set(kills), sequence: [...sequence] };
    }
    if (depth >= maxDepth) return;
    for (const option of candidates) {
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
      let gain = dealt + (target.hp < target.maxHp ? 0.75 : 0);
      if (lethal) {
        gain +=
          target.points * SEQUENCE_KILL_POINTS +
          SEQUENCE_KILL_BONUS +
          enemyReplyDamage(target) * 0.6;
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
      walk(
        remaining - option.timeCost,
        depth + 1,
        value + gain * decay,
        nextHp,
        nextKills,
        [...sequence, option],
      );
    }
  };

  if (budget >= 1) walk(budget, 0, 0, new Map(), new Set(), []);

  let reply = 0;
  for (const enemy of enemies) {
    if (best.kills.has(enemy.id)) continue;
    reply = Math.max(reply, enemyReplyDamage(enemy));
  }
  const plan: SequencePlan = {
    attackValue: best.value,
    reply,
    value: best.value - reply * SEQUENCE_REPLY_WEIGHT,
    kills: best.kills.size,
    sequence: best.sequence,
  };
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
    `Атака ${plan.attackValue.toFixed(2)} − ответ ${plan.reply.toFixed(2)} = ${plan.value.toFixed(2)}`,
    `Добито целей: ${plan.kills}`,
  ].join('\n');
};
