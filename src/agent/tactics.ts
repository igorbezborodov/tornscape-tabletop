import { canSeeInState, type GameState } from '../store/gameStore';
import { attackDistance, unitDistance } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { hasAbility, hasKeyword } from '../lib/abilities';
import { scoreMatch } from '../lib/scenarios';
import { isCoverTerrain } from '../types/game';
import type { PlayerId, Unit } from '../types/game';

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

const other = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

export type EnemyProfile = {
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
    unit => unit.player !== player && alive(unit),
  );
  const ranged = enemies.filter(unit =>
    (unit.attackTiles ?? []).some(tile => tile.kind === 'rangedAttack'),
  );
  const melee = enemies.filter(unit =>
    (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack'),
  );
  return {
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
export const threatAt = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: { q: number; r: number },
): number => {
  const hypothetical = { ...unit, position: hex };
  const terrain = state.terrain.get(hexKey(hex));
  const covered = Boolean(terrain && isCoverTerrain(terrain.type));
  const enemies = state.units.filter(
    candidate => candidate.player !== player && alive(candidate),
  );
  let threat = 0;
  for (const enemy of enemies) {
    for (const tile of enemy.attackTiles ?? []) {
      if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') continue;
      // Реакцию может заявить только ещё не активированная Миниатюра.
      if (enemy.activated && tile.reaction) continue;
      // Уже активированная Миниатюра не сможет снова выстрелить в этом
      // Ходу; исключение — «Штурмовые» атаки, пригодные для Свободных
      // Атак. Иначе бот продолжает бояться уже отстрелявшегося Стреломета.
      // Обычную Ближнюю Атаку оставляем: она ещё может сработать как
      // Свободная при провокации.
      if (
        enemy.activated &&
        tile.kind === 'rangedAttack' &&
        !tile.assault
      ) {
        continue;
      }
      const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      const distance = attackDistance(enemy, hypothetical, state.hexsonCenters, kind);
      if (!canSeeInState(state, enemy, hypothetical).visible) continue;
      const expected =
        (tile.damage ?? 1) *
        Math.max(
          0.35,
          ((tile.pool?.attack ?? 0) + (tile.pool?.mastery ?? 0) + 1) / 2 -
            (hypothetical.defensePool?.defense ?? 0) * 0.25,
        );
      if (distance <= tile.range) {
        threat += expected * (covered ? 0.55 : 1);
      } else if (kind === 'melee') {
        const charge = (enemy.runMovement ?? enemy.movement ?? 0) + tile.range;
        if (distance <= charge) threat += expected * (covered ? 0.3 : 0.5);
      }
    }
  }
  return threat;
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
  const remainingTurns = Math.max(0, 6 - state.turn + 1);
  const enemy = enemyProfileFor(state, player);
  const ownLeader = state.units.some(
    unit => unit.player === player && unit.isLeader && alive(unit),
  );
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
  const projectedVp =
    ownVp +
    remainingTurns * (mode === 'pressure' ? 1.4 : mode === 'objective' ? 1.1 : 0.6) +
    (ownLeader ? 1 : -2) -
    (enemy.maxRangedRange > 0 ? 0.5 : 0);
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
