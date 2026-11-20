import { activeActions, canSeeInState, type GameState } from '../store/gameStore';
import { scoreMatch } from '../lib/scenarios';
import { hexKey } from '../lib/hex';
import { attackDistance, unitDistance } from '../lib/footprint';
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
  let defense =
    (target.defensePool?.defense ?? 0) + (target.defenseBonus ?? 0);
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

const attackOptionsFrom = (
  state: GameState,
  unit: Unit,
  position: HexCoord,
): Array<{ value: number; targetId: string; timeCost: number; lethal: boolean }> => {
  const moved = { ...unit, position };
  return state.units
    .filter(enemy => enemy.player !== unit.player && alive(enemy))
    .flatMap(enemy => {
      const tile = (unit.attackTiles ?? []).find(candidate => {
        if (
          candidate.kind !== 'meleeAttack' &&
          candidate.kind !== 'rangedAttack'
        ) {
          return false;
        }
        return (
          attackDistance(
            moved,
            enemy,
            state.hexsonCenters,
            candidate.kind === 'rangedAttack' ? 'ranged' : 'melee',
          ) <= candidate.range
        );
      });
      return tile
        ? [{
            value: expectedAttackValue(state, moved, enemy, tile),
            targetId: enemy.id,
            timeCost: Math.max(1, tile.timeCost ?? 1),
            lethal: (tile.damage ?? 0) >= enemy.hp,
          }]
        : [];
    });
};

/**
 * Двухшаговый темп hard: лучшая атака из позиции и, если после неё остаётся
 * Маркер Времени, ещё одна атака. Вторая атака оценивается ниже первой,
 * чтобы бот не жертвовал позицией только ради гипотетического темпа.
 */
const bestAttackSequenceFrom = (
  state: GameState,
  unit: Unit,
  position: HexCoord,
  budget: number,
): number => {
  const options = attackOptionsFrom(state, unit, position);
  if (options.length === 0 || budget < 1) return 0;
  let remaining = budget;
  let total = 0;
  const killedTargets = new Set<string>();
  for (let step = 0; step < 2; step += 1) {
    const available = options.filter(
      option =>
        option.timeCost <= remaining &&
        !(option.lethal && killedTargets.has(option.targetId)),
    );
    if (available.length === 0) break;
    const best = available.reduce((current, option) =>
      option.value > current.value ? option : current,
    );
    total += best.value * (step === 0 ? 1 : 0.45);
    remaining -= best.timeCost;
    if (best.lethal) killedTargets.add(best.targetId);
  }
  return total;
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

// Веса подобраны self-play-регрессией hard vs normal (200 партий).
const HARD_ATTACK_MOVE_WEIGHT_DUEL = 0.8;
const HARD_ATTACK_MOVE_WEIGHT_TACTICAL = 0.5;
const HARD_ADJACENCY_PENALTY = 0.3;
const HARD_THREAT_WEIGHT_DUEL = 0.2;
const HARD_THREAT_WEIGHT_TACTICAL = 0;
const HARD_TARGET_WEIGHT = 1;
const HARD_LEADER_TARGET_BONUS = 3;
const HARD_TACTICAL_LEADER_THREAT = 0.8;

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
    bonus +=
      bestAttackSequenceFrom(state, active, to, remaining) *
      (duel
        ? HARD_ATTACK_MOVE_WEIGHT_DUEL
        : HARD_ATTACK_MOVE_WEIGHT_TACTICAL);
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
 * Бонус сложного уровня: статический просмотр на один шаг.
 * Мы не мутируем стор: для движения оцениваем лучшую атаку из новой позиции,
 * для атаки — ожидаемый урон и добивание.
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
      const remaining = active.timeMarkers - (tile.timeCost ?? 1);
      // Второй шаг hard: после выбранной атаки проверить, остаётся ли
      // Маркер Времени на ещё одну атаку из той же позиции.
      bonus +=
        bestAttackSequenceFrom(state, active, active.position, remaining) *
        0.25;
    }
  }
  if (command.type === 'selectAttackTarget' && active) {
    const target = state.units.find(unit => unit.id === command.targetId);
    const tile = active.attackTiles.find(
      item => item.id === activation?.selectedActionId,
    );
    if (target && tile) {
      bonus +=
        expectedAttackValue(state, active, target, tile) * 2 +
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
        bonus +=
          expectedAttackValue(state, active, target, tile) *
          HARD_TARGET_WEIGHT;
        if (target.isLeader) bonus += HARD_LEADER_TARGET_BONUS;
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
