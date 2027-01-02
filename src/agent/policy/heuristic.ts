import { areaRollGain } from '../areaRoll';
import { SCENARIOS } from '../../lib/scenarios';
import { batteryDeployment, facingBattery, zealot } from '../castilianCover';
import { harvestScore, harvestTargets } from '../harvest';
import { machineFacing, openingResearch, researchDeployment, researchDice } from '../openingTactics';
import { type PositionOptions, relayGain, relayPriority, refinePositionChoices } from '../positionPlan';
import { openingScreen, salvador, torres, squadOrders, volleyValue } from '../squadOrders';
import { factionTactics } from '../factionTactics';
import { linkedPlan, linkedPosition, linkedPriority } from '../linkedPlan';
import { rearSupport, supportFogRisk, supportPosition, supportPriority } from '../support';
import { foodAction } from '../../lib/foodActions';
import { foodBenefit, foodScore, preserveHunger, leapScore, summonScore } from '../skillUse';
import { forestCover, forestObjective, forestFighter, regroup, isAent } from '../forest';
import { ambushReactionReserve, ambushPlan, ambushFollowUp, forestPositionBonus } from '../ambush';
import { ambushReaction, thornValue } from '../reactionChoice';
import { effectValue, indirect, rushAt, rushScore, smokeValue } from '../indirect';
import { availableAttacks } from '../tactics';
import { attackLaw, replyLaw } from '../sequence';
import { cardPlanScore, cardTargetValue } from '../cardPlan';
import { chainLightningScore } from '../chainLightning';
import {
  MAX_TURNS,
  ambushEntryHexes,
  boilerKindOf,
  canSeeInState,
  deathConduitChainFor,
  deathConduitLevel,
  deathConduitVictimsFor,
  fitsInDeploymentZone,
  flankEntryHexes,
  godCardCost,
  godCardDomainCost,
  lifeConduitAlliesFor,
  lifeConduitLevel,
  reflectorTargetAllowed,
  reservePlacementAnchors,
  secondaryTargetCandidates,
  specialActionAvailable,
  specialActionCategory,
  takeItemCandidates,
  type BoilerKind,
  type GameState,
} from '../../store/gameStore';
import { actionById } from '../../lib/actions';
import { itemRoleFit } from '../../lib/itemUtility';
import { specialActionTargets, specialCleanseMarkers, specialPanicRadius } from '../../lib/specialActions';
import { previewDefensePool, resolveAttack } from '../../lib/combat';
import { inBounds, isCoverCell } from '../../lib/boardHelpers';
import {
  hexDistance,
  hexKey,
  hexsonDistance,
  hexsonOf,
  hexsonStepDistance,
} from '../../lib/hex';
import {
  attackDistance,
  footprintAt,
  footprintsOverlap,
  footprintTouchesHexes,
  minHexsonDistanceBetween,
  regionAttackHexesForOrientation,
  unitDistance,
  unitFootprint,
  unitsAdjacent,
} from '../../lib/footprint';
import { effectiveMovement } from '../../lib/stateMarkers';
import {
  footprintHazardContacts,
  footprintInWhirlwind,
  movementProfile,
} from '../../lib/movementRules';
import { flightLevel, hasAbility, hasKeyword, isPanicImmuneWithAura, panicDefenseDice } from '../../lib/abilities';
import { damageLaw, forecast, miss, pool } from '../odds';
import { defenseArcFor } from '../../lib/technique';
import {
  equipmentActionScore,
  equipmentAttackScore,
  equipmentDefenseScore,
  equipmentInvestigateScore,
} from '../equipment';
import {
  portalPartnerScore,
  stasisWhirlwindScore,
  wildForceOptionScore,
} from '../phaseEquipment';
import {
  battlePlanFor,
  squadFirePlan,
  safeOrderTarget,
  supportTargetValue,
  supportCardValue,
  synergyScore,
  threatAt,
  formationValue, officerPlan, tradeValue, batteryRisk, assaultOrder, hammerRisk, fireManeuver, crossesFlame,
  positionRisk,
  casualtySwing,
  lossWeightFor,
  unitSupportValue,
  agentMovePath,
  ambushTerrainRisk,
  freeAttackRisk, stationaryExposure,
} from '../tactics';
import {
  describeStrategicPlan,
  strategicCommandBonus,
  strategicPlanFor,
} from '../strategy';
import type {
  DamageType,
  DieResult,
  DomainSlug,
  HexCoord,
  PendingFaithChoice,
  PlayerId,
  StateMarker,
  TerrainType,
  Unit,
} from '../../types/game';
import {
  priceAdjustedUnitPriorBonus,
  unitPriorFor,
  type AgentPriors,
} from '../../lib/agentPriors';
import type {
  AgentCommand,
  AgentDecision,
  AgentDifficulty,
  AgentProfile,
  AgentPrompt,
} from '../types';
import { lookaheadBonus, profileBonus } from '../evaluate';
import {
  createSeededRandom,
  describeCommand,
  type AgentPolicy,
  type AgentPolicyInput,
} from './random';

const hazardous: TerrainType[] = ['flame', 'swamp', 'quicksand', 'deepWater'];
const cover: TerrainType[] = ['ruins', 'etherCrystals'];

const enemiesOf = (state: GameState, player: PlayerId): Unit[] =>
  state.units.filter(
    unit =>
      unit.player !== player &&
      !unit.dead &&
      unit.hp > 0 &&
      unit.deployed &&
      !unit.reserve,
  );

const unitById = (state: GameState, id: string): Unit | undefined =>
  state.units.find(unit => unit.id === id);

const tileFor = (
  state: GameState,
  unit: Unit,
  actionId: string,
) =>
  actionById(
    unit,
    actionId,
    state.terrain.get(hexKey(unit.position)),
  );

const nearestEnemyDistance = (
  state: GameState,
  player: PlayerId,
  hex: HexCoord,
): number => {
  const enemies = enemiesOf(state, player);
  if (enemies.length === 0) return 0;
  return Math.min(...enemies.map(enemy => hexDistance(hex, enemy.position)));
};

const objectivePositions = (state: GameState): HexCoord[] =>
  state.scenarioMarkers.map(marker => marker.position);

// В этом сценарии нет обычных маркеров. Исследователю нужна соседняя
// клетка, а снятие последней единицы Эфира даёт отдельные ПО.
export function researchPosition(state: GameState, unit: Unit, hex: HexCoord) {
  if (state.scenario !== 'godsHearUs' || !investigateDiceFor(unit)) return 0;
  const center = hexsonOf(hex, state.hexsonCenters);
  let best = 0;
  for (const w of state.whirlwinds) {
    if (w.etherCrystals <= 0) continue;
    const d = hexsonDistance(center, hexsonOf(w.position, state.hexsonCenters));
    if (d === 0) return 0;
    const value = w.etherCrystals === 1 ? 6 : 4;
    best = Math.max(best, value - (d - 1) * 2);
  }
  return best;
}

const nearestObjectiveDistance = (
  state: GameState,
  hex: HexCoord,
): number => {
  const positions = objectivePositions(state);
  if (positions.length === 0) return 0;
  return Math.min(...positions.map(position => hexDistance(hex, position)));
};

const terrainScore = (state: GameState, hex: HexCoord): number => {
  const type = state.terrain.get(`${hex.q},${hex.r}`)?.type;
  if (!type) return 0;
  if (hazardous.includes(type)) return -5;
  if (cover.includes(type)) return 2;
  return 0;
};

const isRangedUnit = (unit: Unit): boolean =>
  unit.attackTiles.some(tile => tile.kind === 'rangedAttack');

/** Сколько кубиков даёт лучшее действие «Исследовать» (0 — его нет). */
const investigateDiceFor = (unit: Unit): number => researchDice(unit)?.dice ?? 0;

/** Действия лечения, доступные миниатюре (включая карточные). */
const healActionTilesFor = (unit: Unit) =>
  [
    ...(unit.attackTiles ?? []),
    ...(unit.specialAttackTiles ?? []),
    ...(unit.temporaryActionTiles ?? []),
  ].filter(
    tile =>
      specialActionCategory(tile) === 'heal' ||
      /ИСЦЕЛЕНИЕ|ПЕРЕВЯЗКА|ЛЕЧЕНИЕ НЕ-ЖИЗНИ|РЕМОНТ МАШИН/i.test(tile.name),
  );

/**
 * Позиция лекаря: быть в радиусе лечения от раненых союзников.
 * Для Гомункула-Помощника и Некро-Алхимика дополнительно важно стоять
 * в 3 Гексах от живых пехотинцев, которых можно вернуть к Не-Жизни.
 */
const healerPositionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  const moved = { ...unit, position: hex };
  const support = supportPosition(state, moved);
  if (support !== undefined) return support;
  const healTiles = healActionTilesFor(moved);
  if (!healTiles.length) return 0;
  const range = Math.max(1, ...healTiles.map(tile => tile.range));
  return Math.min(2, state.units.reduce((score, ally) => {
    if (ally.player !== player || ally.id === unit.id || !ally.deployed || ally.reserve ||
        ally.dead || ally.hp <= 0 || ally.hp >= ally.maxHp ||
        unitDistance(moved, ally, state.hexsonCenters) > range) return score;
    return score + (1 - ally.hp / Math.max(1, ally.maxHp)) * 0.8 +
      (hasKeyword(ally, 'ЗОМБИ') ? 0.3 : 0);
  }, 0));
};

const hasEquipment = (unit: Unit, slug: string): boolean =>
  (unit.equipment ?? []).some(
    item => item.slug === slug && !item.discarded,
  );

/**
 * Позиция под ауры снаряжения: «Ядовитые Стрелы» должны накрывать максимум
 * своих стрелков, «Изгоняющий Символ Веры» — союзников рядом, «Перчатка
 * Чемпиона» — Зурбагов. Стрелки, в свою очередь, стараются не выпадать
 * из ауры носителя.
 */
const equipmentAuraPositionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  const moved = { ...unit, position: hex };
  const allies = state.units.filter(
    ally =>
      ally.player === player &&
      ally.id !== unit.id &&
      ally.deployed &&
      !ally.reserve &&
      !ally.dead &&
      ally.hp > 0,
  );
  const ranged = (candidate: Unit): boolean =>
    (candidate.attackTiles ?? []).some(
      tile => tile.kind === 'rangedAttack',
    );
  let score = 0;
  if (hasEquipment(moved, 'poison_arrows')) {
    const covered = [moved, ...allies].filter(
      candidate =>
        ranged(candidate) &&
        unitDistance(moved, candidate, state.hexsonCenters) <= 1,
    );
    score += Math.min(1.8, Math.max(0, covered.length - 1) * 0.6 + 0.4);
  }
  if (ranged(moved)) {
    const bearer = allies.find(
      ally =>
        hasEquipment(ally, 'poison_arrows') &&
        unitDistance(moved, ally, state.hexsonCenters) <= 1,
    );
    if (bearer) score += 0.6;
  }
  if (hasEquipment(moved, 'symbol_of_faith')) {
    score += Math.min(
      0.6,
      allies.filter(
        ally => unitDistance(moved, ally, state.hexsonCenters) <= 1,
      ).length * 0.2,
    );
  }
  if (hasEquipment(moved, 'champions_glove')) {
    score += Math.min(
      0.5,
      allies.filter(
        ally =>
          hasKeyword(ally, 'ЗУРБАГ') &&
          unitDistance(moved, ally, state.hexsonCenters) <= 2,
      ).length * 0.25,
    );
  }
  return Math.min(2, score);
};

/** Грубая ценность миниатюры для оценок без «тяжёлых» зависимостей. */
const quickUnitValue = (unit: Unit): number =>
  1 +
  Math.max(0, unit.points ?? 10) / 30 +
  (unit.isLeader ? 1 : 0) +
  unit.hp / Math.max(1, unit.maxHp);

/**
 * Насколько опасна и ценна вражеская миниатюра как цель фокуса.
 *
 * Раньше бот видел только «ценность при добивании»: дорогая цель на полном
 * здоровье почти не отличалась от дешёвой. Теперь учитывается постоянная
 * угроза — особенно дальнобойные миниатюры вроде Тяжёлого Стреломета,
 * которые бот должен снимать первыми, а не прятаться от них.
 */
const enemyFocusValue = (state: GameState, enemy: Unit): number => {
  const attackTiles = (enemy.attackTiles ?? []).filter(
    tile => tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack',
  );
  const rangedTiles = attackTiles.filter(tile => tile.kind === 'rangedAttack');
  const maxRangedRange = rangedTiles.reduce(
    (best, tile) => Math.max(best, tile.range ?? 0),
    0,
  );
  const maxDamage = attackTiles.reduce(
    (best, tile) => Math.max(best, tile.damage ?? 1),
    0,
  );
  const carrier = state.scenarioMarkers.some(
    marker => marker.carrierUnitId === enemy.id,
  );
  return (
    quickUnitValue(enemy) +
    unitSupportValue(enemy) * 0.25 +
    (enemy.isLeader ? 1.2 : 0) +
    (carrier ? 2.2 : 0) +
    (rangedTiles.length > 0
      ? 1.2 + Math.min(2, maxRangedRange * 0.4)
      : 0) +
    Math.min(1.2, maxDamage * 0.2) +
    (enemy.hp * 2 <= enemy.maxHp ? 0.5 : 0) -
    (enemy.stateMarkers.includes('stunned') ? 0.4 : 0)
  );
};

/** Главная цель фокуса: самая опасная живая вражеская миниатюра. */
const focusTargetFor = (
  state: GameState,
  player: PlayerId,
  actor: Unit,
): Unit | undefined => {
  const team = squadFirePlan(state, player);
  if (team) return team.assignments.get(actor.id) ?? team.target;
  let best: Unit | undefined;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const enemy of enemiesOf(state, player)) {
    const value = enemyFocusValue(state, enemy);
    if (
      value > bestValue ||
      (value === bestValue && best && enemy.id < best.id)
    ) {
      best = enemy;
      bestValue = value;
    }
  }
  return best;
};

const maxRangedRangeFor = (unit: Unit): number =>
  (unit.attackTiles ?? []).reduce(
    (best, tile) =>
      tile.kind === 'rangedAttack' ? Math.max(best, tile.range ?? 0) : best,
    0,
  );

/**
 * Оценка стрелковой позиции по главной цели: стоять там, откуда её видно и
 * можно достать, а не просто держаться на дистанции от ближайшего врага.
 */
const rangedFocusPositionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  if (!isRangedUnit(unit)) return 0;
  const moved = { ...unit, position: hex };
  const range = maxRangedRangeFor(unit);
  if (range <= 0) return 0;
  const focus = focusTargetFor(state, player, unit);
  if (!focus) return 0;
  const distance = attackDistance(
    moved,
    focus,
    state.hexsonCenters,
    'ranged',
  );
  const visible = canSeeInState(state, moved, focus).visible;
  if (distance <= range && visible) {
    return (
      1.6 +
      Math.min(2.4, enemyFocusValue(state, focus) * 0.25) +
      (focus.hp * 2 <= focus.maxHp ? 0.4 : 0)
    );
  }
  // Если цель ещё вне дальности, позиция тем лучше, чем ближе к ней.
  // Это тянет стрелков вперёд на дистанцию выстрела, а не в укрытие.
  return -Math.min(3, Math.max(0, distance - range) * 0.45);
};

/**
 * Ценность позиции для цепочек Проводников.
 *
 *  - Проводник Смерти: стоять в 1 Гексоне от союзного звена и держать в
 *    радиусе цепи врагов;
 *  - Проводник Жизни: стоять рядом с партнёрами, которым не хватает Жизней,
 *    и с «ёмкими» союзниками для переноса потери.
 */
const conduitPositionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  const moved = { ...unit, position: hex };
  const deathLevel = deathConduitLevel(moved);
  const lifeLevel = lifeConduitLevel(moved);
  if (deathLevel < 0 && lifeLevel < 0) return 0;
  const allies = state.units.filter(
    ally =>
      ally.player === player &&
      ally.id !== unit.id &&
      ally.deployed &&
      !ally.reserve &&
      !ally.dead &&
      ally.hp > 0,
  );
  let score = 0;
  if (deathLevel >= 0) {
    // Оцениваем не только соседей, но и всю цепь, которую они образуют:
    // звено, соединяющее две группы Проводников, ценнее одиночного соседа.
    const hypotheticalState: GameState = {
      ...state,
      units: state.units.map(item =>
        item.id === unit.id ? moved : item,
      ),
    };
    const chain = deathConduitChainFor(hypotheticalState, moved);
    const chainLinks = Math.max(0, chain.length - 1);
    if (chainLinks > 0) {
      score += 1.0 + Math.min(2, chainLinks * 0.4);
    }
    if (deathLevel > 0) {
      const inReach = enemiesOf(state, player).filter(enemy =>
        chain.some(
          node =>
            unitDistance(node, enemy, state.hexsonCenters) <= 1,
        ),
      );
      score += Math.min(
        2.2,
        inReach.reduce(
          (sum, enemy) => sum + 0.3 + quickUnitValue(enemy) * 0.18,
          0,
        ),
      );
    }
    // «Волны Боли»: Дриадинта получает +1 уровень Проводника Смерти,
    // если союзник с этим правилом стоит в пределах 2 Гексонов.
    if (
      hasKeyword(moved, 'ДРИАДИНТА') &&
      allies.some(
        ally =>
          hasAbility(ally, 'ВОЛНЫ БОЛИ') &&
          unitDistance(moved, ally, state.hexsonCenters) <= 2,
      )
    ) {
      score += 0.8;
    }
  }
  if (lifeLevel >= 0) {
    const partners = allies.filter(
      ally =>
        lifeConduitLevel(ally) >= 0 &&
        unitDistance(moved, ally, state.hexsonCenters) <= 1,
    );
    if (partners.length > 0) {
      score += 0.7 + Math.min(0.8, partners.length * 0.2);
    }
    const wounded = partners.filter(ally => ally.hp < ally.maxHp);
    score += Math.min(
      1.5,
      wounded.reduce(
        (sum, ally) =>
          sum + (ally.maxHp - ally.hp) / Math.max(1, ally.maxHp),
        0,
      ),
    );
    if (lifeLevel > 0) {
      const sinks = partners.filter(ally => ally.hp >= ally.maxHp * 0.7);
      score += Math.min(0.6, sinks.length * 0.2);
    }
  }
  return Math.max(-2.5, Math.min(3, score));
};

const positionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  const moved = { ...unit, position: hex };
  const footprint = footprintAt(moved, hex, state.hexsonCenters);
  const enemyDistance = isRangedUnit(unit)
    ? (() => {
        const enemies = enemiesOf(state, player);
        return enemies.length > 0
          ? Math.min(
              ...enemies.map(enemy =>
                attackDistance(
                  moved,
                  enemy,
                  state.hexsonCenters,
                  'ranged',
                ),
              ),
            )
          : 0;
      })()
    : (() => {
        const enemies = enemiesOf(state, player);
        return enemies.length > 0
          ? Math.min(
              ...enemies.map(enemy =>
                unitDistance(moved, enemy, state.hexsonCenters),
              ),
            )
          : 0;
      })();
  const ranged = isRangedUnit(unit);
  const team = squadFirePlan(state, player);
  const range = maxRangedRangeFor(unit);
  const desired = ranged && team ? Math.max(1, range) :
    ranged ? Math.max(2, Math.min(3, range - 1)) : 1;
  const rear = rearSupport(unit);
  const medic = hasAbility(unit, 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ');
  let approach = rear
    ? -Math.max(0, (medic ? 4 : 2) - enemyDistance) * (medic ? 3 : 2)
    : -Math.abs(enemyDistance - desired) * (ranged ? 1.8 : 2.5);
  if (medic && state.activation?.unitId === unit.id) {
    const treated = healActionTilesFor(unit).some(tile => state.activation?.usage.actionIds.includes(tile.id));
    // После лечения приоритет у выхода из-под удара, пока помощник держит дистанцию.
    if (treated || unit.hp <= unit.maxHp / 2) {
      approach -= 3 * Math.max(0, 4 - enemyDistance);
    }
  }
  if (unit.isLeader && state.activation?.unitId === unit.id) {
    // Без команды на сближение дистанция не цель сама по себе.
    // Сравниваем клетки одной активации с общей точкой отсчёта.
    const hammer = hammerRisk(state, moved);
    if (hammer > 0) approach -= hammer * lossWeightFor(state, player);
    const current = batteryRisk(state, unit);
    const exposed = batteryRisk(state, moved);
    const spent = state.activation.usage.attackUsed;
    const urgency = lossWeightFor(state, player);
    if (current > 0) {
      const relief = Math.min(1, current / 2);
      approach *= 1 - Math.min(0.9, relief * (spent ? 0.9 : 0.65) * urgency);
    }
    // Не выходить из укрытия под картечь ради одного шага вперёд.
    // Реальные атаки и сценарные цели оцениваются отдельно.
    approach -= Math.min(8, exposed * (spent ? 2.8 : 1.9)) * urgency;
  }
  const order = state.activation?.unitId === unit.id ? assaultOrder(state, player) : null;
  if (order && order.hit.actor.id === unit.id && order.hit.move &&
      hexKey(order.hit.move.to) === hexKey(hex)) approach += order.weight;
  if (order && unit.isLeader && !order.gun.activated && !state.activation?.usage.attackUsed) {
    // Не обгоняем прикрытие, если батарея ещё может выстрелить.
    const delta = batteryRisk(state, moved) - batteryRisk(state, unit);
    approach -= Math.max(0, delta) * 1.6;
  }
  const carrying = state.scenarioMarkers.some(m => m.carrierUnitId === unit.id) || unit.carriedCrystals;
  const objective = -nearestObjectiveDistance(state, hex) * (rear && !carrying ? 0.12 : 0.6);
  let teamwork = 0;
  if (team && !ranged && !rear) {
    const distance = unitDistance(moved, team.target, state.hexsonCenters);
    const closing = unitDistance(unit, team.target, state.hexsonCenters) - distance;
    teamwork += Math.max(-2, Math.min(2, closing * 0.6));
    if (distance <= 1 && isRangedUnit(team.target)) teamwork += team.formation === 'ranged' ? 4 : 2;
    if (team.guard?.id === unit.id && team.interceptor && team.protectedShooter) {
      const foe = unitDistance(moved, team.interceptor, state.hexsonCenters);
      const ally = unitDistance(moved, team.protectedShooter, state.hexsonCenters);
      const gap = unitDistance(team.interceptor, team.protectedShooter, state.hexsonCenters);
      if (foe <= 1) teamwork += team.formation === 'assault' ? 5 : 3;
      else if (ally <= 2 && foe < gap) teamwork += 1.5;
    }
  }
  if (team && ranged) {
    const assigned = team.assignments.get(unit.id) ?? team.target;
    let cover = 0;
    for (const [enemy, weight] of team.cover.get(unit.id) ?? []) {
      if (attackDistance(moved, enemy, state.hexsonCenters, 'ranged') <= range &&
          canSeeInState(state, moved, enemy).visible) cover = Math.max(cover, weight);
    }
    teamwork += cover * 0.6;
    const near = enemiesOf(state, player).some(enemy =>
      !enemy.isItem && enemy.attackTiles.some(tile => tile.kind === 'meleeAttack') &&
      unitDistance(moved, enemy, state.hexsonCenters) <= 1);
    if (near) teamwork -= team.formation === 'assault' ? 5 : 3;
    // Сохраняя общую цель в зоне огня, открываем вторую линию на стрелка.
    if (!isRangedUnit(assigned) &&
        attackDistance(moved, assigned, state.hexsonCenters, 'ranged') <= range &&
        canSeeInState(state, moved, assigned).visible &&
        enemiesOf(state, player).some(enemy =>
          enemy.id !== assigned.id && !enemy.isItem && isRangedUnit(enemy) &&
          attackDistance(moved, enemy, state.hexsonCenters, 'ranged') <= range &&
          canSeeInState(state, moved, enemy).visible,
        )) teamwork += 2;
  }
  const focus = ranged ? focusTargetFor(state, player, unit) : undefined;
  const focusShot =
    Boolean(focus) &&
    attackDistance(
      moved,
      focus!,
      state.hexsonCenters,
      'ranged',
    ) <= maxRangedRangeFor(unit) &&
    canSeeInState(state, moved, focus!).visible;
  // Для Крупной Пехоты и Огромных важен весь след: даже если якорь
  // стоит рядом с Вихрем, один из занимаемых Гексов/Гексонов может
  // оказаться внутри него. Стоять вплотную к Вихрю при безопасном
  // следе разрешено и не штрафуется.
  const onWhirlwind = state.whirlwinds.some(whirlwind =>
    footprint.hexsons.some(
      center => hexKey(center) === hexKey(whirlwind.position),
    ),
  );
  // Вход в Вихрь запускает негативный эффект домена: бот не должен
  // заходить в него без отдельной цели (например, «Исследовать»),
  // поэтому попадание следа в Вихрь штрафуется очень сильно.
  const vortex = onWhirlwind ? -30 : 0;
  const investigateSpot =
    equipmentInvestigateScore(unit) > 0 &&
    !onWhirlwind &&
    state.whirlwinds.some(whirlwind =>
      hexsonDistance(
        hexsonOf(whirlwind.position, state.hexsonCenters),
        hexsonOf(hex, state.hexsonCenters),
      ) <= 1,
    )
      ? 3
      : 0;
  const smoke = state.smokeCharges.some(
    charge =>
      hexsonDistance(
        hexsonOf(charge.position, state.hexsonCenters),
        hexsonOf(hex, state.hexsonCenters),
      ) <= 1,
  )
    ? 0.5
    : 0;
  const { threat, attackers, unsupported } = positionRisk(
    state, player, unit, hex, team?.coveredByPartner.get(unit.id),
  );
  // Если напарник может прикрыть только часть направлений, бережём дорогого стрелка.
  if (unsupported > 0) teamwork -= Math.min(2, tradeValue(unit, unsupported) * 0.2);
  // Выгодная дистанция выстрела не компенсирует риск потерять бойца под фокусом.
  if (team?.formation === 'ranged' && attackers >= 2) teamwork -= Math.min(2, threat * 0.35);
  if (team && attackers >= 2) {
    teamwork -= Math.min(3, (attackers - 1) * threat / unit.hp * (ranged ? 2 : 1));
  }
  // Если позиция уже позволяет стрелять по главной цели, угроза от неё —
  // не повод отступать: иначе бот «прячется» вместо размена выстрелами.
  const exposure = threat + Math.max(0, tradeValue(unit, threat) - threat) * 0.2;
  // Не отдаём преимущество по ПО под фокусом. В конце при отставании риск оправдан.
  if (attackers > 0 && threat > 0 && state.turn >= MAX_TURNS - 1 && lossWeightFor(state, player) >= 1) {
    const pressure = Math.min(1, threat / Math.max(1, unit.hp));
    teamwork -= casualtySwing(state, unit) * pressure ** 2 * lossWeightFor(state, player);
  }
  const safety = -exposure * (
    rear ? 1.8 :
    unit.hp <= unit.maxHp / 2 ? 1.35 : focusShot ? 0.55 : 0.85
  );
  // Опасный ландшафт под не-якорной частью следа: для Крупной Пехоты
  // достаточно двух Гексов, Огромной — целого Гексона, поэтому одного
  // terrainScore по якорю недостаточно.
  const fireTeam = fireManeuver(state, unit);
  const ignoresFlame = fireTeam && (flightLevel(unit) > 0 ||
    (state.activation?.unitId === unit.id && state.activation.hazardsTriggered.includes('flame')));
  const onFlame = fireTeam && state.terrain.get(hexKey(hex))?.type === 'flame';
  const extraHazards = footprintHazardContacts(state, unit, hex).filter(
    contact => !fireTeam || contact.terrain.type !== 'flame',
  ).filter(
    contact => hexKey(contact.hex) !== hexKey(hex),
  ).length;
  // Машины и Биг-Техника: ориентация определяет арку Защиты. Поворот
  // «лицом» к угрозе ценнее, чем доворот тылом даже в удобную клетку.
  const arcScore =
    unit.defenseArcs && unit.size === 'big'
      ? enemiesOf(state, player).reduce((sum, enemy) => {
          const arc = defenseArcFor(moved, enemy, state.hexsonCenters);
          const weight = arc === 'front' ? 0.6 : arc === 'rear' ? -0.8 : -0.2;
          return sum + weight;
        }, 0)
      : 0;
  return (
    approach - supportFogRisk(state, moved) + linkedPosition(state, moved) +
    forestPositionBonus(state, moved) + forestCover(state, moved) + forestObjective(state, moved) +
    teamwork +
    objective +
    (onFlame ? 0 : terrainScore(state, hex)) +
    (medic && terrainScore(state, hex) > 0 ? 1.5 : 0) -
    (fireTeam && !ignoresFlame && crossesFlame(state, unit, hex) ? (unit.isLeader ? 10 : 5) : 0) +
    vortex +
    extraHazards * -5 +
    smoke +
    investigateSpot + researchPosition(state, unit, hex) +
    safety +
    arcScore +
    rangedFocusPositionScore(state, player, unit, hex) +
    boilerPositionBonus(state, player, unit, hex) +
    conduitPositionScore(state, player, unit, hex) +
    healerPositionScore(state, player, unit, hex) +
    equipmentAuraPositionScore(state, player, unit, hex)
  );
};

/** Штраф за проход через Вихрь или Опасный Ландшафт под следом. */
const pathRiskScore = (
  state: GameState,
  unit: Unit,
  path: HexCoord[] | undefined,
): number => {
  if (!path || path.length <= 2) return 0;
  const middle = path.slice(1, -1);
  const vortexCrossings = middle.filter(anchor =>
    state.whirlwinds.some(whirlwind =>
      footprintInWhirlwind(state, unit, anchor, whirlwind),
    ),
  ).length;
  const fireTeam = fireManeuver(state, unit);
  const flame = fireTeam && flightLevel(unit) === 0 &&
    !state.activation?.hazardsTriggered.includes('flame') && !crossesFlame(state, unit, path[path.length - 1]!) &&
    middle.some(h => crossesFlame(state, unit, h));
  const hazardContacts = middle.flatMap(anchor =>
    footprintHazardContacts(state, unit, anchor),
  ).filter(c => !fireTeam || c.terrain.type !== 'flame').length;
  return vortexCrossings * -30 + hazardContacts * -5 - (flame ? (unit.isLeader ? 10 : 5) : 0);
};

/** Сколько дистанции движения осталось с учётом уже потраченного поворота. */
const availableMovement = (
  state: GameState,
  unit: Unit,
  reserveForRotation: number,
): number => {
  const usage = state.activation?.usage;
  const rotationCost = usage?.rotationCost ?? 0;
  if (usage?.movementRange !== undefined) {
    return Math.max(
      0,
      usage.movementRange -
        (usage.movementDistance ?? 0) -
        rotationCost -
        reserveForRotation,
    );
  }
  return Math.max(
    0,
    effectiveMovement(unit, state.terrain.get(hexKey(unit.position))) -
      rotationCost -
      reserveForRotation,
  );
};

/**
 * Лучшая позиция, которую миниатюра может занять в этой Активации при
 * заданной ориентации. Для Крупной Пехоты/Огромной ориентация меняет
 * след, поэтому поворот оценивается вместе с доступными ходами, а не
 * только по текущему Гексу.
 */
const orientationScoreCache = new WeakMap<GameState, Map<string, number>>();

const bestOrientedPositionScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  orientation: number,
  reserveForRotation: number,
): number => {
  const range = availableMovement(state, unit, reserveForRotation);
  const cacheKey = `${unit.id}:${unit.position.q},${unit.position.r}:${orientation}:${range}`;
  const cached = orientationScoreCache.get(state)?.get(cacheKey);
  if (cached !== undefined) return cached;

  const rotated: Unit = { ...unit, orientation };
  const profile = movementProfile(state, rotated);
  const distanceBetween =
    profile.step === 'hexson' ? hexsonStepDistance : hexDistance;
  let best = positionScore(state, player, rotated, rotated.position);
  for (const hex of state.grid) {
    if (
      profile.step === 'hexson' &&
      !state.hexsonCenters.has(hexKey(hex))
    ) {
      continue;
    }
    const distance = distanceBetween(rotated.position, hex);
    if (distance <= 0 || distance > range || !profile.canStop(hex)) continue;
    const footprint = footprintAt(rotated, hex, state.hexsonCenters);
    if (
      state.units.some(
        item =>
          item.id !== rotated.id &&
          item.deployed &&
          !item.dead &&
          item.hp > 0 &&
          footprintsOverlap(
            footprint,
            unitFootprint(item, state.hexsonCenters),
          ),
      )
    ) {
      continue;
    }
    const score = positionScore(state, player, rotated, hex);
    if (score > best) best = score;
  }

  let cache = orientationScoreCache.get(state);
  if (!cache) {
    cache = new Map();
    orientationScoreCache.set(state, cache);
  }
  cache.set(cacheKey, best);
  return best;
};

/**
 * Поворот выгоден, только если он открывает заметно лучшую позицию с
 * учётом стоимости поворота. Иначе бот завершает Активацию, а не крутится
 * на месте.
 */
const scoreRotation = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  orientation: number,
): number => {
  if (orientation === (unit.orientation ?? 0)) return -0.5;
  if (unit.defenseArcs && unit.size === 'big') {
    const best = machineFacing(state, unit);
    return best.orientation === orientation ? 8 + Math.min(12, best.gain) : -1;
  }
  if (unit.size !== 'largeInfantry' && unit.size !== 'huge') return -0.5;
  const rotationCost = unit.defenseArcs ? 0 : 1;
  if (
    unit.deployed &&
    state.setupStage !== 'deployment' &&
    !unit.defenseArcs &&
    availableMovement(state, unit, 0) < 1
  ) {
    return -0.5;
  }
  const current = bestOrientedPositionScore(
    state,
    player,
    unit,
    unit.orientation ?? 0,
    0,
  );
  const rotated = bestOrientedPositionScore(
    state,
    player,
    unit,
    orientation,
    rotationCost,
  );
  const gain = rotated - current;
  return gain > 0.6 ? Math.min(8, gain * 0.8) : -0.4;
};

const attackScore = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  candidate?: Unit['attackTiles'][number],
): number => {
  const selectedId = state.activation?.unitId === attacker.id
    ? state.activation.selectedActionId
    : undefined;
  const selected = candidate ?? (selectedId ? tileFor(state, attacker, selectedId) : undefined);
  // Цель оцениваем по уже объявленному действию, включая его дальность и пробитие.
  const attacks = selected?.kind === 'meleeAttack' || selected?.kind === 'rangedAttack'
    ? [selected]
    : attacker.attackTiles;
  const tiles = attacks.filter(
    tile => tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack',
  );
  const targetDeathConduit = deathConduitLevel(target);
  const conduitVictims =
    targetDeathConduit > 0 ? deathConduitVictimsFor(state, target) : [];
  const conduitRisk =
    conduitVictims.length > 0
      ? Math.max(...conduitVictims.map(unit => quickUnitValue(unit)))
      : 0;
  const best = tiles
    .filter(tile => {
      const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      const direct =
        attackDistance(
          attacker,
          target,
          state.hexsonCenters,
          kind,
        ) <= tile.range &&
        canSeeInState(state, attacker, target).visible;
      return direct || reflectorTargetAllowed(state, attacker, target, tile);
    })
    .map(tile => {
      const { kill: chance, dealt } = forecast(damageLaw(state, attacker, target, tile), target.hp);
      const kill = chance * (tradeValue(target, target.hp) +
        (state.turn >= MAX_TURNS - 1 ? casualtySwing(state, target) : 0));
      const gear = (equipmentAttackScore(attacker) - equipmentDefenseScore(target, tile.damageType)) * 0.2;
      const wounded = target.hp * 2 <= target.maxHp ? 2 : 0;
      const leader = target.isLeader ? 3 : 0;
      const firstStrike =
        tile.firstStrike ? chance : 0;
      const parry = tile.parry ? 0.25 : 0;
      const multi = tile.multi && tile.multi > 1 ? 0.4 : 0;
      const retaliation =
        conduitRisk > 0
          ? (1 - chance) * (0.6 + conduitRisk * 0.3 * Math.min(2, targetDeathConduit))
          : 0;
      const conduitKill =
        targetDeathConduit > 0 ? chance * 0.5 : 0;
      return (
        dealt + gear + volleyValue(state, attacker, target, tile) +
        kill +
        wounded +
        leader +
        firstStrike +
        parry +
        multi +
        conduitKill -
        retaliation
      );
    });
  return best.length > 0 ? Math.max(...best) : Number.NEGATIVE_INFINITY;
};

const bestEnemyAttackScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const enemies = enemiesOf(state, player);
  if (enemies.length === 0) return Number.NEGATIVE_INFINITY;
  return Math.max(...enemies.map(enemy => attackScore(state, unit, enemy)));
};

const isBrugmar = (unit: Unit): boolean => hasKeyword(unit, 'БРУМГАР');

const fieldBoilers = (state: GameState, player: PlayerId): Unit[] =>
  state.units.filter(
    item =>
      item.player === player &&
      item.isItem &&
      item.deployed &&
      !item.reserve &&
      !item.dead &&
      item.hp > 0 &&
      !item.boundToUnitId &&
      boilerKindOf(item) !== null,
  );

const carriedBoiler = (state: GameState, unit: Unit): Unit | undefined =>
  state.units.find(
    item =>
      item.player === unit.player &&
      item.isItem &&
      item.boundToUnitId === unit.id &&
      !item.dead &&
      item.hp > 0 &&
      boilerKindOf(item) !== null,
  );

/**
 * Насколько конкретный котёл нужен носителю сейчас.
 * Суп — лечение/Разгул, рыба — мобильность, колбаса — ближний бой.
 */
const boilerNeedScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  kind: BoilerKind,
): number => {
  const missing = Math.max(0, unit.maxHp - unit.hp);
  const enemies = enemiesOf(state, player);
  const nearest = nearestEnemyDistance(state, player, unit.position);
  const incoming = threatAt(state, player, unit, unit.position);
  if (kind === 'soup') {
    let value = 0;
    if (missing > 0) value += 1.4 + Math.min(2, missing) * 0.8;
    if (!unit.statuses.includes('rampage') && (missing > 0 || incoming > 0)) {
      value += 0.8;
    }
    if (incoming > 0) value += 0.8;
    if (unit.statuses.includes('rampage') && missing === 0) value -= 3;
    // Руна супа дополнительно снимает состояния.
    if (unit.stateMarkers.length) value += 0.6;
    return value;
  }
  if (kind === 'fish') {
    const movement = unit.runMovement ?? unit.movement * 2;
    const needsReach = nearest > movement;
    const objective = state.scenarioMarkers.length
      ? Math.min(
          ...state.scenarioMarkers.map(marker =>
            hexDistance(unit.position, marker.position),
          ),
        )
      : 0;
    return needsReach || objective > movement ? 1.8 : -0.5;
  }
  const meleeTargets = enemies.filter(
    enemy => unitDistance(unit, enemy, state.hexsonCenters) <= 1,
  );
  const inChargeRange = enemies.some(
    enemy =>
      unitDistance(unit, enemy, state.hexsonCenters) <=
      (unit.runMovement ?? unit.movement * 2) + 1,
  );
  let value =
    (meleeTargets.length > 0 ? 2.4 : 0) +
    (inChargeRange ? 0.8 : 0);
  if (
    (unit.meleeAttackBonusUntilActivation ?? 0) > 0 ||
    (unit.meleeMasteryBonusUntilActivation ?? 0) > 0
  ) {
    value -= 1.5;
  }
  return value;
};

/** Насколько стоит активировать именно эту миниатюру ради котла. */
/**
 * Ранний запас: в первых Ходах Атаки редки, поэтому котёл выгоднее подобрать
 * рядом с Брумгаром сразу, чем возвращаться к нему через полкарты позже.
 */
const boilerFutureValue = (
  state: GameState,
  unit: Unit,
  kind: BoilerKind,
): number => {
  if (!isBrugmar(unit) || unit.isItem || state.turn > 2) return 0;
  const turnFactor = state.turn <= 1 ? 1 : 0.5;
  const base = kind === 'soup' ? 2 : kind === 'sausage' ? 1.4 : 0.9;
  return base * turnFactor;
};

const boilerPlanScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  if (!isBrugmar(unit) || unit.isItem) return 0;
  const carried = carriedBoiler(state, unit);
  if (carried) {
    const kind = boilerKindOf(carried);
    if (!kind) return 0;
    return Math.min(2, Math.max(0, boilerNeedScore(state, player, unit, kind)));
  }
  let best = 0;
  const movement = unit.runMovement ?? unit.movement * 2;
  for (const item of fieldBoilers(state, player)) {
    const kind = boilerKindOf(item);
    if (!kind) continue;
    const need = boilerNeedScore(state, player, unit, kind);
    const future = boilerFutureValue(state, unit, kind);
    const value = Math.max(need, future);
    if (value <= 0) continue;
    const distance = unitDistance(unit, item, state.hexsonCenters);
    if (distance <= 1) {
      best = Math.max(best, value * 1.1);
    } else if (distance <= movement + 1) {
      best = Math.max(best, value * 0.45);
    } else if (distance <= movement * 3 + 1) {
      best = Math.max(best, value * 0.2 - distance * 0.03);
    }
  }
  return Math.min(3, best);
};

const boilerPositionBonus = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  if (!isBrugmar(unit) || unit.isItem) return 0;
  const moved = { ...unit, position: hex };
  let best = 0;
  for (const item of fieldBoilers(state, player)) {
    const kind = boilerKindOf(item);
    if (!kind) continue;
    const need = boilerNeedScore(state, player, unit, kind);
    if (need <= 0) continue;
    const current = unitDistance(unit, item, state.hexsonCenters);
    const after = unitDistance(moved, item, state.hexsonCenters);
    if (after <= 1) {
      best = Math.max(best, Math.min(2.5, need * 0.8));
    } else if (after < current) {
      best = Math.max(best, Math.min(1, need * 0.18));
    }
  }
  return best;
};

/**
 * Будущая польза предметов, которые дают носителю новую возможность
 * (например, Конденсатор Молний для миниатюры без дальней атаки).
 */
const supportItemPlanScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  if (unit.isItem) return 0;
  let best = 0;
  const movement = unit.runMovement ?? unit.movement * 2;
  for (const item of state.units) {
    if (
      item.player !== player ||
      !item.isItem ||
      !item.deployed ||
      item.dead ||
      item.hp <= 0 ||
      item.boundToUnitId ||
      item.reserve
    ) {
      continue;
    }
    const fit = itemRoleFit(item, unit);
    if (fit <= 0) continue;
    const distance = unitDistance(unit, item, state.hexsonCenters);
    if (distance <= 1) {
      best = Math.max(best, fit * 0.9);
    } else if (distance <= movement + 1) {
      best = Math.max(best, fit * 0.4);
    } else if (distance <= movement * 3 + 1) {
      best = Math.max(best, fit * 0.15 - distance * 0.02);
    }
  }
  return Math.min(3, best);
};

const scoreTakeItemAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const candidates = takeItemCandidates(state, unit);
  // Иначе один доступный котёл автоматически выбирается, бот отменяет
  // подтверждение и снова открывает то же окно без расхода времени.
  if (!isBrugmar(unit) && candidates.length && candidates.every(c => {
    if (c.kind !== 'item') return false;
    const item = unitById(state, c.targetId);
    return item && boilerKindOf(item) !== null;
  })) return Number.NEGATIVE_INFINITY;
  let best = 2;
  for (const candidate of candidates) {
    if (candidate.kind === 'well') best = Math.max(best, 10 + Math.min(3, unit.carriedCrystals ?? 0));
    if (candidate.kind === 'marker') {
      best = Math.max(best, state.turn >= 4 ? 9 : 6);
      const marker = state.scenarioMarkers.find(
        item => item.id === candidate.targetId,
      );
      if ((state.scenario === 'rescue' || state.scenario === 'exodus') && marker?.kind === 'prisoner') {
        const carried = state.scenarioMarkers.filter(
          item => item.kind === 'prisoner' && item.carrierUnitId,
        ).length;
        best = Math.max(best, 12 + (carried === 0 ? 2 : 0) - (unit.isLeader ? 4 : 0));
      }
      continue;
    }
    if (candidate.kind !== 'item') continue;
    const item = unitById(state, candidate.targetId);
    if (!item) continue;
    const kind = boilerKindOf(item);
    if (kind) {
      const need = boilerNeedScore(state, player, unit, kind);
      const future = boilerFutureValue(state, unit, kind);
      if (need > 0 || future > 0) {
        best = Math.max(best, 2 + Math.max(0, need) * 1.1 + future);
      }
      continue;
    }
    const fit = itemRoleFit(item, unit);
    if (fit > 0) best = Math.max(best, 2 + fit * 1.2);
  }
  return best;
};

const scoreBoilerAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  tile: { id: string },
): number | null => {
  const match = /^item-boiler:([^:]+):(.+)$/.exec(tile.id);
  if (!match || !isBrugmar(unit)) return null;
  const kind = match[1] as BoilerKind;
  if (kind !== 'soup' && kind !== 'fish' && kind !== 'sausage') return null;
  const item = unitById(state, match[2]!);
  if (
    !item ||
    item.player !== unit.player ||
    item.hp <= 0 ||
    item.dead
  ) {
    return null;
  }
  // Подобрать котёл можно заранее. Опустошение любого котла даёт
  // Разгул, поэтому перед доступной атакой откладываем именно применение.
  if (preserveHunger(state, unit)) return -5;
  const healing = unit.statuses.includes('rampage') ? 0 : Math.min(2, unit.maxHp - unit.hp);
  const need = Math.max(boilerNeedScore(state, player, unit, kind), unit.hp <= 2 ? healing * 2 : 0);
  return need > 0 ? 3 + need * 1.5 : -1;
};

const scoreTakeItemChoice = (
  state: GameState,
  prompt: AgentPrompt,
  command: AgentCommand,
): number => {
  if (command.type !== 'promptOption') return 0;
  const pending = state.pendingTakeItem;
  const selectedId =
    pending?.selectedId ??
    (typeof prompt.payload?.selectedId === 'string'
      ? prompt.payload.selectedId
      : null);
  if (command.optionId === 'cancel') return selectedId ? 0.5 : 0;
  if (command.optionId === 'resolve') {
    if (!pending) return selectedId ? 3 : 0;
    const selected = pending.candidates.find(
      candidate => candidate.id === selectedId,
    );
    if (!selected) return 0;
    if (selected.kind !== 'item') return 3;
    const item = unitById(state, selected.targetId);
    const kind = item ? boilerKindOf(item) : null;
    const unit = unitById(state, pending.unitId);
    if (!unit || !item) return 3;
    if (kind) {
      if (!isBrugmar(unit)) return 0;
      return (
        3 +
        Math.max(0, boilerNeedScore(state, unit.player, unit, kind)) * 1.1 +
        boilerFutureValue(state, unit, kind)
      );
    }
    const fit = itemRoleFit(item, unit);
    return fit > 0 ? 3 + fit * 1.2 : 3;
  }
  if (!pending) return 2;
  const candidate = pending.candidates.find(
    item => item.id === command.optionId,
  );
  if (!candidate || candidate.kind !== 'item') return 2;
  const item = unitById(state, candidate.targetId);
  const kind = item ? boilerKindOf(item) : null;
  const unit = unitById(state, pending.unitId);
  if (!unit || !item) return 2;
  if (kind) {
    if (!isBrugmar(unit)) return 0;
    return (
      2 +
      Math.max(0, boilerNeedScore(state, unit.player, unit, kind)) * 1.1 +
      boilerFutureValue(state, unit, kind)
    );
  }
  const fit = itemRoleFit(item, unit);
  return fit > 0 ? 2 + fit * 1.2 : 2;
};

const scoreActivation = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  priors?: AgentPriors,
): number => {
  const attack = bestEnemyAttackScore(state, player, unit);
  const attackValue = Number.isFinite(attack) ? attack * 0.8 : 0;
  const team = squadFirePlan(state, player);
  const assigned = team?.assignments.get(unit.id);
  // При разделении огня сначала закрываем доступное добивание, особенно
  // если цель ещё может сорвать выстрел напарника.
  const finishing = assigned && team
    ? forecast(team.shots.get(unit.id)?.get(assigned) ?? miss, assigned.hp).kill *
      (2 + (team.cover.get(unit.id)?.get(assigned) ?? 0)) : 0;
  const coordinated = team?.contributors.has(unit.id) && team.lethal && !team.target.activated
    ? 2 + Number(team.shooters.has(unit.id))
    : 0;
  const carrier = state.scenarioMarkers.some(
    marker => marker.carrierUnitId === unit.id,
  )
    ? 3
    : 0;
  const health = (unit.hp / Math.max(1, unit.maxHp)) * 2;
  const distance = nearestEnemyDistance(state, player, unit.position);
  const alreadyActivated = unit.activated ? -2 : 0;
  const prior =
    priceAdjustedUnitPriorBonus(
      unitPriorFor(priors, unit.name, undefined, undefined, unit.id),
      unit.points,
    ) * (priors?.catalog.stale ? 0.5 : 1);
  const plan = battlePlanFor(state, player);
  const support =
    unitSupportValue(unit) + synergyScore(state, player, unit);
  const planBias =
    plan.mode === 'pressure' ? attackValue * 0.1 : plan.mode === 'defend' ? health * 0.2 : carrier * 0.2;
  const healerBias = linkedPriority(state, unit) + supportPriority(state, unit) +
    (healActionTilesFor(unit).length > 0 ? 0.45 : 0) +
    (hasAbility(unit, 'ПОМОЩНИК') ? 0.5 : 0) +
    (hasAbility(unit, 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ') ? 0.25 : 0);
  return (
    attackValue +
    finishing +
    coordinated +
    carrier +
    health -
    distance * 0.1 +
    alreadyActivated +
    prior +
    support * 0.7 +
    planBias +
    healerBias +
    boilerPlanScore(state, player, unit) +
    supportItemPlanScore(state, player, unit)
  );
};

const unitActionTiles = (unit: Unit) => [
  ...(unit.attackTiles ?? []),
  ...(unit.specialAttackTiles ?? []),
  ...(unit.temporaryActionTiles ?? []),
];

const airdropTileFor = (unit: Unit) =>
  unitActionTiles(unit).find(
    tile => specialActionCategory(tile) === 'airdrop',
  );

/** Свободные Гексы приземления в пределах 2 Гексонов от точки взлёта. */
const airdropLandingHexes = (
  state: GameState,
  unit: Unit,
): HexCoord[] => {
  const origin = unit.airborneOrigin ?? unit.position;
  const originCenter = hexsonOf(origin, state.hexsonCenters);
  const occupied = new Set(
    state.units
      .filter(
        item =>
          item.id !== unit.id &&
          item.deployed &&
          !item.dead &&
          item.hp > 0,
      )
      .flatMap(item =>
        unitFootprint(item, state.hexsonCenters).hexes,
      )
      .map(hexKey),
  );
  return state.grid.filter(hex => {
    if (occupied.has(hexKey(hex))) return false;
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) {
      return false;
    }
    const center = hexsonOf(hex, state.hexsonCenters);
    return hexsonDistance(originCenter, center) <= 2;
  });
};

/**
 * «Удар с небес» должен реально пролетать вперёд, а не приземляться
 * в точке взлёта или на соседнем Гексоне. Дистанция от точки взлёта —
 * часть ценности площадки, наравне с позицией и укрытием.
 */
const airdropLandingScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
): number => {
  const origin = unit.airborneOrigin ?? unit.position;
  const originCenter = hexsonOf(origin, state.hexsonCenters);
  const center = hexsonOf(hex, state.hexsonCenters);
  return (
    positionScore(state, player, unit, hex) +
    hexsonDistance(originCenter, center) * 3
  );
};

const bestAirdropLandingScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const landings = airdropLandingHexes(state, unit);
  if (landings.length === 0) return Number.NEGATIVE_INFINITY;
  return Math.max(
    ...landings.map(hex =>
      airdropLandingScore(state, player, unit, hex),
    ),
  );
};

const scoreAirdropAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const best = bestAirdropLandingScore(state, player, unit);
  if (!Number.isFinite(best)) return -4;
  // Приземление обязательно, если миниатюра уже в небе; выбираем лучшую
  // площадку, но не уходим в минус из-за одной угрозы.
  return Math.max(2, 2 + best * 0.5);
};

/**
 * «Взлететь в небо» оценивается как подготовка к «Удару с небес»:
 * сравнение текущей позиции с лучшей площадкой приземления, бонус удара
 * и стоимость двух действий.
 */
const scoreFlightAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  tile: NonNullable<ReturnType<typeof actionById>>,
): number => {
  if (unit.airborne) return -4;
  const airdrop = airdropTileFor(unit);
  if (!airdrop) return -2;
  const best = bestAirdropLandingScore(state, player, unit);
  if (!Number.isFinite(best)) return -2;
  const current = positionScore(state, player, unit, unit.position);
  const gain = best - current;
  const chainReady =
    unit.timeMarkers >=
    (tile.timeCost ?? 1) + (airdrop.timeCost ?? 1);
  const benefit = gain + 2.2;
  if (benefit < 3.2) return -1.5;
  if (!chainReady && benefit < 5) return -1.5;
  return 3 + benefit + (chainReady ? 1 : 0);
};

/**
 * Бонус к лечению: если получатель — Проводник Жизни и рядом есть раненый
 * союзник, лечение можно перераспределить, а не «сжечь» на одном юните.
 */
const conduitHealReady = (
  state: GameState,
  player: PlayerId,
): boolean =>
  state.units.some(
    ally =>
      ally.player === player &&
      ally.deployed &&
      !ally.dead &&
      ally.hp > 0 &&
      ally.hp < ally.maxHp &&
      lifeConduitLevel(ally) > 0 &&
      lifeConduitAlliesFor(state, ally).some(
        partner => partner.hp < partner.maxHp,
      ),
  );

const conduitHealBonus = (
  state: GameState,
  healed: Unit,
): number => {
  if (lifeConduitLevel(healed) <= 0) return 0;
  const transferTargets = lifeConduitAlliesFor(state, healed).filter(
    ally => ally.hp < ally.maxHp,
  );
  if (transferTargets.length === 0) return 0;
  const missing = Math.max(0, healed.maxHp - healed.hp);
  return (
    1.1 +
    Math.min(2, missing * 0.25) +
    Math.min(1, transferTargets.length * 0.3)
  );
};

// Эффект проверяется по тем же целям, что и при разрешении действия.
const panicValue = (state: GameState, target: Unit) => {
  if (target.isItem || isPanicImmuneWithAura(target, state.units, state.hexsonCenters)) return 0;
  const fail = 0.5 ** panicDefenseDice(target, state.units, state.hexsonCenters);
  return fail * (target.stateMarkers.includes('panic') ? tradeValue(target, 1) :
    2 + Number(!target.activated) + Number(target.isLeader));
};

const orderValue = (state: GameState, tile: NonNullable<ReturnType<typeof actionById>>, ally: Unit) => {
  if (!safeOrderTarget(state, tile, ally)) return -100;
  const attack = Math.max(0, bestEnemyAttackScore(state, ally.player, ally));
  const cost = /ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name) ? tradeValue(ally, 1) : 0;
  return (ally.activated ? 3 : 0) + Math.min(7, attack * 0.55) - cost;
};

const sacrificeValue = (state: GameState, victim: Unit) => {
  if (victim.isLeader || state.scenarioMarkers.some(m => m.carrierUnitId === victim.id)) return -100;
  const relief = state.units.filter(u => u !== victim && u.player === victim.player &&
    !u.dead && u.deployed && !u.reserve && u.hp > 0 && u.stateMarkers.includes('panic'))
    .reduce((sum, u) => sum + markerDangerFor(state, u, 'panic') + Number(!u.activated), 0);
  return relief - tradeValue(victim, victim.hp);
};

const scoreSpecialAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  tile: NonNullable<ReturnType<typeof actionById>>,
): number => {
  const category = specialActionCategory(tile);
  if (!category || !specialActionAvailable(state, unit, tile)) return -4;
  const enemies = enemiesOf(state, player);
  const allies = state.units.filter(
    ally =>
      ally.player === player &&
      (ally.deployed || ally.onPlatform) &&
      !ally.dead &&
      ally.hp > 0,
  );
  const inRange = (other: Unit): boolean =>
    unitDistance(unit, other, state.hexsonCenters) <= Math.max(1, tile.range);
  if (tile.ethermation?.card === 'great_feast') {
    const values = specialActionTargets(state, unit, tile).map(u => greatFeastValue(state, u))
      .sort((a, b) => b - a).slice(0, tile.ethermation.targets ?? 1);
    return values.some(v => v > 0) ? values.reduce((n, v) => n + Math.max(0, v), 0) : -4;
  }
  if (category === 'airdrop') {
    return unit.airborne ? scoreAirdropAction(state, player, unit) : -4;
  }
  if (category === 'flight') {
    return unit.airborne ? -4 : scoreFlightAction(state, player, unit, tile);
  }
  if (category === 'heal') {
    const wounded = specialActionTargets(state, unit, tile).filter(ally => ally.hp < ally.maxHp);
    if (wounded.length === 0) return -4;
    const conduit = Math.max(
      0,
      ...wounded.map(ally => conduitHealBonus(state, ally)),
    );
    const bestTarget = Math.max(
      ...wounded.map(ally => healTargetScore(state, player, ally, unit)),
    );
    return (rearSupport(unit) ? 9 : 5) + Math.min(8, bestTarget * 0.55) + conduit;
  }
  if (category === 'regenerate') {
    const value = specialActionTargets(state, unit, tile).reduce((sum, ally) =>
      sum + Math.min(2, ally.maxHp - ally.hp) * (ally.id === unit.id ? 3 : 2) +
      (ally.stateMarkers.length ? 1 : 0), 0);
    return value >= 3 ? 3 + value : -4;
  }
  if (category === 'inspire') {
    const targets = specialActionTargets(state, unit, tile);
    const ready = targets.filter(t => t.id !== unit.id && !t.activated && !t.inspiredUntilTurn);
    const order = assaultOrder(state, player);
    const boost = order && ready.some(t => t.id === order.hit.actor.id) ? order.weight : 0;
    if (!ready.length && (tile.timeCost || state.activation?.usage.attackUsed)) return -3;
    return targets.length ? 3 + Math.min(5, ready.length * 1.5) + boost : -4;
  }
  if (category === 'restore') {
    const missing = unit.maxHp - unit.hp;
    return missing > 0 ? 4 + Math.min(4, missing * 0.5) : -4;
  }
  if (category === 'order' || category === 'reactivate') {
    const targets = specialActionTargets(state, unit, tile);
    return Math.max(-4, ...targets.map(ally => orderValue(state, tile, ally)));
  }
  if (category === 'cleanse') {
    const markers = specialCleanseMarkers(tile);
    return Math.max(-4, ...specialActionTargets(state, unit, tile).map(ally =>
      3 + (markers.includes('discharged') && ally.stateMarkers.includes('discharged') &&
        ally.attackTiles.some(t => t.oneShot) ? (ally.activated ? 2 : 5) : 0) +
      markers.filter(m => ally.stateMarkers.includes(m))
        .reduce((sum, m) => sum + markerDangerFor(state, ally, m), 0)));
  }
  if (category === 'damage') {
    return enemies.some(enemy => inRange(enemy)) ? 5 : -4;
  }
  if (category === 'blind') {
    const affected = enemies.filter(enemy => inRange(enemy) && !enemy.statuses.includes('blinded') &&
      [...(enemy.keywords ?? []), enemy.name].some(k => /ЖИВОЙ/i.test(k)));
    return affected.length ? 2 + affected.reduce((sum, e) =>
      sum + 1 + Number(!e.activated) + Number(isRangedUnit(e)), 0) : -4;
  }
  if (category === 'panicHex') {
    const best = Math.max(0, ...enemies.filter(inRange).map(e => panicValue(state, e)));
    return best > 0 ? 2 + best : -4;
  }
  if (category === 'panic') {
    const radius = specialPanicRadius(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    const nearby = (u: Unit) => minHexsonDistanceBetween(origin, unitFootprint(u, state.hexsonCenters)) <= radius;
    const mass = /МЕССА РАЗРУШЕНИЯ/i.test(tile.name);
    const relief = allies.filter(a => a.deployed && !a.reserve && (mass || nearby(a))).reduce((sum, ally) =>
      sum + ally.stateMarkers.filter(m => mass ? m === 'panic' || m === 'stunned' :
        ['burning', 'slowed', 'poisoned', 'stunned', 'bleeding', 'panic', 'discharged'].includes(m))
        .reduce((score, m) => score + markerDangerFor(state, ally, m), 0), 0);
    const benefit = relief + enemies.filter(nearby).reduce((sum, e) => sum + panicValue(state, e), 0);
    return benefit > 0 ? 2 + Math.min(10, benefit) : -4;
  }
  if (category === 'swap') {
    return allies.some(
      ally =>
        ally.id !== unit.id &&
        inRange(ally) &&
        [...(ally.keywords ?? []), ally.name].some(keyword => /ИМП|КАТТИМП/i.test(keyword)),
    )
      ? 3
      : -4;
  }
  if (category === 'moveAlly') {
    return allies.some(ally => ally.id !== unit.id && ally.size === 'infantry' && inRange(ally))
      ? 3
      : -4;
  }
  if (category === 'platform') {
    return allies.some(ally => ally.id !== unit.id && ally.size === 'infantry' && inRange(ally))
      ? 2
      : -4;
  }
  if (category === 'sacrifice') {
    return Math.max(-4, ...specialActionTargets(state, unit, tile).map(v => sacrificeValue(state, v)));
  }
  if (category === 'whirlwind') return state.whirlwinds.length > 0 ? 2 : -4;
  if (category === 'telekinesis') {
    return state.scenarioMarkers.length > 0 ? relayPriority(state, unit, tile.range) : -4;
  }
  if (category === 'bane') {
    const targets = specialActionTargets(state, unit, tile);
    if (targets.length === 0) return -4;
    const best = Math.max(
      ...targets.map(
        target =>
          combatUnitValue(state, target) +
          (target.isLeader ? 1 : 0) +
          (target.stateMarkers.length > 0 ? 0.4 : 0),
      ),
    );
    return 12 + best * 0.4;
  }
  return 0;
};

const scoreAction = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  actionId: string,
): number => {
  const tile = tileFor(state, unit, actionId);
  if (!tile) return 0;
  if (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') {
    const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
    if (indirect(tile)) {
      const best = Math.max(0, ...enemiesOf(state, player).map(target => {
        const direct = tile.damage ? forecast(attackLaw(state, unit, target, tile), target.hp).dealt : 0;
        return effectValue(state, unit, target, tile) + direct;
      }));
      return best > 0 ? 3 + best * (tile.poisonCloud || tile.smokeCharge ? 2.1 : 1.5) : -3;
    }
    const marker = Math.max(0, ...harvestTargets(state, unit, tile).map(m => harvestScore(state, unit, tile, m)));
    const canHitEnemy = enemiesOf(state, player).some(
      enemy =>
        attackDistance(unit, enemy, state.hexsonCenters, kind) <= tile.range &&
        canSeeInState(state, unit, enemy).visible,
    );
    if (!canHitEnemy) return marker > 0 ? 3 + marker : -4;
    // Оцениваем именно выбираемую плитку. Другая атака этой фигуры
    // может иметь иную дальность, урон и пробитие.
    const attack = Math.max(...enemiesOf(state, player).map(e => attackScore(state, unit, e, tile)));
    if (!Number.isFinite(attack)) return -4;
    const focus = focusTargetFor(state, player, unit);
    const focusInReach =
      Boolean(focus) &&
      attackDistance(unit, focus!, state.hexsonCenters, kind) <= tile.range &&
      canSeeInState(state, unit, focus!).visible;
    let value = Math.max(marker, attack + (focusInReach ? 1.2 : 0)) + 3;
    if (tile.fastAttack) {
      value += state.activation?.usage.attackUsed ? 1.5 : 0.2;
    }
    if (tile.firstStrike) value += 0.4;
    if (tile.parry) value += 0.3;
    if (tile.armorPiercing) value += 0.4;
    if (tile.multi && tile.multi > 1) value += 0.8;
    return value;
  }
  if (
    tile.kind === 'step' ||
    tile.kind === 'run' ||
    tile.kind === 'rush' ||
    tile.kind === 'leap'
  ) {
    const enemies = enemiesOf(state, player);
    const closest = enemies.length
      ? Math.min(
          ...enemies.map(enemy =>
            unitDistance(unit, enemy, state.hexsonCenters),
          ),
        )
      : 0;
    if (tile.kind === 'rush') return rushScore(state, unit, tile);
    if (tile.kind === 'leap') return leapScore(state, unit, tile);
    const fog = supportFogRisk(state, unit);
    if (fog >= 10) return tile.kind === 'run' && fog >= 30 && (unit.runMovement ?? 0) > unit.movement ? 15 : 13;
    if (state.turn === 1 && tile.kind === 'step' && investigateDiceFor(unit) > 1 &&
        !openingResearch(state, unit, unit.timeMarkers, false)) {
      const plan = openingResearch(state, unit, unit.timeMarkers, true);
      if (plan > 0) return 4 + plan;
    }
    if (rearSupport(unit) && tile.kind === 'step') return 4;
    if (closest <= 1) return 1;
    const reach = Math.max(2, unit.runMovement ?? unit.movement * 2);
    if (closest > reach) {
      return tile.kind === 'run' ? 5 : 2;
    }
    return tile.kind === 'step' ? 4 : 3;
  }
  if (tile.kind === 'special') {
    return scoreSpecialAction(state, player, unit, tile);
  }
  if (tile.kind === 'healWounds') {
    return 8 + (conduitHealReady(state, player) ? 1.2 : 0);
  }
  if (tile.kind === 'dispel') return 6;
  if (tile.kind === 'investigate') {
    const value = openingResearch(state, unit, unit.timeMarkers, false);
    if (!value) return 0.5;
    const urgency = state.scenario === 'godsHearUs' ? researchPosition(state, unit, unit.position) : 0;
    return 2 + Math.max(urgency, value * 1.8) - stationaryExposure(state, unit);
  }
  if (tile.kind === 'takeItem') {
    return scoreTakeItemAction(state, player, unit);
  }
  if (tile.kind === 'burrow') {
    const enemies = enemiesOf(state, player);
    const closest = enemies.length
      ? Math.min(
          ...enemies.map(enemy =>
            unitDistance(unit, enemy, state.hexsonCenters),
          ),
        )
      : Number.POSITIVE_INFINITY;
    // Неподвижная миниатюра уходит под землю, только если рядом нет цели:
    // это её единственный способ сменить позицию.
    return closest <= 2 ? 0.5 : 2;
  }
  if (tile.kind === 'surface') return 3;
  if (tile.kind === 'concentrate') return 1;
  if (tile.kind === 'defend') return 1;
  if (tile.kind === 'summon') return summonScore(state, unit, tile);
  if (foodAction(tile)) return foodScore(state, unit, tile);
  if (tile.kind === 'itemAction') {
    const boiler = scoreBoilerAction(state, player, unit, tile);
    if (boiler !== null) return boiler;
    return 1;
  }
  if (tile.kind === 'equipment') {
    if (tile.id === 'equip:food_supplies' && preserveHunger(state, unit)) return -5;
    return 1 + equipmentActionScore(unit, tile.id);
  }
  return 1;
};

/** «Мультиатака»: ценность выбранного набора вторичных целей. */
const scoreConfirmAttack = (
  state: GameState,
  command: AgentCommand,
): number => {
  if (command.type !== 'confirmAttack') return 0;
  const activation = state.activation;
  if (!activation) return 2;
  const attacker = unitById(state, activation.unitId);
  const primary = unitById(state, command.targetId);
  if (!attacker || !primary) return 2;
  let extra = 0;
  if (command.areaHexson && activation.selectedActionId) {
    const tile = actionById(attacker, activation.selectedActionId, state.terrain.get(hexKey(attacker.position)));
    if (tile?.area === 'area') {
      const board = { ...state, activation: { ...activation, areaHexson: command.areaHexson } };
      for (const unit of secondaryTargetCandidates(board, attacker, primary, tile).area) {
        const { dealt, kill } = forecast(damageLaw(board, attacker, unit, tile), unit.hp);
        extra += (unit.player === attacker.player ? -1.25 : 1) *
          (dealt + kill * tradeValue(unit, unit.hp));
      }
    }
  }
  for (const targetId of command.secondaryMultiTargets ?? []) {
    if (targetId === primary.id) continue;
    const target = unitById(state, targetId);
    if (
      !target ||
      target.dead ||
      target.hp <= 0 ||
      target.player === attacker.player
    ) {
      continue;
    }
    extra += Math.max(0, attackScore(state, attacker, target));
  }
  return 2 + extra * 0.45;
};

const scoreTarget = (
  state: GameState,
  attackerId: string,
  targetId: string,
  priors?: AgentPriors,
): number => {
  const attacker = unitById(state, attackerId);
  const target = unitById(state, targetId);
  if (!target && attacker && state.scenario === 'otraaksHarvest' && state.activation?.selectedActionId) {
    const tile = tileFor(state, attacker, state.activation.selectedActionId);
    const marker = state.scenarioMarkers.find(m => m.id === targetId && m.kind === 'bound');
    if (marker && tile) return harvestScore(state, attacker, tile, marker);
  }
  if (!attacker || !target) return 0;
  if (target.player === attacker.player) return -8;
  const actionId = state.activation?.selectedActionId;
  const action = actionId ? tileFor(state, attacker, actionId) : undefined;
  if (action && indirect(action)) {
    const direct = action.damage ? forecast(attackLaw(state, attacker, target, action), target.hp).dealt : 0;
    return (direct + effectValue(state, attacker, target, action)) * 3;
  }
  const plan = battlePlanFor(state, attacker.player);
  const planBonus =
    plan.targetPriority === 'leader' && target.isLeader
      ? 2.5
      : plan.targetPriority === 'objective' &&
          state.scenarioMarkers.some(
            marker =>
              marker.carrierUnitId === target.id ||
              hexKey(marker.position) === hexKey(target.position),
          )
        ? 1.5
        : 0;
  // Фокус-огонь: приоритет у самой опасной цели, и тем сильнее, чем больше
  // союзных стрелков уже могут по ней работать. Это не даёт боту
  // распыляться между целями и уводить стрелков «в укрытие» поодиночке.
  const focus = focusTargetFor(state, attacker.player, attacker);
  // В численном меньшинстве ценнее снять бойца до совместной активации.
  const enemyReady = state.units.filter(u => u.player === target.player && !u.dead && u.deployed && !u.isItem && !u.activated);
  const ownReady = state.units.filter(u => u.player === attacker.player && !u.dead && u.deployed && !u.isItem && !u.activated);
  const swarm = enemyReady.length >= ownReady.length + 3 && !target.activated && action?.damage
    ? forecast(attackLaw(state, attacker, target, action), target.hp).kill *
      (2 + Number(!!target.coActivationGroupId) + Number(isRangedUnit(target)) + Number(target.isLeader))
    : 0;
  const focusBonus = (focus?.id === target.id ? 2.2 : 0) + swarm +
    (linkedPlan(state, attacker)?.target?.id === target.id ? 2 : 0);
  const team = squadFirePlan(state, attacker.player);
  const assigned = team?.assignments.get(attacker.id);
  const combinedKill = focus?.id === target.id && team?.target.id === target.id && team.lethal &&
    team.contributors.size > 1 && team.contributors.has(attacker.id);
  const support = team?.target.id === target.id
    ? team.shooters.size - Number(team.shooters.has(attacker.id))
    : 0;
  const coordinatedBonus = (assigned?.id === target.id || combinedKill ? 6 : Math.min(1.4, support * 0.45)) +
    (team?.cover.get(attacker.id)?.get(target) ?? 0);
  const baneMark = state.baneOfEvil[attacker.player];
  const baneBonus =
    baneMark?.turn === state.turn && baneMark.targetId === target.id
      ? 1.2
      : 0;
  let hungerBonus = 0;
  if (attacker.statuses.includes('hunger')) {
    const nearest = enemiesOf(state, attacker.player).reduce<Unit | null>(
      (best, enemy) => {
        if (!best) return enemy;
        return unitDistance(attacker, enemy, state.hexsonCenters) <
          unitDistance(attacker, best, state.hexsonCenters)
          ? enemy
          : best;
      },
      null,
    );
    if (nearest) {
      hungerBonus = target.id === nearest.id ? 0.6 : -3.5;
    }
  }
  const commander = state.units.find(u => u.isLeader && u.player === attacker.player && !u.dead && u.deployed);
  const rescue = commander && commander.id !== attacker.id ? hammerRisk(state, commander, target) : 0;
  return (
    (ambushFollowUp(state, attacker)?.target === target.id ? 3 : 0) +
    Math.min(5, rescue * 0.6) +
    attackScore(state, attacker, target) +
    planBonus +
    focusBonus +
    coordinatedBonus +
    (assaultOrder(state, attacker.player)?.gun.id === target.id ? 4 : 0) +
    baneBonus +
    hungerBonus +
    priceAdjustedUnitPriorBonus(
      unitPriorFor(priors, target.name, undefined, undefined, target.id),
      target.points,
      6,
    ) *
      (priors?.catalog.stale ? 0.5 : 1)
  );
};

const hasRangedAttack = (unit: Unit): boolean =>
  (unit.attackTiles ?? []).some(tile => tile.kind === 'rangedAttack');

const hasMeleeAttack = (unit: Unit): boolean =>
  (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack');

const deployedEnemiesFor = (
  state: GameState,
  player: PlayerId,
): Unit[] =>
  state.units.filter(
    unit =>
      unit.player !== player &&
      unit.deployed &&
      !unit.reserve &&
      !unit.isItem &&
      !unit.dead &&
      unit.hp > 0,
  );

/**
 * Приоритет выставления: смотрит на уже выставленных соперником и решает,
 * кого выгоднее поставить следующим — быстрый ближний бой против стрелков,
 * стрелков против ближнего боя, носителей Бронебойности против крупных.
 */
const deploymentCounterScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const enemies = deployedEnemiesFor(state, player);
  if (enemies.length === 0) return 0;
  const ranged = enemies.filter(hasRangedAttack).length;
  const melee = enemies.filter(hasMeleeAttack).length;
  const enemyLeader = enemies.some(enemy => enemy.isLeader);
  const enemyBig = enemies.some(
    enemy => enemy.size === 'big' || enemy.size === 'huge',
  );
  const enemySupport = enemies.some(enemy => unitSupportValue(enemy) >= 2);
  const unitRanged = hasRangedAttack(unit);
  const unitMelee = hasMeleeAttack(unit);
  const fast =
    (unit.movement ?? 0) >= 4 || (unit.runMovement ?? 0) >= 7;
  const durable =
    unit.hp >= 12 ||
    (unit.defensePool?.defense ?? 0) >= 2 ||
    unit.size === 'largeInfantry' ||
    unit.size === 'big' ||
    unit.size === 'huge';
  const armorPiercing =
    (unit.attackTiles ?? []).some(tile => Boolean(tile.armorPiercing)) ||
    unit.keywords?.some(keyword => /БРОНЕБОЙН/i.test(keyword)) ||
    unit.abilities?.some(ability => /БРОНЕБОЙН/i.test(ability.name));
  const flanker =
    hasAbility(unit, 'АТАКА С ФЛАНГА') ||
    hasAbility(unit, 'ЗАСАДА') ||
    hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА');
  let score = 0;
  if (ranged > melee) {
    if (unitMelee) score += fast ? 1.3 : durable ? 1.0 : 0.6;
    if (unitRanged) score -= 0.35;
    if (flanker) score += 0.5;
  } else if (melee > ranged) {
    if (unitRanged) score += 1.0;
    if (unitMelee && !durable) score -= 0.35;
    if (flanker) score += 0.25;
  } else if (ranged > 0) {
    if (unitMelee && fast) score += 0.5;
    if (unitRanged) score += 0.25;
  }
  if (enemyLeader) {
    if (unitRanged) score += 0.45;
    if (unitMelee && fast) score += 0.55;
    if (armorPiercing) score += 0.25;
  }
  if (enemyBig) {
    score += armorPiercing ? 0.7 : 0.15;
    if (unitRanged) score += 0.2;
  }
  if (enemySupport && (unitMelee || unitRanged)) score += 0.3;
  if (unitSupportValue(unit) >= 2) score += 0.2;
  return Math.max(-1.5, Math.min(1.8, score));
};

const scoreDeployment = (
  state: GameState,
  player: PlayerId,
  unitId: string,
  hex: HexCoord,
  orientation?: number,
): number => {
  const unit = unitById(state, unitId);
  if (!unit) return 0;
  const placed =
    orientation !== undefined ? { ...unit, orientation } : unit;
  const footprint = footprintAt(placed, hex, state.hexsonCenters);
  const onWhirlwind = state.whirlwinds.some(whirlwind =>
    footprint.hexsons.some(
      center => hexKey(center) === hexKey(whirlwind.position),
    ),
  );
  const extraHazards = footprintHazardContacts(state, placed, hex).filter(
    contact => hexKey(contact.hex) !== hexKey(hex),
  ).length;
  const enemyZone = state.deploymentZones.find(zone => zone.player !== player);
  const enemyAnchor = enemyZone && enemyZone.hexsons.length > 0
    ? enemyZone.hexsons.reduce(
        (acc, center) => ({
          q: acc.q + center.q / enemyZone.hexsons.length,
          r: acc.r + center.r / enemyZone.hexsons.length,
        }),
        { q: 0, r: 0 },
      )
    : null;
  const enemyDistance = enemyAnchor
    ? hexDistance(hex, enemyAnchor)
    : nearestEnemyDistance(state, player, hex);
  // Ближний бой не должен отсиживаться в самом дальнем углу, а стрелки
  // и поддержка — наоборот, держатся подальше от линии соперника.
  const distanceWeight =
    unit.canStep === false
      ? 0.9
      : hasRangedAttack(unit)
        ? 1.5
        : hasMeleeAttack(unit)
          ? 0.8
          : 1.2;
  const allies = state.units.filter(
    ally =>
      ally.player === player &&
      ally.deployed &&
      !ally.dead &&
      ally.hp > 0,
  );
  const cohesion = allies.length
    ? -Math.min(...allies.map(ally => hexDistance(ally.position, hex))) * 0.8
    : 0;
  const objective = -nearestObjectiveDistance(state, hex) * (unit.canStep === false ? 1.2 : 0.5);
  const compass = equipmentInvestigateScore(unit);
  const whirlwindDistance = state.whirlwinds.reduce(
    (best, whirlwind) =>
      Math.min(
        best,
        hexsonDistance(
          hexsonOf(whirlwind.position, state.hexsonCenters),
          hexsonOf(hex, state.hexsonCenters),
        ),
      ),
    Number.POSITIVE_INFINITY,
  );
  // Исследователи с >1 кубиком Исследования ставятся ближе к Вихрям,
  // чтобы быстрее начать исследование; центр Вихря всё ещё штрафуется.
  const investigateBias = onWhirlwind || extraHazards ? 0 :
    researchDeployment(state, { ...placed, position: hex, deployed: true, reserve: false });
  const compassBias =
    Number.isFinite(whirlwindDistance) &&
    whirlwindDistance <= 2 &&
    compass > 0
      ? whirlwindDistance === 0
        ? -4
        : compass
      : 0;
  const whirlwindPlan = Math.max(investigateBias, compassBias,
    investigateDiceFor(unit) <= 1 ? researchPosition(state, unit, hex) : 0);
  return (
    (unit.size === 'huge' ? forestObjective(state, { ...placed, position: hex }) : 0) +
    (enemyAnchor && unit.faction === 'castilla' ? openingScreen({ ...placed, position: hex }, allies, enemyAnchor) : 0) +
    (unit.faction === 'castilla' && unit.isLeader
      ? batteryDeployment(state, { ...placed, position: hex, deployed: true, reserve: false }) : 0) +
    enemyDistance * (salvador(unit) || facingBattery(state, unit) ? 0.65 : zealot(unit) ? 0.15 : torres(unit) ? -0.8 : -distanceWeight) - supportFogRisk(state, { ...placed, position: hex }) +
    objective +
    terrainScore(state, hex) +
    (onWhirlwind ? -30 : 0) +
    extraHazards * -5 +
    cohesion +
    whirlwindPlan -
    threatAt(state, player, unit, hex) * 1.1 +
    conduitPositionScore(state, player, unit, hex) +
    healerPositionScore(state, player, unit, hex) +
    equipmentAuraPositionScore(state, player, unit, hex) +
    deploymentCounterScore(state, player, unit)
  );
};

const bestNormalDeploymentScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const zone = state.deploymentZones.find(item => item.player === player);
  if (!zone) return 0;
  const orientations =
    unit.size === 'infantry'
      ? [unit.orientation ?? 0]
      : [0, 1, 2, 3, 4, 5];
  let best = Number.NEGATIVE_INFINITY;
  for (const hex of state.grid) {
    for (const orientation of orientations) {
      if (!fitsInDeploymentZone(state, zone, unit, hex, orientation)) {
        continue;
      }
      best = Math.max(
        best,
        scoreDeployment(state, player, unit.id, hex, orientation),
      );
    }
  }
  return Number.isFinite(best) ? best : 0;
};

/**
 * Выход с фланга/из засады — это не «бесплатная» расстановка: миниатюра
 * теряет текущую Активацию. Поэтому свойство выбирается только если
 * позиция выхода существенно лучше обычной расстановки.
 */
const scoreSpecialDeployment = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  kind: 'flank' | 'ambush',
): number => {
  const entryHexes =
    kind === 'flank'
      ? flankEntryHexes(state, unit)
      : ambushEntryHexes(state, unit);
  if (entryHexes.length === 0) {
    // Пока Страж ещё не выставлен, обычных укрытий на поле может не быть.
    if (kind === 'ambush' && hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА') &&
        state.units.some(u => u.player === player && !u.dead && !u.reserve &&
          !u.deployed && /Великий\s+(Аэнт|Энт)/i.test(u.name))) {
      return bestNormalDeploymentScore(state, player, unit) + 1;
    }
    return -1000;
  }
  const entry = Math.max(
    ...entryHexes.map(hex => positionScore(state, player, unit, hex)),
  );
  const normal = bestNormalDeploymentScore(state, player, unit);
  const melee = (unit.attackTiles ?? []).some(
    tile => tile.kind === 'meleeAttack',
  );
  const ranged = (unit.attackTiles ?? []).some(
    tile => tile.kind === 'rangedAttack',
  );
  const roleBonus =
    (kind === 'flank' ? (melee ? 0.5 : 0) : (ranged ? 0.6 : 0.2)) -
    (unit.isLeader ? 0.8 : 0);
  const delayPenalty = kind === 'flank' ? 2.2 : 1.8;
  const surprise = kind === 'ambush' && enemiesOf(state, player).length
    ? Math.max(0, Math.min(5, ambushPlan(state, unit).best)) : 0;
  const advantage = entry - normal - delayPenalty + roleBonus + surprise;
  if (advantage <= 0.5) return normal - 1;
  return normal + 1.2 + advantage * 0.7;
};

const isHighFlightUnit = (unit: Unit): boolean =>
  hasAbility(unit, 'ВЫСОКИЙ ПОЛЕТ');

/**
 * «Высокий Полёт»: сравнить обычную расстановку с лучшей площадкой,
 * доступной при позднем выставлении в пределах 3 Гексонов от Зоны.
 * Резерв стоит одного Маркера Времени и не должен применяться к Лидеру.
 */
const highFlightReserveScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  const normal = bestNormalDeploymentScore(state, player, unit);
  const anchors = reservePlacementAnchors(state, unit);
  if (anchors.length === 0) return normal - 2;
  const bestLanding = Math.max(
    ...anchors.map(hex => scoreDeployment(state, player, unit.id, hex)),
  );
  const fragile = unit.maxHp <= 3 ? 1 : 0;
  const ranged = hasRangedAttack(unit) ? 0.6 : 0;
  const leaderPenalty = unit.isLeader ? -3 : 0;
  const advantage =
    bestLanding - normal - 0.7 + fragile + ranged + leaderPenalty;
  if (advantage <= 0.3) return normal - 1.2;
  return normal + 1 + Math.min(3, advantage) * 0.4;
};

/** Активация из Резерва: для «Высокого Полёта» учитываем площадку приземления. */
const scoreReserveActivation = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: HexCoord,
  priors?: AgentPriors,
): number => {
  const base = scoreActivation(state, player, unit, priors) - 0.5;
  return isHighFlightUnit(unit)
    ? base + positionScore(state, player, unit, hex) * 0.25
    : base;
};

/** Остаться в небе на этот Ход; после третьего Хода это уже потеря. */
const highFlightSkipScore = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
): number => {
  if (state.turn >= 3) return -1000;
  const anchors = reservePlacementAnchors(state, unit);
  if (anchors.length === 0) return -0.5;
  const bestLanding = Math.max(
    ...anchors.map(hex => scoreDeployment(state, player, unit.id, hex)),
  );
  return scoreActivation(state, player, unit) - 0.5 + bestLanding * 0.25 - 1.6;
};

const optionScore = (optionId: string): number => {
  if (/^(confirm|resolve|unlife|serum)$/i.test(optionId)) return 2;
  if (/^(cancel|skip|decline|death|pass)$/i.test(optionId)) return 0;
  if (optionId === 'evasion') return 1;
  return 1;
};

/**
 * Ценность домена для руки бота: насколько полученная Вера приближает
 * карты, которые реально можно будет разыграть.
 */
const scoreFaithPools = (
  state: GameState,
  player: PlayerId,
  domain: DomainSlug,
  pools: Record<DomainSlug, number>,
  stickyDomain: DomainSlug | null,
): number => {
  let score = stickyDomain === domain ? 0.15 : 0;
  for (const card of state.godHand[player] ?? []) {
    const cost = godCardDomainCost(card);
    const entries = Object.entries(cost) as Array<[DomainSlug, number]>;
    if (entries.length === 0) continue;
    const need = cost[domain] ?? 0;
    if (need <= 0) continue;
    const totalCost = entries.reduce((sum, [, amount]) => sum + amount, 0);
    const affordable = entries.every(
      ([cardDomain, amount]) => (pools[cardDomain] ?? 0) >= amount,
    );
    const progress = Math.min(pools[domain] ?? 0, need) / Math.max(1, need);
    const cardWeight = 1 + Math.min(6, totalCost) * 0.25;
    score += cardWeight * (affordable ? 2.2 : 0.5 + progress * 1.3);
  }
  return score;
};

/**
 * Вера за критический успех должна приближать карты, которые реально
 * лежат в руке бота. Учитываем пул после переноса маркера из fromDomain:
 * иначе бот может вложиться в домен, карт которого у него нет.
 */
const scoreFaithDomainChoice = (
  state: GameState,
  choice: PendingFaithChoice,
  domain: DomainSlug,
): number => {
  if (!choice.domains.includes(domain)) return 0;
  const pools = { ...state.faithByDomain[choice.player] };
  if (domain !== choice.fromDomain) {
    const available = pools[choice.fromDomain] ?? 0;
    const moved = Math.min(choice.amount, available);
    pools[choice.fromDomain] = available - moved;
    pools[domain] = (pools[domain] ?? 0) + moved;
  }
  return scoreFaithPools(
    state,
    choice.player,
    domain,
    pools,
    choice.fromDomain,
  );
};

/** «Печать Истовой Веры»: маркер можно направить в любой домен. */
const scoreSealFaithDomain = (
  state: GameState,
  player: PlayerId,
  domain: DomainSlug,
): number => {
  const pools = { ...state.faithByDomain[player] };
  pools[domain] = (pools[domain] ?? 0) + 1;
  return scoreFaithPools(state, player, domain, pools, null);
};

/**
 * Ценность цели лечения: закрытая нехватка Жизней, важность миниатюры,
 * угроза и будущая польза (Зомби можно поднять, раненого — спасти).
 */
const healTargetScore = (
  state: GameState,
  player: PlayerId,
  target: Unit,
  healer?: Unit,
): number => {
  const missing = Math.max(0, target.maxHp - target.hp);
  if (missing <= 0) return -1;
  const threat = threatAt(state, player, target, target.position);
  let value =
    4 +
    missing * 1.7 +
    quickUnitValue(target) * 0.3 +
    Math.min(2, threat * 0.3);
  if (hasKeyword(target, 'ЗОМБИ') || hasKeyword(target, 'НЕЖИТЬ')) {
    value += 0.8;
  }
  if (hasKeyword(target, 'МАШИНА')) value += 0.5;
  if (target.hp <= 3) value += 1.2;
  if (lifeConduitLevel(target) > 0) value += 0.5;
  if (healer && target.id === healer.id) value -= 0.4;
  return value;
};

const scoreSpecialChoice = (
  state: GameState,
  player: PlayerId,
  optionId: string,
  payload: Record<string, unknown>,
): number => {
  if (optionId === 'skip') return 0;
  if (state.pendingAbilityChoice?.id === 'chainTarget' &&
      state.pendingGodAttack?.cardSlug === 'chain_lightning' &&
      (payload.godChainStep === 1 || payload.godChainStep === 2)) {
    return chainLightningScore(state, player, optionId, payload.godChainStep);
  }
  const category = String(payload.category ?? '');
  const stage = String(payload.stage ?? '');
  if (category === 'mineExplosion') {
    if (optionId !== 'pay') return 0.5;
    const enemyCount = Number(payload.enemyCount ?? 0);
    const allyCount = Number(payload.allyCount ?? 0);
    return 2 + enemyCount * 2 - allyCount * 1.5;
  }
  const unit = unitById(state, String(payload.unitId ?? ''));
  if (stage === 'etherFeastNext' || (unit && category === 'ethermation' &&
      tileFor(state, unit, String(payload.actionId))?.ethermation?.card === 'great_feast')) {
    const target = unitById(state, optionId);
    return target ? greatFeastValue(state, target) : -5;
  }
  if (category === 'itemPlacement') {
    const [q, r] = optionId.split(',').map(Number);
    if (!unit || !Number.isFinite(q) || !Number.isFinite(r)) return 1;
    return 2 + positionScore(state, player, unit, { q: q!, r: r! });
  }
  if (stage === 'moveAllyDestination') {
    const [q, r] = optionId.split(',').map(Number);
    if (!unit || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
    const ally = unitById(state, String(payload.allyId ?? ''));
    return ally ? positionScore(state, player, ally, { q: q!, r: r! }) : 0;
  }
  if (category === 'airdrop') {
    const [q, r] = optionId.split(',').map(Number);
    if (!unit || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
    return airdropLandingScore(state, player, unit, { q: q!, r: r! });
  }
  if (category === 'panicHex') {
    return state.units.filter(
      enemy =>
        enemy.player !== player &&
        enemy.deployed &&
        !enemy.dead && enemy.hp > 0 && !enemy.reserve &&
        unitFootprint(enemy, state.hexsonCenters).hexes.some(hex => hexKey(hex) === optionId),
    ).reduce((sum, enemy) => sum + panicValue(state, enemy), 0);
  }
  if (category === 'whirlwind' || category === 'whirlwindRotation') {
    return 1;
  }
  if (category === 'telekinesis') {
    if (unit && optionId.startsWith('give:')) {
      const ally = unitById(state, optionId.slice(5));
      return ally ? 4 + relayGain(state, unit, ally) : -4;
    }
    return optionId.startsWith('place:') ? 0 : 2;
  }
  if (optionId.startsWith('x:')) {
    const x = Number(optionId.slice(2));
    if (category === 'restore' && unit && Number.isFinite(x)) {
      const missing = Math.max(0, unit.maxHp - unit.hp);
      return 3 + Math.min(missing, x) * 0.8 - Math.max(0, x - missing) * 0.35;
    }
    if (category === 'order' && Number.isFinite(x)) {
      const orderTarget = unitById(
        state,
        String(payload.orderXTargetId ?? ''),
      );
      if (orderTarget) {
        return 5 + orderTarget.points / 40 - Math.max(0, x - orderTarget.hp) * 0.2;
      }
    }
  }
  const target = unitById(state, optionId);
  if (!target) return 1;
  if (category === 'heal') {
    return healTargetScore(state, player, target, unit);
  }
  const action = unit && actionById(unit, String(payload.actionId ?? ''), state.terrain.get(hexKey(unit.position)));
  if (category === 'sacrifice') return sacrificeValue(state, target);
  if (action && (category === 'order' || category === 'reactivate')) return orderValue(state, action, target);
  if (category === 'cleanse') {
    const allowed = action && specialCleanseMarkers(action);
    return 3 + target.stateMarkers.filter(m => !allowed || allowed.includes(m))
      .reduce((sum, m) => sum + markerDangerFor(state, target, m), 0);
  }
  if (category === 'damage') {
    return 3 + Math.max(0, target.maxHp - target.hp) * 0.5;
  }
  if (
    category === 'reactivate' ||
    category === 'moveAlly' ||
    category === 'platform'
  ) {
    return 2 + target.points / 30;
  }
  if (category === 'swap') return 2;
  if (category === 'bane') {
    return (
      4 +
      combatUnitValue(state, target) +
      (target.isLeader ? 1.5 : 0)
    );
  }
  return 1;
};

/** Ценность миниатюры для решения «потратить эфир или сохранить». */
const combatUnitValue = (state: GameState, unit: Unit): number => {
  const carrier = state.scenarioMarkers.some(
    marker => marker.carrierUnitId === unit.id,
  );
  return (
    2 +
    Math.max(0, unit.points ?? 10) / 25 +
    (unit.isLeader ? 1.5 : 0) +
    (carrier ? 2 : 0) +
    unit.hp / Math.max(1, unit.maxHp)
  );
};

/** Выгода ориентации региона: урон врагам минус урон своим. */
const regionOrientationScore = (
  state: GameState,
  orientation: number,
): number => {
  const activation = state.activation;
  if (!activation?.selectedTargetId) return 0;
  const attacker = unitById(state, activation.unitId);
  const primary = unitById(state, activation.selectedTargetId);
  if (!attacker || !primary) return 0;
  const hexes = regionAttackHexesForOrientation(primary, orientation, state.hexsonCenters);
  let value = 0;
  for (const unit of state.units) {
    if (
      unit.id === attacker.id ||
      unit.id === primary.id ||
      unit.dead ||
      unit.hp <= 0 ||
      !unit.deployed ||
      unit.reserve
    ) {
      continue;
    }
    if (
      !footprintTouchesHexes(
        unitFootprint(unit, state.hexsonCenters),
        hexes,
      )
    ) {
      continue;
    }
    const weight = unit.player === attacker.player ? -1.2 : 1;
    value += weight * combatUnitValue(state, unit);
  }
  return value;
};

/** Насколько действие за Веру стоит отменять одноразовой Печатью. */
const faithActionCancelImpact = (state: GameState): number => {
  const pending = state.pendingFaithAction;
  if (!pending) return 0;
  const actor = unitById(state, pending.unitId);
  const tile = actor?.attackTiles.find(item => item.id === pending.actionId);
  const equipment = actor?.equipment?.find(
    item => item.action?.id === pending.actionId,
  );
  const text = [
    pending.actionName,
    tile?.name,
    tile?.description,
    equipment?.name,
    equipment?.effectText,
  ]
    .filter(Boolean)
    .join(' ');
  let impact = 1;
  if (tile?.kind === 'summon' || tile?.summon) impact += 3;
  if (
    tile?.kind === 'meleeAttack' ||
    tile?.kind === 'rangedAttack' ||
    (tile?.damage ?? 0) > 0
  ) {
    impact += 2.5;
  }
  if (/призыв|призвать|выставить|вернуть|воскрес|реактив|дополнительн|активир/i.test(text)) {
    impact += 2.5;
  }
  if (/урон|атак|смерт|убить|уничтож/i.test(text)) impact += 2;
  if (/лечен|восстанов|исцел|жизн/i.test(text)) impact += 1.4;
  if (/перемест|телепорт|контрол|отодвиг|притян/i.test(text)) impact += 1.2;
  if (/карт|вера|домен|кристалл|ресурс|эфир/i.test(text)) impact += 0.5;
  if (pending.timeCost >= 2) impact += 0.5;
  return impact;
};

/** Печать Искоренения: тратить её только на заметный эффект. */
const scoreFaithActionOption = (
  state: GameState,
  player: PlayerId,
  optionId: string,
): number => {
  const impact = faithActionCancelImpact(state);
  if (optionId === 'decline') return impact >= 2.8 ? 0 : 3;
  const bearer = unitById(state, optionId);
  if (!bearer || bearer.player !== player) return Number.NEGATIVE_INFINITY;
  if (impact < 2.8) return 0.2;
  return (
    4.5 +
    impact -
    combatUnitValue(state, bearer) * 0.1
  );
};

/**
 * Сфера Поглощения: отменять негативный эффект только на своём искателе.
 * Если Вихрь задел врага, владельцу сферы выгоднее сохранить предмет.
 */
const scoreAbsorptionOption = (
  state: GameState,
  prompt: AgentPrompt,
  optionId: string,
): number => {
  const targetId =
    typeof prompt.payload?.unitId === 'string'
      ? prompt.payload.unitId
      : null;
  const target = targetId ? unitById(state, targetId) : undefined;
  if (!target) return optionScore(optionId);
  if (optionId === 'decline') {
    return target.player === prompt.player ? 0 : 5;
  }
  if (target.player !== prompt.player) return 0;
  const bearer = unitById(state, optionId);
  if (!bearer) return Number.NEGATIVE_INFINITY;
  return (
    5 +
    combatUnitValue(state, target) * 0.35 -
    combatUnitValue(state, bearer) * 0.08
  );
};

/**
 * Опасность Маркера Состояния в ближайшей Активации. Это не правило, а
 * приоритет бота: «снять Горение» почти всегда важнее, чем сохранить +1
 * кубик защиты от Разгула, а «Замедление» при Разгуле почти бесполезно, так
 * как Бег уже запрещён.
 */
const MARKER_DANGER: Record<StateMarker, number> = {
  burning: 4.2,
  bleeding: 3.8,
  poisoned: 2.4,
  stunned: 2.6,
  panic: 3,
  slowed: 0.7,
  discharged: 0.9,
};

const MARKER_CLEANSE: Partial<Record<StateMarker, string>> = {
  burning: 'frost_potion',
  bleeding: 'healing_potion',
  poisoned: 'antidote',
  stunned: 'clarity_potion',
  slowed: 'warming_potion',
  panic: 'will_potion',
};

const markerDangerFor = (
  state: GameState,
  unit: Unit,
  marker: StateMarker,
): number => {
  const hpFactor =
    unit.hp <= 3
      ? 1.55
      : unit.hp <= Math.ceil(unit.maxHp / 2)
        ? 1.25
        : 1;
  let danger = MARKER_DANGER[marker] * hpFactor;
  if (marker === 'stunned' && unit.timeMarkers <= 1) danger += 0.8;
  if (
    marker === 'panic' &&
    state.scenarioMarkers.some(
      entry =>
        entry.carrierUnitId === unit.id ||
        hexKey(entry.position) === hexKey(unit.position),
    )
  ) {
    danger += 0.8;
  }
  return danger;
};

// Великий Пир снимает первый уже имеющийся маркер даже при активном Разгуле.
export function greatFeastValue(state: GameState, target: Unit) {
  const marker = target.stateMarkers[0];
  return foodBenefit(state, [target]) + (marker ? markerDangerFor(state, target, marker) * 1.5 : 0);
}

const hasMarkerCleanse = (unit: Unit, marker: StateMarker): boolean => {
  const items = (unit.equipment ?? [])
    .filter(item => !item.discarded)
    .map(item => item.slug);
  return (
    items.includes('potion_of_purity') ||
    (MARKER_CLEANSE[marker] !== undefined &&
      items.includes(MARKER_CLEANSE[marker]!))
  );
};

/**
 * Сколько для бота стоит сохранить Разгул до начала своего следующего хода:
 * +1 Кубик Защиты, защита от следующего Маркера, но запрет Бега.
 */
const rampageKeepValue = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  profile: AgentProfile,
): number => {
  const incoming = threatAt(state, player, unit, unit.position);
  let keep = 1.2 + Math.min(1.8, incoming * 0.25);
  if (unit.isLeader) keep += 0.6;
  if (profile === 'defensive') keep += 0.4;
  if (profile === 'aggressive') keep -= 0.15;
  if (
    profile === 'objective' &&
    state.scenarioMarkers.some(
      entry =>
        entry.carrierUnitId === unit.id ||
        hexKey(entry.position) === hexKey(unit.position),
    )
  ) {
    keep += 0.3;
  }
  const nearest = nearestEnemyDistance(state, player, unit.position);
  const wantsRun =
    (unit.attackTiles ?? []).some(tile => tile.kind === 'run') &&
    nearest > unit.movement + 1 && nearest <= (unit.runMovement ?? unit.movement * 2) + 1;
  if (wantsRun) keep -= 0.35;
  return keep;
};

/** Реакция «Разгула»: оставить маркер или потратить статус на его отмену. */
const scoreRampageChoice = (
  state: GameState,
  prompt: AgentPrompt,
  command: AgentCommand,
  profile: AgentProfile,
): number => {
  if (command.type !== 'promptOption') return 0;
  const optionId = command.optionId;
  const entryId =
    typeof prompt.payload?.entryId === 'string'
      ? prompt.payload.entryId
      : null;
  const entry =
    state.pendingRampageCancel?.find(item => item.id === entryId) ??
    state.pendingRampageCancel?.find(item => optionId.endsWith(item.id));
  if (!entry) return 0;
  const unit = unitById(state, entry.unitId);
  if (!unit) return 0;
  const entries = (state.pendingRampageCancel ?? []).filter(
    item => item.unitId === unit.id,
  );
  const danger = markerDangerFor(state, unit, entry.marker);
  const worst = Math.max(
    ...entries.map(item => markerDangerFor(state, unit, item.marker)),
  );
  let keep = rampageKeepValue(state, unit.player, unit, profile);
  let cancelBonus = 0;

  // Окно закрывается после первой отмены: если впереди есть маркер опаснее,
  // выгодно сохранить Разгул и потратить его на худший вариант.
  if (entries.length > 1) {
    if (danger < worst - 0.01) {
      // При отмене первого маркера исчезает возможность отменить следующий.
      if (unit.faction === 'broomgar_horde') return optionId.startsWith('cancel:') ? 0 : 1;
      keep += 0.9 + Math.min(1.5, (worst - danger) * 0.25);
    } else {
      cancelBonus += 0.5;
    }
  }
  if (hasMarkerCleanse(unit, entry.marker)) keep += 1.5;
  if (unit.faction === 'broomgar_horde') {
    // Разгул даёт защиту, но не стоит потерянной активации или гибели.
    const risk = positionRisk(state, unit.player, unit, unit.position);
    if (entry.marker === 'stunned' && !unit.activated) cancelBonus += 2;
    if ((entry.marker === 'burning' && unit.hp <= 2) ||
        (entry.marker === 'poisoned' && unit.hp === 1)) cancelBonus += 4;
    if (risk.attackers >= 2 && unit.hp > 2 && entry.marker !== 'stunned') keep += 1.8;
    if (entry.marker === 'slowed' && !unit.activated && risk.attackers === 0) cancelBonus += 1;
  }

  return optionId.startsWith('cancel:')
    ? danger + cancelBonus
    : keep;
};

const aliveAlliesOf = (state: GameState, player: PlayerId): Unit[] =>
  state.units.filter(
    unit =>
      unit.player === player &&
      unit.deployed &&
      !unit.reserve &&
      !unit.isItem &&
      !unit.dead &&
      unit.hp > 0,
  );

const hasBrugmarKeyword = (unit: Unit): boolean =>
  hasKeyword(unit, 'БРУМГАР');

const hasZurbagKeyword = (unit: Unit): boolean =>
  hasKeyword(unit, 'ЗУРБАГ');

/** Виды урона, от которых защищает Карта Бога. */
const armorGodCardDamageTypes = (
  slug: string,
): DamageType[] | null => {
  if (slug === 'will_of_light') {
    return ['fire', 'cold', 'electric', 'poison'];
  }
  if (slug === 'strengthen_the_armor') return ['physical'];
  return null;
};

/**
 * «Воля Света» и «Укрепить Доспех» полезны только против своего вида
 * урона. Иначе карта тратит Веру и не добавляет ни одного Кубика Защиты.
 */
const armorGodCardPlayScore = (
  state: GameState,
  slug: string,
): number => {
  const types = armorGodCardDamageTypes(slug);
  if (!types) return 2;
  const stage = state.pendingAttackStage;
  if (!stage) return -2;
  const damageType = stage.ctx.action.damageType ?? 'physical';
  if (!types.includes(damageType)) return -10;
  const target = state.units.find(unit => unit.id === stage.targetId);
  if (!target || target.hp <= 0 || target.dead) return -2;
  const attackSuccesses = stage.attackDice.filter(
    die => die.face === 'success' || die.face === 'critical',
  ).length;
  if (attackSuccesses === 0) return 0.5;
  return 4 + Math.min(3, attackSuccesses * 0.8);
};

/** Ожидаемый урон текущей атаки или площадной цели по миниатюрам игрока. */
const incomingCombatDamageFor = (
  state: GameState,
  player: PlayerId,
): number => {
  const stage = state.pendingAttackStage;
  if (stage) {
    const target = state.units.find(unit => unit.id === stage.targetId);
    if (!target || target.player !== player) return 0;
    const successes = stage.attackDice.filter(
      die => die.face === 'success' || die.face === 'critical',
    ).length;
    return successes * Math.max(1, stage.ctx.action.damage ?? 1);
  }
  const area = state.pendingAreaTargets[0];
  if (area) {
    const target = state.units.find(unit => unit.id === area.targetId);
    if (!target || target.player !== player) return 0;
    const successes = area.attackDice.filter(
      die => die.face === 'success' || die.face === 'critical',
    ).length;
    return successes * Math.max(1, area.ctx.action.damage ?? 1);
  }
  return 0;
};

/** Насколько брумгарская Карта Бога полезна именно сейчас. */
const brugmarCardPlayScore = (
  state: GameState,
  player: PlayerId,
  slug: string,
): number => {
  if (slug === 'will_of_light' || slug === 'strengthen_the_armor') {
    return armorGodCardPlayScore(state, slug);
  }
  if (slug === 'lightning') return lightningCardPlayScore(state, player);
  const card = state.godHand[player].find(item => item.slug === slug);
  const support = card && supportCardValue(state, player, card);
  if (support !== undefined) return support > 0 ? support / 4 : -2;
  const allies = aliveAlliesOf(state, player);
  const brugmars = allies.filter(hasBrugmarKeyword);
  const zurbags = allies.filter(hasZurbagKeyword);
  if (slug === 'feast_of_zurbags') {
    if (zurbags.length === 0) return -2;
    const benefit = foodBenefit(state, zurbags);
    return benefit > 0 ? 2 + benefit * 0.4 : -2;
  }
  if (slug === 'feast') {
    const targets = brugmars.filter(
      unit => !unit.statuses.includes('rampage') &&
        (!preserveHunger(state, unit) || unit.stateMarkers.includes('stunned')),
    );
    if (targets.length === 0) return -2;
    const best = Math.max(
      ...targets.map(unit => {
        const missing = Math.min(2, unit.maxHp - unit.hp);
        return (
          missing * 0.35 +
          unit.stateMarkers.length * 0.35 +
          (unit.isLeader ? 0.4 : 0) +
          Math.min(1.5, threatAt(state, player, unit, unit.position) * 0.2)
        );
      }),
    );
    return 2 + best;
  }
  if (slug === 'belly_emptying') {
    const movers = brugmars.filter(
      unit =>
        (unit.size === 'infantry' || unit.size === 'largeInfantry') &&
        unit.canStep !== false,
    );
    if (movers.length === 0) return -2;
    const hungry = movers.filter(
      unit => !unit.statuses.includes('hunger'),
    ).length;
    return 2 + Math.min(2.5, movers.length * 0.35) + hungry * 0.2;
  }
  if (slug === 'vargat_gift') {
    const hungry = brugmars.filter(
      unit =>
        unit.statuses.includes('hunger') &&
        (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack'),
    );
    if (hungry.length === 0) return -2;
    const attacks = hungry
      .map(unit => bestEnemyAttackScore(state, player, unit))
      .filter(Number.isFinite);
    if (attacks.length === 0) return -2;
    return 2 + Math.min(3, Math.max(...attacks) * 0.5);
  }
  if (slug === 'hungry_twin') {
    const hungry = brugmars.filter(unit => unit.statuses.includes('hunger'));
    if (hungry.length === 0) return -2;
    const canReach = hungry.some(unit =>
      enemiesOf(state, player).some(
        enemy => unitDistance(unit, enemy, state.hexsonCenters) <= 3,
      ),
    );
    return canReach ? 2 + Math.min(2, hungry.length * 0.5) : -2;
  }
  if (slug === 'interference') {
    const stage = state.pendingAttackStage;
    if (!stage) return -1;
    const successes = stage.attackDice.filter(
      die =>
        die.type === 'attack' &&
        (die.face === 'success' || die.face === 'critical'),
    ).length;
    if (successes === 0) return -2;
    return 1 + Math.min(4, successes * 0.6);
  }
  if (slug === 'providence') {
    // +3 к своему Броску Инициативы: полезно только в начале Хода.
    return state.phase === 'startOfTurn' || state.phase === 'drawGodCard'
      ? 2.4
      : 0.5;
  }
  if (slug === 'word_of_war') {
    // Карта усиливает ВСЕ миниатюры, включая вражеские: играем, только
    // если свой перевес по атакам больше.
    const attackWeight = (units: Unit[]) =>
      units.reduce((sum, unit) => {
        const hasMelee = (unit.attackTiles ?? []).some(
          tile => tile.kind === 'meleeAttack',
        );
        const hasRanged = (unit.attackTiles ?? []).some(
          tile => tile.kind === 'rangedAttack',
        );
        return sum + (hasMelee ? 2 : 0) + (hasRanged ? 1 : 0);
      }, 0);
    const net =
      attackWeight(aliveAlliesOf(state, player)) -
      attackWeight(enemiesOf(state, player));
    return 1 + Math.max(-0.9, Math.min(1.8, net * 0.12));
  }
  if (slug === 'spoilage') {
    // Карточное преимущество: сброс карты из руки врага.
    return 1.6;
  }
  if (slug === 'return') {
    const recoverable = state.units.filter(
      unit =>
        unit.player === player &&
        unit.dead &&
        unit.diedTurn === state.turn &&
        unit.size === 'infantry' &&
        !unit.transformed &&
        unit.keywords?.some(keyword => /Живой/i.test(keyword)),
    );
    if (recoverable.length === 0) return -2;
    return (
      2.5 +
      Math.min(2, Math.max(...recoverable.map(quickUnitValue)) * 0.1)
    );
  }
  if (slug === 'flaming_earth') {
    const move = state.lastMove;
    if (!move || move.hexes <= 0) return -2;
    const target = state.units.find(unit => unit.id === move.unitId);
    if (!target) return -2;
    const defense =
      (target.defensePool?.defense ?? 0) + (target.defenseBonus ?? 0);
    const expected = Math.max(
      0.2,
      move.hexes * (1 - Math.min(0.7, defense * 0.2)),
    );
    return 1 + Math.min(2.5, expected * 0.35);
  }
  if (slug === 'agility') {
    const threat = incomingCombatDamageFor(state, player);
    return threat >= 3 ? 2.6 : 0.6;
  }
  if (slug === 'champion_of_death') {
    // Носитель умирает в конце Активации: только как последний шанс.
    const desperate = aliveAlliesOf(state, player).some(
      unit => unit.hp <= 3,
    );
    return desperate ? 2.2 : 0.4;
  }
  if (slug === 'shield_of_fire' || slug === 'punishment') {
    const stage = state.pendingAttackStage;
    if (!stage) return -2;
    const successes = stage.attackDice.filter(
      die => die.face === 'success' || die.face === 'critical',
    ).length;
    if (successes === 0) return 0.5;
    if (slug === 'shield_of_fire') return 2 + Math.min(3, successes * 0.5);
    const target = state.units.find(unit => unit.id === stage.targetId);
    const expected = incomingCombatDamageFor(state, player);
    return target && expected >= target.hp ? 3.2 : 1.2 + successes * 0.2;
  }
  if (slug === 'flesh_into_light' || slug === 'shield_of_faith') {
    const threat = incomingCombatDamageFor(state, player);
    return threat >= 3 ? 2.8 : 0.7;
  }
  return 2;
};

/**
 * «Молния» — прежде всего инструмент лишения Активации через Оглушение.
 * Один урон почти не меняет бой, а потерянный Маркер Времени у дорогой
 * стрелковой миниатюры — меняет. Поэтому цель выбирается по ценности
 * Оглушения, а не по остатку Жизней.
 */
const lightningTargetScore = (
  state: GameState,
  player: PlayerId,
  target: Unit,
): number => {
  if (
    target.player === player ||
    target.dead ||
    target.hp <= 0 ||
    !target.deployed ||
    target.reserve
  ) {
    return -2;
  }
  if (
    state.scenario === 'wildHunt' &&
    target.player !== player &&
    target.scenarioRole === 'huntTarget'
  ) {
    return -2;
  }
  const alreadyStunned = target.stateMarkers.includes('stunned');
  const stunPossible =
    !target.isItem &&
    target.size !== 'huge' &&
    !alreadyStunned &&
    !(state.scenario === 'wildHunt' && target.scenarioRole === 'huntTarget');
  const techniqueChance =
    target.technique === true || hasAbility(target, 'ТЕХНИКА')
      ? 0.55
      : 1;
  const stunValue = stunPossible
    ? (3 +
        quickUnitValue(target) * 0.6 +
        unitSupportValue(target) * 0.3 +
        (target.isLeader ? 1.2 : 0) +
        (isRangedUnit(target) ? 1.2 : 0) +
        enemyFocusValue(state, target) * 0.25) *
      techniqueChance
    : 0;
  const defense =
    (target.defensePool?.defense ?? 0) + (target.defenseBonus ?? 0);
  const expectedDamage = Math.max(0.5, 1 - defense * 0.3);
  const killBonus =
    expectedDamage >= target.hp
      ? Math.min(3, Math.max(0, target.points ?? 10) * 0.12)
      : 0;
  const damageValue = expectedDamage + killBonus;
  if (!stunPossible) {
    // Если Оглушение уже висит или невозможно, карта почти всегда хуже
    // пропуска окна: остаётся только слабый урон.
    return target.isItem || target.size === 'huge'
      ? -1
      : damageValue - 0.6;
  }
  return stunValue + damageValue;
};

const lightningCardPlayScore = (
  state: GameState,
  player: PlayerId,
): number => {
  const enemies = enemiesOf(state, player);
  if (enemies.length === 0) return -2;
  const best = Math.max(
    ...enemies.map(target => lightningTargetScore(state, player, target)),
  );
  // Пропуск окна оценивается в 1. Играем только если Оглушение реально
  // снимает с поля важное действие, а не тратит Веру на 1 урон по слабой цели.
  return best >= 7 ? 1 + Math.min(4, best * 0.4) : 0.3;
};

const scoreGodCardTarget = (
  state: GameState,
  prompt: AgentPrompt,
  targetId: string,
): number => {
  if (prompt.payload?.pendingSlug === 'chain_lightning') {
    return chainLightningScore(state, prompt.player, targetId, 0);
  }
  const target = unitById(state, targetId);
  if (!target) return 0;
  const slug =
    typeof prompt.payload?.pendingSlug === 'string'
      ? prompt.payload.pendingSlug
      : null;
  const spell = slug && cardTargetValue(state, prompt.player, slug, target);
  if (typeof spell === 'number') return spell;
  if (slug && ['healing', 'recovery', 'inspiration', 'accuracy', 'acceleration'].includes(slug)) {
    const benefit = supportTargetValue(state, slug, target);
    return benefit > 0 ? 2 + benefit : -2;
  }
  if (slug === 'lightning') {
    return lightningTargetScore(state, prompt.player, target);
  }
  if (slug === 'will_of_light' || slug === 'strengthen_the_armor') {
    const stage = state.pendingAttackStage;
    if (!stage) return 0;
    if (target.id !== stage.targetId) return -5;
    const types = armorGodCardDamageTypes(slug) ?? [];
    const damageType = stage.ctx.action.damageType ?? 'physical';
    return types.includes(damageType) ? 6 : -5;
  }
  const missing = Math.max(0, target.maxHp - target.hp);
  if (slug === 'vargat_gift' || slug === 'hungry_twin') {
    if (!target.statuses.includes('hunger')) return -5;
    if (slug === 'hungry_twin' && !hasBrugmarKeyword(target)) return -5;
    const attack = bestEnemyAttackScore(state, target.player, target);
    return (
      2 +
      1.5 +
      (Number.isFinite(attack) ? Math.max(0, attack * 0.3) : 0) +
      (target.isLeader ? 0.2 : 0)
    );
  }
  if (slug === 'feast') {
    if (!hasBrugmarKeyword(target) || target.statuses.includes('rampage')) {
      return -5;
    }
    const markerRisk = target.stateMarkers.reduce(
      (best, marker) => Math.max(best, markerDangerFor(state, target, marker)),
      0,
    );
    return (
      2 +
      Math.min(2, missing) * 0.4 +
      markerRisk * 0.35 - (preserveHunger(state, target) ? 3 : 0) +
      (target.isLeader ? 0.5 : 0)
    );
  }
  return 2 + (target.hp <= 3 ? 1 : 0);
};

/** «Пир»: перенос одного Маркера на союзника — оценка риска и пользы. */
const scoreFeastTransfer = (
  state: GameState,
  optionId: string,
): number => {
  if (optionId === 'skip') return 1;
  const separator = optionId.indexOf(':');
  if (separator <= 0) return 0;
  const marker = optionId.slice(0, separator) as StateMarker;
  const allyId = optionId.slice(separator + 1);
  const pending = state.pendingFeast;
  if (!pending) return 0;
  const source = unitById(state, pending.sourceUnitId);
  const ally = unitById(state, allyId);
  if (!source || !ally) return 0;
  if (
    !pending.markers.includes(marker) ||
    !pending.allies.some(item => item.id === allyId)
  ) {
    return 0;
  }
  const danger = markerDangerFor(state, source, marker);
  const sourceValue = combatUnitValue(state, source);
  const allyValue = combatUnitValue(state, ally);
  const risk =
    allyValue * 0.25 +
    (ally.isLeader ? 1.2 : 0) +
    (ally.stateMarkers.includes(marker) ? 3 : 0);
  return 1 + danger * 0.8 + (sourceValue - allyValue) * 0.15 - risk;
};

/** «Опустошение Брюха»: необязательное смещение на 1 Гекс. */
const scoreBellyEmptying = (
  state: GameState,
  optionId: string,
): number => {
  const pending = state.pendingBellyEmptying;
  if (!pending) return 0;
  const unit = unitById(state, pending.unitId);
  if (!unit) return 0;
  const skipHex = unit.position;
  const skip = positionScore(state, unit.player, unit, skipHex) + 0.3;
  if (optionId === 'skip') return skip;
  const [q, r] = optionId.split(',').map(Number);
  if (!Number.isFinite(q) || !Number.isFinite(r)) return 0;
  const hex = { q: q!, r: r! };
  const moved = { ...unit, position: hex };
  const engaged = enemiesOf(state, unit.player).some(enemy =>
    unitsAdjacent(unit, enemy, state.hexsonCenters),
  );
  const adjacentAfter = enemiesOf(state, unit.player).some(enemy =>
    unitsAdjacent(moved, enemy, state.hexsonCenters),
  );
  return (
    positionScore(state, unit.player, unit, hex) +
    (adjacentAfter ? 0.8 : 0) -
    (engaged ? 1.2 : 0)
  );
};

// Сохраняем один кристалл под наиболее вероятное следующее решающее
// столкновение. Несколько альтернатив одного бойца не складываются.
const futureNeeds = new WeakMap<GameState, Partial<Record<PlayerId, number>>>();
function futureNeed(state: GameState, player: PlayerId) {
  let memo = futureNeeds.get(state);
  if (!memo) futureNeeds.set(state, memo = {});
  if (memo[player] !== undefined) return memo[player]!;
  const live = state.units.filter(u => u.deployed && !u.reserve && !u.underground &&
    !u.dead && u.hp > 0 && !u.isItem && !u.stateMarkers.includes('stunned'));
  const protectedUnits = live.filter(u => u.player === player && (u.isLeader ||
    state.scenarioMarkers.some(m => m.carrierUnitId === u.id)));
  const enemies = live.filter(u => u.player !== player);
  let need = 0;
  for (const unit of live) {
    if (unit.activated || unit.id === state.activation?.unitId ||
        unit.id === state.pendingAttackStage?.attackerId) continue;
    if (unit.player !== player) {
      for (const ally of protectedUnits) {
        const { kill } = forecast(replyLaw(state, unit, ally), ally.hp);
        if (kill > 0) need = Math.max(need, Math.min(1.6, kill * 3));
      }
    } else {
      for (const tile of availableAttacks(state, unit).tiles) {
        if (tile.reaction) continue;
        for (const foe of enemies) {
          if (foe.id === state.pendingAttackStage?.targetId) continue;
          const { kill } = forecast(attackLaw(state, unit, foe, tile), foe.hp);
          need = Math.max(need, kill * (1 - kill) * (foe.isLeader ? 5 : 3));
        }
      }
    }
  }
  memo[player] = need;
  return need;
}

const crystalSpendCost = (
  state: GameState,
  player: PlayerId,
  count: number,
): number => {
  const available = state.crystals[player] ?? 0;
  const decisiveDefense = state.pendingAttackStage?.phase === 'defenderDefenseReroll' ||
    !!state.pendingAreaTargets?.length;
  const reserve = available > count ? 0 : decisiveDefense ? 0.8 :
    Math.max(state.turn === MAX_TURNS ? 0 : 0.6, futureNeed(state, player));
  const late = state.turn >= MAX_TURNS ? 0.55 : state.turn === MAX_TURNS - 1 ? 0.85 : 1;
  const foe = player === 'player1' ? 'player2' : 'player1';
  const stock = (p: PlayerId, spent: number) => ({ ...state.stats[p],
    crystals: state.crystals[p] - spent, faithMarkers: state.faithMarkers[p],
    faithEtherMarkers: state.faithMarkers[p] + state.crystals[p] - spent });
  const vp = SCENARIOS[state.scenario].vp;
  const enemy = stock(foe, 0);
  const margin = (own: typeof enemy) => vp(own, enemy) - vp(enemy, own);
  const lost = Math.max(0, margin(stock(player, 0)) - margin(stock(player, count)));
  const hand = state.godHand[player].some(card => {
    const need = Object.entries(godCardDomainCost(card)).reduce((n, [domain, cost]) =>
      n + Math.max(0, cost - (state.faithByDomain[player][domain as DomainSlug] ?? 0)), 0);
    return need > available - count && need <= available;
  });
  return (0.45 + count * 1.05 + reserve + (hand ? 0.6 : 0)) * late +
    lost * (state.turn === MAX_TURNS ? 3 : state.turn === MAX_TURNS - 1 ? 1 : 0.2);
};

const resolveStagedWithDice = (
  state: GameState,
  attackDice: DieResult[],
  defenseDice: DieResult[],
) => {
  const stage = state.pendingAttackStage;
  if (!stage) return null;
  return resolveAttack(
    {
      ...stage.staged.ctx,
      attackDiceReady: true,
      initialAttackDice: attackDice,
      defenseDiceReady: true,
      initialDefenseDice: defenseDice,
    },
    stage.staged.targetName,
  );
};

// Известные кубики остаются как выпали. Перебираем исходы только выбранных
// кубиков и ещё не брошенной защиты. Готовые пулы в resolveAttack не используют ГСЧ.
const successes = (type: DieResult['type'], normal: number, critical: number): DieResult[] =>
  Array.from({ length: normal + critical }, (_, i) => ({
    type, id: 'preview-' + type + i, face: i < normal ? 'success' : 'critical',
  }));

// Для поддержки учитываем одну доступную атаку союзника с текущей позиции.
// Выбираем его до броска, чтобы не суммировать взаимоисключающие продолжения.
const supportShots = new WeakMap<GameState, readonly number[]>();
function supportShot(state: GameState, target: Unit) {
  const cached = supportShots.get(state);
  if (cached) return cached;
  const stage = state.pendingAttackStage!;
  const attacker = unitById(state, stage.attackerId);
  let best = miss, value = 0;
  for (const ally of state.units) {
    if (ally.player !== attacker?.player || ally.player === target.player || ally.id === attacker.id ||
        ally.id === state.activation?.unitId || ally.activated || !ally.deployed || ally.dead ||
        ally.hp <= 0 || ally.reserve || ally.underground || ally.isItem || ally.stateMarkers.includes('stunned')) continue;
    for (const tile of availableAttacks(state, ally).tiles) {
      if (tile.reaction) continue;
      const law = attackLaw(state, ally, target, tile);
      const hit = forecast(law, target.hp);
      if (hit.dealt > value) { best = law; value = hit.dealt; }
    }
  }
  supportShots.set(state, best);
  return best;
}

const crystalForecasts = new WeakMap<GameState, Map<string, { kill: number; combined: number }>>();
const killAfterReroll = (state: GameState, target: Unit, ids: string[]) => {
  const stage = state.pendingAttackStage!;
  const ctx = stage.staged.ctx;
  const attacking = stage.phase === 'attackerReroll';
  const chosen = (attacking ? stage.attackDice : stage.defenseDice ?? []).filter(d => ids.includes(d.id));
  const key = chosen.map(d => d.type).sort().join('/') || 'keep';
  let cache = crystalForecasts.get(state);
  if (!cache) crystalForecasts.set(state, cache = new Map());
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const count = (type: DieResult['type']) => chosen.filter(d => d.type === type).length;
  const shield = previewDefensePool(ctx);
  const blocks = ctx.noDefense ? pool('defense', 0) : attacking
    ? shield.evasion ? pool('agility', shield.agility) : pool('defense', shield.defense, shield.agility)
    : pool(shield.evasion ? 'agility' : 'defense', chosen.length);
  const kept = attacking ? [] : (stage.defenseDice ?? []).filter(d => !ids.includes(d.id));
  let chance = 0, combined = 0;
  const support = attacking ? supportShot(state, target) : miss;
  for (const red of pool('attack', count('attack'))) {
    const crits = red.critical + stage.attackDice.filter(d => d.type === 'attack' && d.face === 'critical').length;
    for (const extra of pool('attack', attacking && ctx.cleave ? crits : 0)) {
      for (const black of pool('mastery', count('mastery'))) {
        const attack = [...stage.attackDice.filter(d => !ids.includes(d.id)),
          ...successes('attack', red.normal + extra.normal, red.critical + extra.critical),
          ...successes('mastery', black.normal, 0)];
        for (const block of blocks) {
          const defense = [...kept, ...successes(shield.evasion ? 'agility' : 'defense', block.normal, block.critical)];
          const result = resolveStagedWithDice(state, attack, defense);
          if (!result) continue;
          const weight = red.p * extra.p * black.p * block.p;
          const hp = target.hp - result.damageToDefender;
          if (hp <= 0) chance += weight;
          combined += weight * (hp <= 0 ? 1 : forecast(support, hp).kill);
        }
      }
    }
  }
  const prediction = { kill: chance, combined };
  cache.set(key, prediction);
  return prediction;
};

const scoreCombatReroll = (state: GameState, player: PlayerId, ids: string[]) => {
  const stage = state.pendingAttackStage!;
  const attacking = stage.phase === 'attackerReroll';
  const target = unitById(state, stage.targetId);
  if (!target || (!attacking && stage.staged.ctx.noDefense)) return -Infinity;
  const dice = attacking ? stage.attackDice : stage.defenseDice ?? [];
  const selected = dice.filter(d => ids.includes(d.id));
  const evade = !attacking && previewDefensePool(stage.staged.ctx).evasion;
  if (selected.length !== ids.length || selected.some(d => d.face !== 'blank' ||
    (attacking ? d.type !== 'attack' && d.type !== 'mastery' :
      d.type !== (evade ? 'agility' : 'defense')))) return -Infinity;
  const before = killAfterReroll(state, target, []);
  const after = killAfterReroll(state, target, ids);
  const gain = attacking ? after.kill - before.kill : before.kill - after.kill;
  // Засчитываем только дополнительный шанс добивания, с дисконтом за ответ врага.
  const assist = attacking ? Math.max(0, after.combined - before.combined - gain) : 0;
  if (gain < 1e-8 && assist < 1e-8) return -1;
  const value = combatUnitValue(state, target) + 4 +
    (state.turn >= MAX_TURNS - 1 ? casualtySwing(state, target) : 0);
  const cost = crystalSpendCost(state, player, ids.length);
  // При реальной угрозе добивания не резервируем последний кристалл дважды.
  // Потеря ПО и оплата карт по-прежнему входят в стоимость.
  const discount = attacking && state.crystals[player] === 1 && gain >= 0.15 &&
    futureNeed(state, player) < 0.8 &&
    (target.isLeader || !target.activated || state.turn === MAX_TURNS) ? 0.55 : 0;
  return 2 + (gain + assist * (target.activated ? 0.65 : 0.45)) * value - cost + discount;
};

const actionDieSuccessChance = (type: DieResult['type']): number =>
  type === 'attack' ? 4 / 6 : type === 'defense' ? 3 / 6 : 2 / 6;

const actionRollSuccesses = (dice: DieResult[]): number =>
  dice.filter(die => die.face === 'success' || die.face === 'critical').length;

const actionRollMetric = (
  state: GameState,
  pending: NonNullable<GameState['pendingActionRoll']>,
  successes: number,
): number => {
  const resolution = pending.resolution;
  if (!resolution) return Math.min(1, successes) * 4;
  const target = unitById(state, resolution.targetId);
  if (!target) return successes;
  if (resolution.kind === 'specialHeal') {
    const missing = Math.max(0, target.maxHp - target.hp);
    return Math.min(successes, missing) * 2.5;
  }
  const hp = Math.max(0, target.hp);
  const damage = Math.min(successes, hp) * 1.5;
  const kill = successes >= hp ? combatUnitValue(state, target) + 2 : 0;
  return damage + kill;
};

const scoreActionReroll = (
  state: GameState,
  player: PlayerId,
  optionId: string,
): number => {
  const pending = state.pendingActionRoll;
  if (!pending) return -1;
  const unit = unitById(state, pending.unitId);
  if (!unit || unit.player !== player) return -Infinity;
  const [, source, idsRaw] = optionId.split(':');
  const ids = (idsRaw ?? '').split(',').filter(Boolean);
  const current = actionRollSuccesses(pending.dice);
  let selected: DieResult[];
  let cost = 0;
  if (source === 'fate') {
    const attackDice = pending.dice.filter(die => die.type === 'attack');
    if (attackDice.length === 0) return -1;
    selected =
      ids.length > 0
        ? attackDice.filter(die => ids.includes(die.id))
        : attackDice;
    if (ids.length > 0 && selected.length !== ids.length) return -1;
    cost = 1.2;
  } else {
    if (source !== 'agility' && source !== 'ether') return -1;
    if (ids.length === 0) return -1;
    if (source === 'agility' && pending.agilityUsed) return -1;
    if (source === 'ether' && pending.crystalUsed) return -1;
    selected = pending.dice.filter(die => ids.includes(die.id));
    if (selected.length !== ids.length) return -1;
    if (source === 'ether') {
      const available = state.crystals[player] ?? 0;
      if (available < selected.length) return -Infinity;
      cost = crystalSpendCost(state, player, selected.length);
    }
  }
  // Оцениваем целые исходы, чтобы учесть порог добивания и предел лечения.
  const kept = current - actionRollSuccesses(selected);
  let chances = [1];
  for (const die of selected) {
    const chance = actionDieSuccessChance(die.type);
    const next = Array<number>(chances.length + 1).fill(0);
    chances.forEach((p, count) => {
      next[count] += p * (1 - chance);
      next[count + 1] += p * chance;
    });
    chances = next;
  }
  const gain = chances.reduce((sum, p, count) =>
    sum + p * actionRollMetric(state, pending, kept + count), 0) -
    actionRollMetric(state, pending, current);
  if (gain <= 0) return 0;
  return 3 + gain - cost;
};

const scoreCrystalSpend = (
  state: GameState,
  player: PlayerId,
  optionId: string,
): number => {
  if (!optionId.startsWith('spendCrystal:')) return -1;
  const ids = optionId
    .slice('spendCrystal:'.length)
    .split(',')
    .filter(Boolean);
  if (ids.length === 0) return -1;
  const stage = state.pendingAttackStage;
  if (!stage) return -1;
  if ((state.crystals[player] ?? 0) < ids.length) return -Infinity;
  if (stage.phase === 'attackerReroll') {
    const attacker = state.units.find(unit => unit.id === stage.attackerId);
    if (attacker?.player !== player) return -Infinity;
    return scoreCombatReroll(state, player, ids);
  }
  if (stage.phase === 'defenderDefenseReroll') {
    const defender = state.units.find(unit => unit.id === stage.targetId);
    if (defender?.player !== player) return -Infinity;
    return scoreCombatReroll(state, player, ids);
  }
  return -1;
};

const scoreSealSacrifice = (
  state: GameState,
  player: PlayerId,
  optionId: string,
): number => {
  const stage = state.pendingAttackStage;
  if (!stage || stage.phase !== 'comparison') return -1;
  const target = state.units.find(unit => unit.id === stage.targetId);
  if (!target || target.player !== player) return -Infinity;
  if (optionId === 'sealSacrifice:none') return 2.5;
  const sealId = optionId.slice('sealSacrifice:'.length);
  const seal = state.units.find(unit => unit.id === sealId);
  if (!seal) return -Infinity;
  const result = resolveStagedWithDice(
    state,
    stage.attackDice,
    stage.defenseDice ?? [],
  );
  if (!result || result.damageToDefender < target.hp) return -1;
  const targetValue = combatUnitValue(state, target);
  const sealValue = combatUnitValue(state, seal);
  if (targetValue <= sealValue) return -1;
  return 3 + targetValue - sealValue;
};

/**
 * «Проводник Жизни»: выбирает не просто передачу, а лучшего получателя
 * и безопасное количество.
 *
 *  - gain — источник отдаёт полученное лечение: важно закрыть нехватку
 *    Жизней у ценного союзника и не оставить источник на грани смерти;
 *  - loss — источник перекладывает потерю на союзника: важно, чтобы
 *    союзник пережил урон, а источник не потерял важную миниатюру.
 */
const scoreLifeConduitChoice = (
  state: GameState,
  prompt: AgentPrompt,
  optionId: string,
  player: PlayerId,
): number => {
  if (optionId === 'cancel') return 0.15;
  const sourceId =
    typeof prompt.payload?.unitId === 'string'
      ? prompt.payload.unitId
      : '';
  const source = unitById(state, sourceId);
  if (!source) return -1;
  const separator = optionId.lastIndexOf(':');
  if (separator <= 0) return -1;
  const ally = unitById(state, optionId.slice(0, separator));
  const amount = Number(optionId.slice(separator + 1));
  if (!ally || !Number.isInteger(amount) || amount < 1) return -1;
  if (ally.player !== player) return -1;
  const kind = prompt.payload?.kind === 'loss' ? 'loss' : 'gain';
  const missing = Math.max(0, ally.maxHp - ally.hp);
  const sourceMissing = Math.max(0, source.maxHp - source.hp);
  const sourceThreat = threatAt(state, player, source, source.position);
  const allyThreat = threatAt(state, player, ally, ally.position);
  const allyValue =
    combatUnitValue(state, ally) + unitSupportValue(ally);
  const sourceValue =
    combatUnitValue(state, source) + unitSupportValue(source);

  if (kind === 'gain') {
    const actual = Math.min(amount, missing, Math.max(0, source.hp - 1));
    if (actual <= 0) return -1;
    const sourceAfter = source.hp - actual;
    let score = actual * (0.5 + allyValue * 0.09);
    if (ally.hp + actual >= ally.maxHp) score += 0.7;
    if (allyThreat > 0) score += actual * 0.25;
    if (sourceAfter <= 2) {
      score -= sourceThreat > 0 ? 4 : 1.2;
    } else if (sourceAfter <= 3 && sourceThreat > 0) {
      score -= 1.5;
    }
    return score;
  }

  const actual = Math.min(amount, sourceMissing);
  if (actual <= 0) return -1;
  const allyAfter = ally.hp - actual;
  let score = actual * (0.45 + sourceValue * 0.1);
  if (source.hp + actual >= source.maxHp) score += 0.5;
  score -= actual * allyValue * 0.12;
  if (allyAfter <= 0) {
    score -= 10 + allyValue;
  } else if (allyAfter <= 2) {
    score -= allyThreat > 0 ? 4 : 1.5;
  } else if (allyThreat > 0) {
    score -= actual * 0.25;
  }
  return score;
};

/** «Проводник Смерти»: добивание, ценность цели и «Любимица Терновника». */
const scoreDeathConduitChoice = (
  state: GameState,
  prompt: AgentPrompt,
  optionId: string,
  player: PlayerId,
): number => {
  if (optionId === 'cancel') return 0.2;
  const sourceId =
    typeof prompt.payload?.sourceUnitId === 'string'
      ? prompt.payload.sourceUnitId
      : '';
  const source = unitById(state, sourceId);
  const victim = unitById(state, optionId);
  const level = Number(
    prompt.payload?.level ?? (source ? deathConduitLevel(source) : 0),
  );
  if (
    !source ||
    !victim ||
    victim.player === player ||
    victim.hp <= 0 ||
    victim.dead ||
    victim.damageImmunities?.includes('physical')
  ) {
    return -1;
  }
  const value =
    combatUnitValue(state, victim) + unitSupportValue(victim);
  const kill = level >= victim.hp;
  let score = 0.6 + value * 0.22;
  if (kill) {
    score +=
      3.2 +
      (victim.isLeader ? 1.2 : 0) +
      (victim.hp >= victim.maxHp ? 0.4 : 0);
  } else {
    if (victim.hp - level <= 2) score += 0.7;
    if (victim.isLeader) score += 0.7;
  }
  const patron = state.units.some(
    ally =>
      ally.player === player &&
      ally.deployed &&
      !ally.dead &&
      ally.hp > 0 &&
      hasAbility(ally, 'ЛЮБИМИЦА ТЕРНОВНИКА') &&
      unitDistance(ally, victim, state.hexsonCenters) <= 1,
  );
  if (patron) score += 0.8 + level * 0.6;
  return score;
};

const scoreCommandBase = (
  state: GameState,
  prompt: AgentPrompt,
  command: AgentCommand,
  priors?: AgentPriors,
  profile: AgentProfile = 'balanced',
): number => {
  const player = prompt.player;
  const activation = state.activation;
  switch (command.type) {
    case 'beginActivation': {
      const unit = unitById(state, command.unitId);
      const order = assaultOrder(state, player);
      const lead = order?.hit.actor.id === command.unitId ? order.weight : 0;
      const surprise = unit ? Math.min(6, ambushFollowUp(state, unit)?.value ?? 0) : 0;
      return unit ? surprise + lead - ambushReactionReserve(state, unit) + scoreActivation(state, player, unit, priors) +
        Math.min(12, officerPlan(state, unit).value * 1.5) : 0;
    }
    case 'activateFromReserve': {
      const unit = unitById(state, command.unitId);
      return unit
        ? scoreReserveActivation(state, player, unit, command.hex, priors)
        : 0;
    }
    case 'skipReserveDeployment': {
      const unit = unitById(state, command.unitId);
      return unit && isHighFlightUnit(unit)
        ? highFlightSkipScore(state, player, unit)
        : -1000;
    }
    case 'deployUnit': {
      const unit = unitById(state, command.unitId);
      const formation = unit ? formationValue(state, { ...unit, position: command.hex,
        deployed: true, reserve: false, orientation: command.orientation ?? unit.orientation }) : 0;
      return formation + scoreDeployment(
        state,
        player,
        command.unitId,
        command.hex,
        command.orientation,
      );
    }
    case 'discardEquipment':
      return 0;
    case 'deployToReserve': {
      const unit = unitById(state, command.unitId);
      return unit && isHighFlightUnit(unit)
        ? highFlightReserveScore(state, player, unit)
        : -2;
    }
    case 'deployToFlank': {
      const unit = unitById(state, command.unitId);
      return unit
        ? scoreSpecialDeployment(state, player, unit, 'flank') +
            deploymentCounterScore(state, player, unit)
        : 0.5;
    }
    case 'deployToAmbush': {
      const unit = unitById(state, command.unitId);
      return unit
        ? scoreSpecialDeployment(state, player, unit, 'ambush') +
            deploymentCounterScore(state, player, unit)
        : 0.5;
    }
    case 'finishDeployment':
      return 1;
    case 'selectAction': {
      const unit = activation
        ? unitById(state, activation.unitId)
        : undefined;
      if (!unit) return 0;
      const order = assaultOrder(state, player);
      const assigned = order?.hit.actor.id === unit.id &&
        (order.hit.move?.id ?? order.hit.tileId) === command.actionId;
      const ambush = ambushFollowUp(state, unit);
      const tile = tileFor(state, unit, command.actionId);
      const reposition = activation?.usage.attackUsed && forestFighter(unit) && tile?.kind === 'step';
      return (reposition ? 2 : 0) + scoreAction(state, player, unit, command.actionId) + (assigned ? order.weight : 0) +
        (ambush?.action === command.actionId ? Math.min(4, ambush.value) : 0);
    }
    case 'move': {
      const unit = activation
        ? unitById(state, activation.unitId)
        : undefined;
      if (!unit) return 0;
      const move = activation?.selectedActionId ? tileFor(state, unit, activation.selectedActionId) : undefined;
      const follow = move?.kind === 'rush' ? rushAt(state, unit, move, command.to) : 0;
      const strike = ambushFollowUp(state, unit);
      if (move && (unit.ambushEnteredTurn === state.turn - 1 || forestFighter(unit)) && command.path) {
        const risk = ambushTerrainRisk(state, unit, command.path, move.kind) +
          freeAttackRisk(state, unit, command.path, move.kind);
        if (risk >= unit.hp) return -1000;
      }
      const escape = move && command.path && activation?.usage.attackUsed && forestFighter(unit)
        ? regroup(state, unit, { ...unit, position: command.to }, command.path, move.kind) -
          regroup(state, unit, unit, [unit.position], move.kind) : 0;
      if (isAent(unit) && command.path?.some(h => crossesFlame(state, unit, h)) &&
          !crossesFlame(state, unit, unit.position)) return -1000;
      const risk = move && command.path ? freeAttackRisk(state, unit, command.path, move.kind) : 0;
      const exposure = risk * (unit.isLeader ? 1.7 : 1) + (risk >= unit.hp * 0.75 ? 6 : 0);
      const research = state.turn === 1 && move?.kind === 'step'
        ? openingResearch(state, { ...unit, position: command.to }, unit.timeMarkers - move.timeCost, false) : 0;
      return research * 2 + escape - exposure + (strike?.to === hexKey(command.to) ? Math.min(5, strike.value) : 0) +
        positionScore(state, player, unit, command.to) + (move?.kind === 'leap' ? 0 : pathRiskScore(state, unit, command.path)) +
        formationValue(state, { ...unit, position: command.to }) + (follow > 0 ? 5 + follow * 2 : 0);
    }
    case 'rotateUnit': {
      const unit = unitById(state, command.unitId);
      return unit && command.orientation !== undefined
        ? scoreRotation(state, player, unit, command.orientation)
        : -0.5;
    }
    case 'selectAttackTarget':
      return activation
        ? scoreTarget(
            state,
            activation.unitId,
            command.targetId,
            priors,
          )
        : 0;
    case 'rotateRegionAttack':
      return regionOrientationScore(state, command.orientation);
    case 'confirmRegionAttack': {
      const orientation = state.activation?.regionOrientation;
      return (
        1 +
        (orientation !== undefined
          ? regionOrientationScore(state, orientation)
          : 0)
      );
    }
    case 'confirmAttack':
      return scoreConfirmAttack(state, command);
    case 'finishActivation':
      return 0;
    case 'advancePhase':
    case 'rollInitiative':
    case 'endTurn':
    case 'startWhirlwindMovement':
    case 'rollWhirlwindMovement':
      return 1;
    case 'selectWhirlwind':
      return 1;
    case 'rotateWhirlwind':
      return 0.5;
    case 'promptOption': {
      if (prompt.payload?.purpose === 'investigateWhirlwind') {
        const ether = state.whirlwinds.find(w => w.id === command.optionId)?.etherCrystals;
        return ether ? (state.scenario === 'godsHearUs' ? 6 / ether : Math.min(6, ether)) : -10;
      }
      if (prompt.kind === 'ambushEntry') {
        const unit = unitById(state, String(prompt.payload?.unitId));
        const enter = unit && ambushPlan(state, unit).enter;
        return command.optionId === (enter ? 'open' : 'wait') ? 10 : -10;
      }
      if (prompt.kind === 'abilityChoice' && state.pendingAbilityChoice?.id === 'ambushDestination') {
        const unit = unitById(state, state.pendingAbilityChoice.unitId);
        const choice = unit && ambushReaction(state, unit);
        return command.optionId === (choice?.id ?? 'cancelAmbush') ? 10 : -10;
      }
      if (prompt.kind === 'abilityChoice' && state.pendingAbilityChoice?.id === 'foodTargets') {
        const owner = unitById(state, state.pendingAbilityChoice.unitId);
        if (!owner || !state.pendingAbilityChoice.options.some(o => o.id === command.optionId)) return -100;
        const ids = JSON.parse(command.optionId) as string[];
        return foodBenefit(state, state.units.filter(u => ids.includes(u.id)));
      }
      if (prompt.kind === 'abilityChoice' && state.pendingAbilityChoice?.id === 'thornTarget') {
        const target = unitById(state, command.optionId);
        return target ? thornValue(state, target) : -1;
      }
      if (prompt.kind === 'abilityChoice' && state.pendingAbilityChoice?.id === 'advance') {
        // «Наступление» необязательно: бот по умолчанию наступает,
        // как и раньше, но выбор остаётся за игроком.
        return command.optionId === 'advance' ? 5 : 1;
      }
      if (prompt.kind === 'areaTarget') {
        if (command.optionId === 'continue') return 2;
        const roll = areaRollGain(state, player, command.optionId);
        if (!roll || roll.saved <= 0) return -1;
        const value = combatUnitValue(state, roll.target);
        return 2 + roll.saved * (roll.target.isLeader ? 2 : 1.2) + roll.survival * (value + 4)
          - (roll.cost ? crystalSpendCost(state, player, roll.cost) : 0);
      }
      if (prompt.kind === 'actionRoll') {
        if (command.optionId === 'continue') return 2;
        if (command.optionId.startsWith('actionReroll:')) {
          return scoreActionReroll(state, player, command.optionId);
        }
        if (command.optionId.startsWith('healMarker:')) {
          const pending = state.pendingActionRoll;
          if (!pending || pending.resolution?.kind !== 'specialHeal') {
            return -1;
          }
          const target = unitById(state, pending.resolution.targetId);
          if (!target) return -1;
          const marker = command.optionId.slice('healMarker:'.length) as StateMarker;
          const criticals = pending.dice.filter(
            die => die.face === 'critical',
          ).length;
          const used = pending.healMarkersUsed?.length ?? 0;
          if (!target.stateMarkers.includes(marker) || used >= criticals) {
            return -1;
          }
          const missing = Math.max(0, target.maxHp - target.hp);
          return 3 + MARKER_DANGER[marker] * 2 - (missing > 0 ? 2.5 : 0);
        }
        return 1;
      }
      if (prompt.kind === 'externalDamage') {
        const pending = state.pendingExternalDamage;
        if (!pending) return 1;
        if (command.optionId === 'applyDamage') return 1;
        if (!command.optionId.startsWith('applySeal:')) return 0;
        const sealId = command.optionId.slice('applySeal:'.length);
        const target = unitById(state, pending.targetId);
        const seal = unitById(state, sealId);
        if (!target || !seal) return -Infinity;
        if (pending.amount < target.hp) return 0.5;
        const targetValue = combatUnitValue(state, target);
        const sealValue = combatUnitValue(state, seal);
        return targetValue > sealValue ? 3 + targetValue - sealValue : 0;
      }
      if (
        prompt.kind === 'abilityChoice' &&
        prompt.payload?.specialPayload &&
        typeof prompt.payload.specialPayload === 'object'
      ) {
        return scoreSpecialChoice(
          state,
          player,
          command.optionId,
          {
            ...(prompt.payload.specialPayload as Record<string, unknown>),
            unitId: prompt.payload.unitId,
          },
        );
      }
      if (prompt.kind === 'officer' && state.pendingOfficerActivation) {
        const ask = state.pendingOfficerActivation;
        const officer = unitById(state, ask.unitId);
        if (ask.sild) {
          if (command.optionId === 'confirm') return 10;
          if (ask.selectedIds.length || !command.optionId.startsWith('unit:')) return -1;
          const ally = unitById(state, command.optionId.slice(5));
          if (!ally) return -1;
          const enemies = state.units.filter(e => e.player !== player && !e.dead && !e.isItem && e.hp > 0 && e.deployed && !e.reserve);
          return Math.max(-1, ...ally.attackTiles.filter(t => t.kind === 'meleeAttack' && !t.reaction)
            .map(t => {
              const gap = Math.min(...enemies.map(e => unitDistance(ally, e, state.hexsonCenters))) - t.range;
              return gap <= ally.movement ? 15 + (t.damage ?? 0) - Math.max(0, gap) : -1;
            }));
        }
        const wanted = officer ? officerPlan(state, officer).ids : [];
        const pick = wanted.find(id => !ask.selectedIds.includes(id) && ask.candidates.some(c => c.id === id));
        if (ask.selectedIds.length < 2 && pick && command.optionId === 'unit:' + pick) return 20;
        return command.optionId === 'confirm' ? 10 : -1;
      }
      if (prompt.kind === 'smokeCharge') {
        const [q, r] = command.optionId.split(',').map(Number);
        if (Number.isFinite(q) && Number.isFinite(r)) {
          return smokeValue(state, player, { q: q!, r: r! }, state.pendingSmokeCharge?.attackerId ?? '');
        }
        return 1;
      }
      if (prompt.kind === 'etherealCopyAttack') {
        const targetId =
          typeof prompt.payload?.targetId === 'string'
            ? prompt.payload.targetId
            : null;
        const target = targetId ? unitById(state, targetId) : null;
        if (!target) return 1;
        return command.optionId === 'evasion'
          ? target.defensePool.agility + (target.defenseAgilityBonus ?? 0)
          : target.defensePool.defense +
              target.defenseBonus +
              (target.defenseAgilityBonus ?? 0);
      }
      if (prompt.kind === 'faithAction') {
        return scoreFaithActionOption(state, player, command.optionId);
      }
      if (prompt.kind === 'sealFaith') {
        return scoreSealFaithDomain(
          state,
          player,
          command.optionId as DomainSlug,
        );
      }
      if (prompt.kind === 'selection') {
        const purpose = prompt.payload?.purpose;
        if (purpose === 'denialTarget') {
          if (command.optionId === 'cancelDenial') return 0.2;
          const entry = state.godStack.find(
            item => item.id === command.optionId,
          );
          if (!entry) return 0;
          const domain =
            (prompt.payload?.denialDomain as DomainSlug | undefined) ??
            'noktiis';
          const cost = godCardCost(entry.card);
          if (cost > (state.faithByDomain[player][domain] ?? 0)) return -5;
          return (
            2 +
            Math.min(3, cost * 0.25) +
            (entry.player !== player ? 0.6 : 0)
          );
        }
        if (
          purpose === 'equipmentChoice' &&
          typeof prompt.payload?.unitId === 'string' &&
          typeof prompt.payload?.kind === 'string'
        ) {
          const bearer = unitById(state, prompt.payload.unitId);
          if (!bearer) return Number.NEGATIVE_INFINITY;
          if (prompt.payload.kind === 'portalStone') {
            const partner = unitById(state, command.optionId);
            return partner
              ? portalPartnerScore(state, bearer, partner)
              : Number.NEGATIVE_INFINITY;
          }
          if (prompt.payload.kind === 'wildForce') {
            return wildForceOptionScore(state, bearer, command.optionId);
          }
          if (prompt.payload.kind === 'stasisPendant') {
            return stasisWhirlwindScore(state, bearer, command.optionId);
          }
        }
        if (purpose === 'ethereal' && prompt.payload?.stage === 'absorption') {
          return scoreAbsorptionOption(state, prompt, command.optionId);
        }
        if (purpose === 'faithChoice') {
          const choiceId =
            typeof prompt.payload?.choiceId === 'string'
              ? prompt.payload.choiceId
              : null;
          const choice = choiceId
            ? state.pendingFaithChoices.find(item => item.id === choiceId)
            : undefined;
          if (choice) {
            return scoreFaithDomainChoice(
              state,
              choice,
              command.optionId as DomainSlug,
            );
          }
        }
        if (purpose === 'attackTarget' && activation) {
          return scoreTarget(
            state,
            activation.unitId,
            command.optionId,
            priors,
          );
        }
        if (purpose === 'moveDestination' && activation) {
          const unit = unitById(state, activation.unitId);
          const [q, r] = command.optionId.split(',').map(Number);
          if (
            unit &&
            Number.isFinite(q) &&
            Number.isFinite(r)
          ) {
            const to = { q: q!, r: r! };
            // Одинаковая оценка маршрута в меню и при прямом выборе клетки.
            const path = agentMovePath(state, to);
            return path ? scoreCommandBase(state, prompt, { type: 'move', to, path }, priors, profile) : -1000;
          }
        }
        if (
          (purpose === 'flankEntry' || purpose === 'ambushEntry') &&
          typeof prompt.payload?.unitId === 'string'
        ) {
          const unit = unitById(state, prompt.payload.unitId);
          const [q, r] = command.optionId.split(',').map(Number);
          if (unit && Number.isFinite(q) && Number.isFinite(r)) {
            const position = positionScore(state, player, unit, { q: q!, r: r! });
            if (purpose === 'ambushEntry') {
              const score = ambushPlan(state, unit).scores.get(command.optionId) ?? -100;
              return score * 3 + Math.max(-2, Math.min(2, position * 0.12));
            }
            return position + 0.2;
          }
        }
      }
      if (prompt.kind === 'initiativeChoice') {
        if (command.optionId === 'confirm') {
          const selected = Array.isArray(prompt.payload?.selected)
            ? (prompt.payload.selected as number[]).length
            : 0;
          return selected >= 3 ? 4 : 0;
        }
        const dice = prompt.payload?.dice;
        const index = Number(command.optionId.split(':')[1]);
        if (Array.isArray(dice) && typeof dice[index] === 'object') {
          const face = (dice[index] as { face?: string }).face;
          return face === 'critical' ? 3 : face === 'success' ? 2 : 0;
        }
        return 0;
      }
      if (prompt.kind === 'attackStage') {
        const stage = state.pendingAttackStage;
        if (command.optionId.startsWith('spendCrystal')) {
          return scoreCrystalSpend(state, player, command.optionId);
        }
        if (command.optionId.startsWith('sealSacrifice:')) {
          return scoreSealSacrifice(state, player, command.optionId);
        }
        if (
          stage?.phase === 'comparison' &&
          stage.ctx.kind === 'melee' &&
          !stage.ctx.defenseCriticalStrategy
        ) {
          const attackCriticals = stage.attackDice.filter(
            die => die.type === 'attack' && die.face === 'critical',
          ).length;
          const preferred =
            attackCriticals > 0
              ? 'defenseCritical:cancelCritical'
              : 'defenseCritical:counter';
          if (command.optionId === preferred) return 3;
          if (command.optionId.startsWith('defenseCritical:')) return 2.5;
          if (command.optionId === 'continue') return 1;
        }
        if (command.optionId === 'continue') return 2;
        if (command.optionId === 'skipAgility') return 0;
        return 1;
      }
      if (prompt.kind === 'setupAttacker') {
        return command.optionId === player ? 2 : 1;
      }
      if (prompt.kind === 'setupZone') return 0;
      if (prompt.kind === 'godCard') {
        const pending = typeof prompt.payload?.pendingSlug === 'string';
        const stage = prompt.payload?.stage;
        if (pending && stage === 'chooseTarget') {
          if (command.optionId.startsWith('target:')) {
            return scoreGodCardTarget(
              state,
              prompt,
              command.optionId.slice('target:'.length),
            );
          }
          return command.optionId === 'cancelGodCard' ? 0.5 : 0;
        }
        if (pending) {
          if (command.optionId === 'confirmGodCard') return 3;
          if (command.optionId === 'cancelGodCard') return 0.5;
          return command.optionId === 'pass' ? 1 : 0;
        }
        if (command.optionId.startsWith('card:')) {
          const slug = command.optionId.slice('card:'.length);
          return cardPlanScore(state, player, slug, brugmarCardPlayScore(state, player, slug));
        }
        return command.optionId === 'pass' ? 1 : 0;
      }
      if (prompt.kind === 'takeItem') {
        return scoreTakeItemChoice(state, prompt, command);
      }
      if (prompt.kind === 'feast') {
        return scoreFeastTransfer(state, command.optionId);
      }
      if (prompt.kind === 'bellyEmptying') {
        return scoreBellyEmptying(state, command.optionId);
      }
      if (prompt.kind === 'potion') {
        if (command.optionId.startsWith('marker:')) {
          const unit = unitById(
            state,
            String(prompt.payload?.unitId ?? ''),
          );
          const marker = command.optionId.slice('marker:'.length) as StateMarker;
          return unit ? 2 + markerDangerFor(state, unit, marker) : 1;
        }
        if (command.optionId === 'confirm') return 3;
        if (command.optionId === 'cancel') return 0;
        return 1;
      }
      if (prompt.kind === 'rampageCancel') {
        return scoreRampageChoice(state, prompt, command, profile);
      }
      if (prompt.kind === 'lifeConduit') {
        return scoreLifeConduitChoice(
          state,
          prompt,
          command.optionId,
          player,
        );
      }
      if (prompt.kind === 'deathConduit') {
        return scoreDeathConduitChoice(
          state,
          prompt,
          command.optionId,
          player,
        );
      }
      return optionScore(command.optionId);
    }
    default:
      return 0;
  }
};

/**
 * Эвристическая политика: оценивает легальные команды по приблизительной
 * выгоде (урон, убийство, ПО, позиция, укрытия и опасный ландшафт).
 */
export const createHeuristicPolicy = (
  seed: number,
  priors?: AgentPriors,
  difficulty: AgentDifficulty = 'normal',
  profile: AgentProfile = 'balanced',
  positions?: PositionOptions,
): AgentPolicy => {
  const random = createSeededRandom(seed);
  return ({ state, prompt, commands }: AgentPolicyInput): AgentDecision | null => {
    if (commands.length === 0) return null;
    const plan = strategicPlanFor(state, prompt.player);
    const scored = commands.map(command => {
      const base = scoreCommandBase(state, prompt, command, priors, profile);
      const strategy = strategicCommandBonus(plan, state, prompt, command);
      const squad = factionTactics(state, prompt, command) + squadOrders(state, prompt, command);
      const future = lookaheadBonus(state, prompt, command, difficulty, profile) +
        profileBonus(prompt, command, profile);
      const initial = base + strategy + squad + future + random() * 0.001;
      return { command, base, strategy, squad, future, initial, score: initial };
    });
    if (difficulty === 'hard') refinePositionChoices(state, prompt, plan, scored, positions);
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0]!;
    const explain = (item: typeof best) => {
      const parts: [string, number][] = [
        ['базовая оценка', best.base - item.base],
        ['стратегия', best.strategy - item.strategy],
        ['командная тактика', best.squad - item.squad],
        ['прогноз и профиль', best.future - item.future],
        ['позиция', best.score - best.initial - (item.score - item.initial)],
      ];
      const [reason, delta] = parts.sort((a,b) => b[1] - a[1])[0]!;
      if (best.score - item.score < 0.001 && delta < 0.001) return 'Равноценные варианты, выбор по seed';
      return 'Отставание ' + (best.score - item.score).toFixed(2) +
        '. Главная разница — ' + reason + ' (' + delta.toFixed(2) + ')';
    };
    return {
      promptId: prompt.id,
      command: best.command,
      score: best.score,
      rationale: `Эвристика: ${describeCommand(best.command)} (оценка ${best.score.toFixed(1)}; план: ${describeStrategicPlan(plan)}).`,
      alternatives: scored.slice(1, 4).map(item => ({
        command: item.command,
        score: item.score,
        reason: explain(item),
      })),
    };
  };
};
