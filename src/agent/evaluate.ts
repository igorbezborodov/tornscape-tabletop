import { activeActions, canSeeInState, type GameState } from '../store/gameStore';
import { scoreMatch } from '../lib/scenarios';
import { hexKey } from '../lib/hex';
import { attackDistance, unitDistance } from '../lib/footprint';
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import { threatAt as threatAtHex } from './tactics';
import type { ActionTile, HexCoord, PlayerId, Unit } from '../types/game';
import type {
  AgentDifficulty,
  AgentProfile,
  AgentPrompt,
  AgentCommand,
} from './types';

/** Оценка позиции для сценария и профиля агента. */
export type PositionEvaluation = {
  /** Текущие ПО сценария по живой статистике. */
  vp: number;
  /** Стоимость и здоровье своих миниатюр. */
  material: number;
  /** Потенциальная угроза врагов. */
  threat: number;
  /** Итоговая оценка; больше — лучше. */
  total: number;
};

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

const unitMaterial = (unit: Unit): number =>
  unit.points * Math.max(0.2, unit.hp / Math.max(1, unit.maxHp));

export const evaluatePosition = (
  state: GameState,
  player: PlayerId,
  profile: AgentProfile = 'balanced',
): PositionEvaluation => {
  const score = scoreMatch(state.scenario, state.stats);
  const own = state.units.filter(unit => unit.player === player && alive(unit));
  const material = own.reduce((sum, unit) => sum + unitMaterial(unit), 0);
  const threat = own.reduce(
    (sum, unit) => sum + threatAtHex(state, player, unit, unit.position),
    0,
  );
  const aggression =
    profile === 'aggressive' ? 0.2 : profile === 'defensive' ? -0.15 : 0;
  const total =
    score[player] * 12 +
    material * (1 + aggression) -
    threat * (profile === 'defensive' ? 1.25 : 1);
  return { vp: score[player], material, threat, total };
};

/** Ожидаемая ценность атаки: урон, вероятность добивания и стоимость цели. */
export const expectedAttackValue = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
): number => {
  if (
    tile.kind !== 'meleeAttack' &&
    tile.kind !== 'rangedAttack'
  ) {
    return 0;
  }
  const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
  const distance = attackDistance(
    attacker,
    target,
    state.hexsonCenters,
    kind,
  );
  if (distance > tile.range) return 0;
  if (!canSeeInState(state, attacker, target).visible) {
    return 0;
  }
  const damage = tile.damage ?? 1;
  const attackDice =
    (tile.pool?.attack ?? 0) + (tile.pool?.mastery ?? 0);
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
  const expected = Math.max(
    0.5,
    damage * ((attackDice + 1) / 2 - defense * 0.3),
  );
  const kill = expected >= target.hp ? target.points * 0.8 : 0;
  const wounded = target.hp * 2 <= target.maxHp ? 2 : 0;
  const firstStrike =
    tile.firstStrike && expected >= target.hp ? 0.8 : 0;
  const parry = tile.parry ? 0.2 : 0;
  return expected + kill + wounded + firstStrike + parry;
};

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

type SequenceOption = {
  targetId: string;
  tileId: string;
  timeCost: number;
  damage: number;
};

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
};

const SEQUENCE_MAX_DEPTH = 3;
/** Убывание ценности следующих ударов: первый удар уже выбран. */
const SEQUENCE_DECAY = [1, 0.45, 0.25];
const SEQUENCE_KILL_POINTS = 0.8;
const SEQUENCE_KILL_BONUS = 6;
const SEQUENCE_REPLY_WEIGHT = 0.1;
const sequencePlanCache = new WeakMap<
  GameState,
  Map<string, SequencePlan>
>();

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
  };

  const moved = { ...unit, position };
  const dangerToUs = (enemy: Unit): number =>
    (enemy.attackTiles ?? []).reduce(
      (bestHit, tile) =>
        Math.max(bestHit, expectedDamageOf(state, enemy, moved, tile)),
      0,
    );

  const walk = (
    remaining: number,
    depth: number,
    value: number,
    hp: Map<string, number>,
    kills: Set<string>,
  ): void => {
    if (value > best.value) {
      best = { value, kills: new Set(kills) };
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
      let gain = dealt;
      if (lethal) {
        gain +=
          target.points * SEQUENCE_KILL_POINTS +
          SEQUENCE_KILL_BONUS +
          dangerToUs(target) * 0.6;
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
      );
    }
  };

  if (budget >= 1) walk(budget, 0, 0, new Map(), new Set());

  let reply = 0;
  for (const enemy of enemies) {
    if (best.kills.has(enemy.id)) continue;
    reply = Math.max(reply, dangerToUs(enemy));
  }
  const plan: SequencePlan = {
    attackValue: best.value,
    reply,
    value: best.value - reply * SEQUENCE_REPLY_WEIGHT,
    kills: best.kills.size,
  };
  let bucket = sequencePlanCache.get(state);
  if (!bucket) {
    bucket = new Map();
    sequencePlanCache.set(state, bucket);
  }
  bucket.set(cacheKey, plan);
  return plan;
};

const nearestMarkerDistance = (
  state: GameState,
  player: PlayerId,
  hex: HexCoord,
): number => {
  const markers = state.scenarioMarkers.filter(
    marker => marker.owner !== player,
  );
  if (markers.length === 0) return 0;
  return Math.min(
    ...markers.map(marker => {
      const [q, r] = hexKey(marker.position).split(',').map(Number);
      return Math.max(Math.abs(q - hex.q), Math.abs(r - hex.r));
    }),
  );
};

// Веса подобраны self-play-регрессией hard vs normal.
const HARD_ADJACENCY_PENALTY = 0.3;
const HARD_THREAT_WEIGHT_DUEL = 0.2;
const HARD_THREAT_WEIGHT_TACTICAL = 0;
const HARD_LEADER_TARGET_BONUS = 6;
const HARD_TACTICAL_LEADER_THREAT = 0.8;
/** Веса поиска последовательностей hard (подобраны self-play). */
const HARD_SEQUENCE_WEIGHT_DUEL = 0.8;
const HARD_SEQUENCE_WEIGHT_TACTICAL = 0.4;
const HARD_SEQUENCE_ACTION_WEIGHT = 0.15;
const HARD_SEQUENCE_TARGET_WEIGHT = 1.5;

const threatAt = (state: GameState, target: Unit): number =>
  state.units
    .filter(
      enemy => enemy.player !== target.player && alive(enemy),
    )
    .reduce((sum, enemy) => {
      const tiles = (enemy.attackTiles ?? []).filter(
        tile =>
          tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack',
      );
      const best = tiles.reduce(
        (value, tile) =>
          Math.max(value, expectedAttackValue(state, enemy, target, tile)),
        0,
      );
      return sum + best;
    }, 0);

/**
 * Оценка перемещения сложным ботом. Учитывает атаку из новой позиции,
 * общую цель армии, сохранение строя и риск оказаться в окружении.
 */
const movementBonus = (
  state: GameState,
  active: Unit,
  to: HexCoord,
  profile: AgentProfile,
): number => {
  const moveTile = activeActions(state).find(
    tile => tile.id === state.activation?.selectedActionId,
  );
  const remaining = active.timeMarkers - (moveTile?.timeCost ?? 0);
  const ownCount = state.units.filter(
    unit => unit.player === active.player && alive(unit),
  ).length;
  const duel = ownCount <= 2;
  let bonus = 0;
  if (remaining >= 1) {
    const plan = planAttackSequence(state, active, to, remaining);
    bonus +=
      plan.value *
      (duel
        ? HARD_SEQUENCE_WEIGHT_DUEL
        : HARD_SEQUENCE_WEIGHT_TACTICAL);
  }
  const moved = { ...active, position: to };
  const threatScale =
    (duel ? HARD_THREAT_WEIGHT_DUEL : HARD_THREAT_WEIGHT_TACTICAL) *
      (active.isLeader ? 1.5 : active.hp <= 3 ? 1.25 : 1) +
    (!duel && active.isLeader ? HARD_TACTICAL_LEADER_THREAT : 0);
  bonus -= threatAt(state, moved) * threatScale;
  const adjacentEnemies = state.units.filter(
    enemy =>
      enemy.player !== active.player &&
      alive(enemy) &&
      unitDistance(moved, enemy, state.hexsonCenters) <= 1,
  ).length;
  bonus -= adjacentEnemies * HARD_ADJACENCY_PENALTY;
  if (profile === 'objective') {
    const before = nearestMarkerDistance(
      state,
      active.player,
      active.position,
    );
    const after = nearestMarkerDistance(state, active.player, to);
    bonus += (before - after) * 0.6;
  }
  return bonus;
};

const parseHexOption = (optionId: string): HexCoord | null => {
  const [q, r] = optionId.split(',').map(Number);
  return Number.isFinite(q) && Number.isFinite(r)
    ? { q: q!, r: r! }
    : null;
};

/**
 * Бонус сложного уровня: полный перебор последовательностей атак в пределах
 * оставшихся Маркеров Времени. Движение оценивается лучшей серией ударов из
 * новой позиции, выбор цели/Действия — серией с зафиксированным первым ударом.
 */
export const lookaheadBonus = (
  state: GameState,
  prompt: AgentPrompt,
  command: AgentCommand,
  difficulty: AgentDifficulty,
  profile: AgentProfile,
): number => {
  if (difficulty !== 'hard') return 0;
  const activation = state.activation;
  const active = activation
    ? state.units.find(unit => unit.id === activation.unitId)
    : undefined;
  let bonus = 0;
  if (command.type === 'move' && active) {
    bonus += movementBonus(state, active, command.to, profile);
  }
  if (command.type === 'selectAction' && active) {
    const tile = activeActions(state).find(
      item => item.id === command.actionId,
    );
    if (
      tile &&
      (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack')
    ) {
      // Первый удар оплачивается из бюджета плана, поэтому передаём полный
      // запас Маркеров Времени: иначе добивание/продолжение не увидеть.
      const plan = planAttackSequence(
        state,
        active,
        active.position,
        active.timeMarkers,
        { firstTileId: tile.id },
      );
      bonus += plan.value * HARD_SEQUENCE_ACTION_WEIGHT;
    }
  }
  if (command.type === 'selectAttackTarget' && active) {
    const target = state.units.find(unit => unit.id === command.targetId);
    const tile = active.attackTiles.find(
      item => item.id === activation?.selectedActionId,
    );
    if (target && tile) {
      const plan = planAttackSequence(
        state,
        active,
        active.position,
        active.timeMarkers,
        { firstTargetId: target.id, firstTileId: tile.id },
      );
      bonus +=
        plan.value * HARD_SEQUENCE_TARGET_WEIGHT +
        (target.isLeader ? HARD_LEADER_TARGET_BONUS : 0);
    }
  }
  if (command.type === 'promptOption') {
    const purpose = prompt.payload?.purpose;
    if ((purpose === 'moveDestination' || prompt.kind === 'movement') && active) {
      const to = parseHexOption(command.optionId);
      if (to) bonus += movementBonus(state, active, to, profile);
    }
    if (purpose === 'attackTarget' && active) {
      const target = state.units.find(
        unit => unit.id === command.optionId,
      );
      const tile = active.attackTiles.find(
        item => item.id === activation?.selectedActionId,
      );
      if (target && tile) {
        const plan = planAttackSequence(
          state,
          active,
          active.position,
          active.timeMarkers,
          { firstTargetId: target.id, firstTileId: tile.id },
        );
        bonus +=
          plan.value * HARD_SEQUENCE_TARGET_WEIGHT +
          (target.isLeader ? HARD_LEADER_TARGET_BONUS : 0);
      }
    }
    if (command.optionId.startsWith('target:') && active) {
      const target = state.units.find(
        unit => unit.id === command.optionId.slice('target:'.length),
      );
      if (target) {
        bonus += (target.points / 100) * (target.hp <= 2 ? 1.5 : 0);
      }
    }
    if (
      profile === 'objective' &&
      (command.optionId === 'takeItem' ||
        command.optionId === 'investigate')
    ) {
      bonus += 1;
    }
  }
  return bonus;
};

/** Бонус характера к выбранной команде. */
export const profileBonus = (
  prompt: AgentPrompt,
  command: AgentCommand,
  profile: AgentProfile,
): number => {
  if (profile === 'balanced') return 0;
  const actionId =
    command.type === 'selectAction'
      ? command.actionId
      : command.type === 'promptOption'
        ? command.optionId
        : '';
  if (profile === 'aggressive') {
    if (command.type === 'selectAttackTarget') return 2;
    if (command.type === 'selectAction' && /attack/i.test(actionId)) return 2;
    if (command.type === 'move') return 0.5;
    if (actionId === 'defend' || actionId === 'healWounds') return -1;
  }
  if (profile === 'defensive') {
    if (actionId === 'defend' || actionId === 'healWounds') return 2;
    if (command.type === 'selectAttackTarget') return -0.5;
  }
  if (profile === 'objective') {
    if (actionId === 'investigate' || actionId === 'takeItem') return 2;
    if (prompt.kind === 'movement') return 0.5;
  }
  return 0;
};
