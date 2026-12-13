import type { GameState } from '../store/gameStore';
import { actionsFor, checkActionLegality } from '../lib/actions';
import { hexKey } from '../lib/hex';
import { unitDistance } from '../lib/footprint';
import { activationBudget, enemyThreat, expectedDamageOf } from './sequence';
import { hasAbility, hasKeyword } from '../lib/abilities';
import { scoreMatch } from '../lib/scenarios';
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
    unit => unit.player !== player && !unit.isItem && alive(unit),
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
export const positionRisk = (
  state: GameState,
  player: PlayerId,
  unit: Unit,
  hex: { q: number; r: number },
) => {
  const hypothetical = { ...unit, position: hex };
  let threat = 0;
  let attackers = 0;
  for (const enemy of state.units) {
    if (enemy.player !== player && alive(enemy)) {
      const damage = enemyThreat(state, enemy, hypothetical);
      threat += damage;
      if (damage > 0 && !enemy.activated) attackers++;
    }
  }
  return { threat, attackers };
};

export const threatAt = (
  ...args: Parameters<typeof positionRisk>
): number => positionRisk(...args).threat;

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

/** Общая цель для отряда со стрелками. Учитываем только ещё доступные действия. */
type FirePlan = {
  target: Unit;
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

const availableAttacks = (state: GameState, unit: Unit) => {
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
  return { actor, tiles };
};

const firePlans = new WeakMap<GameState, Map<PlayerId, FirePlan | null>>();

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
  let interceptor: Unit | undefined;
  let protectedShooter: Unit | undefined;
  let urgency = 0;
  for (const ally of allies.filter(hasShot)) {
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
  let bestScore = -Infinity;
  for (const target of fighters) {
    if (target.player === player) continue;
    const contributors = new Set<string>();
    const shooters = new Set<string>();
    let damage = 0;
    for (const { actor, tiles } of ready) {
      let hit = 0;
      for (const tile of tiles) {
        const value = expectedDamageOf(state, actor, target, tile);
        if (value > 0 && tile.kind === 'rangedAttack') shooters.add(actor.id);
        hit = Math.max(hit, value);
      }
      if (hit <= 0) continue;
      contributors.add(actor.id);
      damage += hit;
    }
    const lethal = damage >= target.hp;
    const shooter = hasShot(target);
    const carrier = state.scenarioMarkers.some(marker => marker.carrierUnitId === target.id);
    const score =
      (lethal ? 8 : 0) + Math.min(1, damage / target.hp) * 4 +
      (interceptor === target ? urgency : 0) +
      (damage > 0 ? 3 : 0) + (shooter ? 3 : 0) + (target.isLeader ? 2 : 0) + (carrier ? 4 : 0) +
      (target.activated ? 0 : 1) + (1 - target.hp / target.maxHp) * 2 +
      Math.min(2, target.points / 80);
    if (score > bestScore || (score === bestScore && best && target.id < best.target.id)) {
      bestScore = score;
      best = { target, damage, contributors, shooters, lethal, interceptor, protectedShooter, guard };
    }
  }
  plans.set(player, best);
  return best;
};

type Strike = { actor: Unit; target: Unit; damage: number; tileId: string };
type Combination = {
  first: Strike;
  reply?: Pick<Strike, 'actor' | 'target' | 'damage'>;
  next?: Strike;
  value: number;
  /** Выигрыш относительно другого первого бойца или другой цели в текущей активации. */
  advantage: number;
};

const groupOf = (unit: Unit) => unit.temporaryActivationGroupId ?? unit.linkGroupId ??
  unit.coActivationGroupId ?? (unit.compositeGroupId ? `composite:${unit.compositeGroupId}` : null);

const strikeValue = (target: Unit, damage: number, hp = target.hp) =>
  Math.min(hp, damage) + (damage >= hp ? 5 + Math.min(3, target.points / 50) +
    Number(target.isLeader) + Number(!target.activated) : 0);

/** Две разные активации. Для каждого начала ищем худший ответ с лучшим
 * доступным продолжением. После реального действия расчёт строится заново. */
const searchCombination = (state: GameState, player: PlayerId): Combination | null => {
  const fighters = state.units.filter(unit => alive(unit) && !unit.isItem);
  const allies = fighters.filter(unit => unit.player === player);
  const ready = allies.filter(unit => !unit.activated);
  if (ready.length < 2) return null;
  const enemies = fighters.filter(unit => unit.player !== player);
  const attacks: Strike[] = [];
  for (const unit of ready) {
    const { actor, tiles } = availableAttacks(state, unit);
    for (const target of enemies) {
      let best: Strike | undefined;
      for (const tile of tiles) {
        const damage = expectedDamageOf(state, actor, target, tile);
        if (damage > (best?.damage ?? 0)) best = { actor: unit, target, damage, tileId: tile.id };
      }
      if (best) attacks.push(best);
    }
  }
  if (new Set(attacks.map(hit => hit.actor.id)).size < 2) return null;
  const consecutive = state.cardEffects.some(effect => effect.cardSlug === 'reconnaissance' &&
    effect.trigger === 'activationEnd' && effect.player === other(player));
  const replies = enemies.filter(enemy => !enemy.activated && !consecutive).flatMap(enemy => {
    const { tiles } = availableAttacks(state, enemy);
    const actor = { ...enemy, attackTiles: tiles };
    return allies.map(target => ({
      actor: enemy, target, damage: enemyThreat(state, actor, target),
    })).filter(hit => hit.damage > 0);
  });
  const openings = new Map<Unit, Combination>();
  for (const first of attacks) {
    if (state.activation && first.actor.id !== state.activation.unitId) continue;
    const group = groupOf(first.actor);
    if (state.pendingActivationGroupId && group !== state.pendingActivationGroupId) continue;
    const grouped = group && ready.some(ally => ally !== first.actor && groupOf(ally) === group);
    const remaining = first.target.hp - first.damage;
    // Достаточно двух лучших продолжений от разных бойцов: за один ответ
    // противник может выбить только одного из них.
    const choices = new Map<Unit, { hit: Strike; score: number }>();
    for (const hit of attacks) {
      if (hit.actor === first.actor || (grouped && groupOf(hit.actor) !== group)) continue;
      const hp = hit.target === first.target ? remaining : hit.target.hp;
      if (hp <= 0) continue;
      const score = strikeValue(hit.target, hit.damage, hp);
      if (score > (choices.get(hit.actor)?.score ?? 0)) choices.set(hit.actor, { hit, score });
    }
    const [main, backup] = [...choices.values()].sort((a, b) => b.score - a.score);
    const opening = strikeValue(first.target, first.damage);
    const line: Combination = {
      first, next: main?.hit, value: opening + 0.8 * (main?.score ?? 0), advantage: 0,
    };
    for (const reply of grouped ? [] : replies) {
      if (reply.actor === first.target && remaining <= 0) continue;
      const lost = reply.damage >= reply.target.hp;
      const next = lost && reply.target === main?.hit.actor ? backup : main;
      const value = opening + 0.8 * (next?.score ?? 0) -
        strikeValue(reply.target, reply.damage) + Number(lost && reply.target === first.actor);
      if (value < line.value) {
        line.value = value;
        line.reply = reply;
        line.next = next?.hit;
      }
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
