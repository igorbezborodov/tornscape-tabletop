import { deploymentZoneScore, leaderPositionScore } from './deployment';
import {
  MAX_TURNS,
  activeActions,
  canSeeInState,
  specialActionCategory,
  type GameState,
} from '../store/gameStore';
import { scoreMatch } from '../lib/scenarios';
import { hexDistance, hexKey, hexsonOf } from '../lib/hex';
import { attackDistance, footprintAt, unitDistance } from '../lib/footprint';
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import { damageLaw, forecast, miss } from './odds';
import { deploymentSafety, finishValue, leaderGuard, activationCombination, fieldCell, lossWeightFor, agentRoute, counterRisk, safeOrderTarget, squadFirePlan, tradeValue, threatAt as threatAtHex } from './tactics';
import { specialActionTargets } from '../lib/specialActions';
import { activationBudget, enemyThreat, planAttackSequence } from './sequence';
import { portalAssignments } from './scenarioPlan';
import { footprintMobilityScore } from './footprintPosition';
import type { ActionTile, HexCoord, PlayerId, Unit } from '../types/game';
import type {
  AgentDifficulty,
  AgentProfile,
  AgentPrompt,
  AgentCommand,
} from './types';

export { expectedDamageOf, planAttackSequence } from './sequence';
export type { SequencePlan } from './sequence';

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
const HARD_THREAT_WEIGHT_TACTICAL = 0.08;
const HARD_LEADER_TARGET_BONUS = 6;

// Hard не должен разрывать совместное добивание ради бонуса за атаку лидера.
const targetPriorityBonus = (state: GameState, actor: Unit, target: Unit) => {
  const team = squadFirePlan(state, actor.player);
  const assigned = team?.assignments.get(actor.id);
  if (assigned) return target.id === assigned.id ? HARD_LEADER_TARGET_BONUS : 0;
  if (team?.lethal && team.contributors.size > 1 && team.contributors.has(actor.id)) {
    return target.id === team.target.id ? HARD_LEADER_TARGET_BONUS : 0;
  }
  return target.isLeader ? HARD_LEADER_TARGET_BONUS : 0;
};
const HARD_TACTICAL_LEADER_THREAT = 1.3;
/** Веса поиска последовательностей hard (подобраны self-play). */
const HARD_SEQUENCE_WEIGHT_DUEL = 0.8;
const HARD_SEQUENCE_WEIGHT_TACTICAL = 0.4;
const HARD_SEQUENCE_ACTION_WEIGHT = 0.15;
const HARD_SEQUENCE_TARGET_WEIGHT = 1.5;

// При распределённом огне очки за гибель цели уже учтены в плане пары.
// Ограничиваем влияние индивидуальной серии, чтобы дорогую цель не дублировали.
const targetSequenceBonus = (state: GameState, actor: Unit, target: Unit, value: number) => {
  const assignments = squadFirePlan(state, actor.player)?.assignments;
  const assigned = assignments?.get(actor.id);
  const split = assignments && assigned && [...assignments.values()].some(other => other !== assigned);
  const sequence = split && value > 0 ? 3 * Math.log1p(value / 3) : value;
  const tile = activeActions(state).find(item => item.id === state.activation?.selectedActionId);
  const kill = tile ? forecast(damageLaw(state, actor, target, tile), target.hp).kill : 0;
  return sequence * HARD_SEQUENCE_TARGET_WEIGHT + targetPriorityBonus(state, actor, target) +
    kill * finishValue(state, target);
};

/** Общая цель фокуса hard: раненый, затем Лидер, затем дешёвый враг. */
const focusTargetFor = (state: GameState, player: PlayerId, actor: Unit): string | null => {
  const team = squadFirePlan(state, player);
  if (team) return team.assignments.get(actor.id)?.id ?? team.target.id;
  const enemies = state.units.filter(
    enemy => enemy.player !== player && !enemy.isItem && alive(enemy),
  );
  if (enemies.length === 0) return null;
  const ranked = [...enemies].sort((a, b) => {
    const scoreA = a.hp * 10 - (a.isLeader ? 12 : 0) + a.points * 0.01;
    const scoreB = b.hp * 10 - (b.isLeader ? 12 : 0) + b.points * 0.01;
    return scoreA - scoreB;
  });
  return ranked[0]!.id;
};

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
  const guard = leaderGuard(state, active.player);
  if (guard?.unitId === active.id && hexKey(guard.to) === hexKey(to)) bonus += guard.value;
  const routeRisk = agentRoute(state, to)?.risk ?? 0;
  const lossWeight = lossWeightFor(state, active.player);
  bonus -= lossWeight * tradeValue(active, routeRisk);
  if (remaining >= 1) {
    const plan = planAttackSequence(state, active, to, remaining);
    const attack = active.attackTiles.find(tile => tile.id === plan.sequence[0]?.tileId);
    if (attack) bonus -= counterRisk(state, { ...active, position: to }, attack) * 0.5 * lossWeight;
    bonus +=
      plan.value *
      (duel
        ? HARD_SEQUENCE_WEIGHT_DUEL
        : HARD_SEQUENCE_WEIGHT_TACTICAL);
    const focusId = focusTargetFor(state, active.player, active);
    if (focusId && plan.sequence.some(step => step.targetId === focusId)) {
      bonus += 0.8;
    }
  }
  const moved = { ...active, position: to };
  const combo = activationCombination(state, active.player);
  if (combo?.first.move && combo.value > 0 && (combo.next || combo.rescue) &&
      hexKey(combo.first.move.to) === hexKey(to)) {
    bonus += (combo.first.support ? 4 : 1.5) + Math.min(5, combo.rescue ?? 0);
  }
  const threatScale =
    (duel ? HARD_THREAT_WEIGHT_DUEL : HARD_THREAT_WEIGHT_TACTICAL) *
      (active.isLeader ? 1.5 : active.hp <= 3 ? 1.25 : 1) +
    (!duel && active.isLeader ? HARD_TACTICAL_LEADER_THREAT : 0);
  const cell = fieldCell(state, active, to);
  bonus += cell.score - cell.threat * threatScale * lossWeight;
  const adjacentEnemies = state.units.filter(
    enemy =>
      enemy.player !== active.player &&
      alive(enemy) &&
      unitDistance(moved, enemy, state.hexsonCenters) <= 1,
  ).length;
  bonus -= adjacentEnemies * HARD_ADJACENCY_PENALTY;
  bonus += footprintMobilityScore(state, active, to) * 0.5;
  // Отход: раненый бот не должен оставаться в контакте, а стрелок —
  // держать дистанцию. Считаем, сколько врагов было вплотную до и после.
  const adjacentAt = (position: HexCoord): number =>
    state.units.filter(
      enemy =>
        enemy.player !== active.player &&
        alive(enemy) &&
        unitDistance(
          { ...active, position },
          enemy,
          state.hexsonCenters,
        ) <= 1,
    ).length;
  const beforeAdjacent = adjacentAt(active.position);
  const freedAdjacent = beforeAdjacent - adjacentAt(to);
  if (freedAdjacent > 0) {
    if (active.hp * 2 <= active.maxHp) {
      bonus += freedAdjacent * 0.9;
    }
    const rangedUnit = (active.attackTiles ?? []).some(
      tile => tile.kind === 'rangedAttack',
    );
    if (rangedUnit) bonus += freedAdjacent * 0.4;
  }
  // Сценарий: даже сбалансированный бот должен немного тянуться к Маркерам,
  // иначе при равной боевой ценности он топчется на месте.
  // Сценарные цели: в «Порталах» важно стоять на порталах, в «Спасении» —
  // контролировать пленников и доставлять их в свою зону.
  if (state.scenario === 'portals') {
    const portals = state.scenarioMarkers.filter(marker => marker.isPortal);
    if (portals.length > 0) {
      const lastTurn = state.turn >= MAX_TURNS;
      const ownUnits = state.units.filter(
        unit =>
          unit.player === active.player &&
          !unit.dead &&
          unit.hp > 0 &&
          unit.deployed &&
          !unit.reserve,
      );
      const assignments = portalAssignments(
        state,
        active.player,
        Math.max(1, Math.floor(ownUnits.length / 3)),
      );
      const assignment = assignments.find(item => item.unitId === active.id);
      const destinationCenter = hexsonOf(to, state.hexsonCenters);
      const distance = assignment
        ? hexDistance(destinationCenter, assignment.portal)
        : Math.min(
            ...portals.map(marker =>
              hexDistance(marker.position, destinationCenter),
            ),
          );
      // Назначенный «дежурный» идёт к своему Порталу с первого Хода.
      // Остальные — бойцы, их сценарий не тянет к точке сбора.
      const gradient = assignment
        ? lastTurn
          ? 2.5
          : 1.1
        : lastTurn
          ? 0.2
          : 0.35;
      bonus -= distance * gradient;
      const onPortal = (unit: Unit, position: HexCoord): boolean => {
        const footprint = footprintAt(unit, position, state.hexsonCenters);
        return portals.some(marker =>
          footprint.hexes.some(hex => hexKey(hex) === hexKey(marker.position)),
        );
      };
      const movedOnPortal = onPortal(active, to);
      if (movedOnPortal) {
        bonus += assignment ? (lastTurn ? 8 : 4) : lastTurn ? 2 : 1.5;
      }
      let ownOnPortals = 0;
      let enemyOnPortals = 0;
      for (const unit of state.units) {
        if (unit.dead || unit.hp <= 0 || !unit.deployed || unit.reserve) {
          continue;
        }
        const atPortal =
          unit.id === active.id
            ? movedOnPortal
            : onPortal(unit, unit.position);
        if (!atPortal) continue;
        if (unit.player === active.player) ownOnPortals += 1;
        else enemyOnPortals += 1;
      }
      bonus +=
        (ownOnPortals - enemyOnPortals) *
        (assignment ? (lastTurn ? 2.5 : 1.5) : lastTurn ? 0.5 : 0.8);
    }
  }
  if (state.scenario === 'rescue') {
    // VP за пленников начисляются за контроль, а не за доставку в зону.
    // Поэтому носитель не должен убегать домой: важно захватить пленника
    // и остаться в игре. Пока пленников нет, идём к ближайшему.
    const prisoners = state.scenarioMarkers.filter(
      marker => marker.kind === 'prisoner',
    );
    const controlled = prisoners.filter(
      marker => marker.carrierUnitId || marker.owner === active.player,
    );
    if (controlled.length === 0 && prisoners.length > 0) {
      const destinationCenter = hexsonOf(to, state.hexsonCenters);
      const distance = Math.min(
        ...prisoners.map(marker =>
          hexDistance(
            hexsonOf(marker.position, state.hexsonCenters),
            destinationCenter,
          ),
        ),
      );
      bonus -= distance * 0.35;
    }
  }
  const objectiveWeight =
    profile === 'objective'
      ? 0.6
      : profile === 'aggressive'
        ? 0.15
        : 0.3;
  if (objectiveWeight > 0) {
    const before = nearestMarkerDistance(
      state,
      active.player,
      active.position,
    );
    const after = nearestMarkerDistance(state, active.player, to);
    bonus += (before - after) * objectiveWeight;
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
  if (prompt.kind === 'setupZone' && command.type === 'promptOption') {
    const preferred = prompt.player === 'player1' ? 'west' : 'east';
    const fallback = command.optionId === preferred ? 2 : 1;
    return difficulty === 'hard'
      ? deploymentZoneScore(state, prompt.player, command.optionId) + fallback * 0.01
      : fallback;
  }
  if (difficulty !== 'hard') return 0;
  if (command.type === 'deployUnit') {
    const unit = state.units.find(u => u.id === command.unitId);
    if (!unit) return 0;
    const placed = { ...unit, position: command.hex,
      orientation: command.orientation ?? unit.orientation, deployed: true, reserve: false };
    return deploymentSafety(state, placed) + leaderPositionScore(state, placed);
  }
  const activation = state.activation;
  const active = activation
    ? state.units.find(unit => unit.id === activation.unitId)
    : undefined;
  let bonus = 0;
  // Выбор, кем активироваться: hard сначала поднимает миниатюру, которая
  // уже может нанести серию ударов, а не ту, что просто стоит ближе.
  if (command.type === 'beginActivation') {
    const unit = state.units.find(item => item.id === command.unitId);
    if (unit && !unit.activated && unit.hp > 0 && !unit.dead) {
      const plan = planAttackSequence(
        state,
        unit,
        unit.position,
        activationBudget(unit),
        { depthLimit: 2 },
      );
      bonus += Math.max(0, plan.value) * 0.05;
      const combo = activationCombination(state, unit.player);
      if (combo?.first.actor.id === unit.id && (combo.value > 0 || combo.advantage > 0)) {
        bonus += Math.min(4, combo.advantage) + Math.min(9, combo.rescue ?? 0);
        // У лекаря или вдохновителя нет очков за собственную атаку.
        // Учитываем её результат у союзника, если поддержка меняет исход обмена.
        if (combo.first.support && combo.next && combo.advantage > 0) {
          const saved = combo.reply?.target === combo.next.actor &&
            combo.reply.damage >= combo.next.actor.hp;
          const chance = forecast(combo.next.law ?? miss, combo.next.target.hp).kill;
          bonus += saved ? 6 : 6 * chance + Math.max(0, Math.min(6, combo.value * 0.85));
        }
      }
      // Откладывая активацию под угрозой добивания, рискуем потерять весь ход.
      if (plan.sequence.length) {
        const urgent = state.units.some(enemy =>
          enemy.player !== unit.player && alive(enemy) && !enemy.activated &&
          enemyThreat(state, enemy, unit) >= unit.hp,
        );
        if (urgent) bonus += 2.5;
        const first = state.units.find(enemy => enemy.id === plan.sequence[0]?.targetId);
        if (first && !first.activated) {
          bonus += 1.5 * plan.sequence[0]!.killChance;
        }
      }
      const guard = leaderGuard(state, unit.player);
      if (guard?.unitId === unit.id) bonus += guard.value;
      if (unit.isLeader) bonus += 0.1;
    }
  }
  if (command.type === 'move' && active) {
    bonus += movementBonus(state, active, command.to, profile);
  }
  if (command.type === 'selectAction' && active) {
    const tile = activeActions(state).find(
      item => item.id === command.actionId,
    );
    if (tile?.kind === 'step') {
      const guard = leaderGuard(state, active.player);
      if (guard?.unitId === active.id && guard.actionId === tile.id) bonus += guard.value;
    }
    if (tile?.kind === 'special' && ['order', 'reactivate'].includes(specialActionCategory(tile) ?? '') &&
        !specialActionTargets(state, active, tile).some(target => safeOrderTarget(state, tile, target))) {
      return -1000;
    }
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
      bonus -= counterRisk(state, active, tile) * 0.5;
    }
    const combo = activationCombination(state, active.player);
    if (tile && combo && combo.value > 0) {
      const { first } = combo;
      if ((combo.next || combo.rescue) && first.move?.id === tile.id) {
        bonus += (first.support ? 4 : 2) + Math.min(5, combo.rescue ?? 0);
      }
      if (!first.move && first.tileId === tile.id) {
        bonus += (first.support ? 4 : Math.min(0.8, combo.advantage)) + Math.min(5, combo.rescue ?? 0);
      }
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
      bonus += targetSequenceBonus(state, active, target, plan.value);
      const combo = activationCombination(state, active.player);
      if (combo?.first.target.id === target.id && combo.value > 0) {
        bonus += Math.min(5, combo.advantage + (combo.rescue ?? 0));
      }
    }
  }
  if (command.type === 'promptOption') {
    const purpose = prompt.payload?.purpose;
    if (active && prompt.kind === 'abilityChoice' && prompt.payload?.specialPayload) {
      const combo = activationCombination(state, active.player);
      const payload = prompt.payload.specialPayload as Record<string, unknown>;
      if (payload.category === 'order' || payload.category === 'reactivate') {
        const order = activeActions(state).find(tile => tile.id === payload.actionId);
        const target = state.units.find(unit => unit.id === command.optionId);
        if (order && target && !safeOrderTarget(state, order, target)) return -1000;
      }
      if (combo?.first.support && combo.first.support === payload.category && combo.value > 0) {
        if (combo.first.target.id === command.optionId) bonus += 6;
        if (payload.orderXTargetId === combo.first.target.id &&
            command.optionId === `x:${combo.first.target.hp}`) bonus += 3;
      }
    }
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
        bonus += targetSequenceBonus(state, active, target, plan.value);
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
