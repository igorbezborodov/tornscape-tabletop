/**
 * Многотуровый стратегический план бота.
 *
 * План строится поверх `battlePlanFor`: он смотрит на текущий счёт, материал,
 * оставшиеся ходы и цели сценария и раскладывает их на горизонт до трёх ходов.
 * Отдельные решения (движение, атака, Активация, Действие) получают бонус за
 * продвижение к целям плана, а не только за немедленную выгоду.
 */
import { scoreForecast } from './scoreForecast';
import { rearSupport } from './support';
import { scoreMatch } from '../lib/scenarios';
import { hexDistance } from '../lib/hex';
import type { GameState } from '../store/gameStore';
import type { AgentCommand, AgentPrompt } from './types';
import { battlePlanFor, threatAt, unitSupportValue } from './tactics';
import type { HexCoord, PlayerId, Unit } from '../types/game';

export type StrategicFocus = 'attrition' | 'objectives' | 'survival';

export type StrategicTurn = {
  turn: number;
  focus: StrategicFocus;
  targetPriority: 'leader' | 'objective' | 'attrition';
  /** Куда двигаться, чтобы выполнить цель хода. */
  objectiveHexes: HexCoord[];
  /** Кого выгодно убить в первую очередь. */
  keyEnemyIds: string[];
  /** Кого важно сохранить. */
  protectUnitIds: string[];
  expectedVpDelta: number;
};

export type StrategicPlan = {
  player: PlayerId;
  horizon: number;
  current: StrategicTurn;
  turns: StrategicTurn[];
  vpLead: number;
  materialLead: number;
  ownLeaderAlive: boolean;
  enemyLeaderAlive: boolean;
};

const alive = (unit: Unit): boolean =>
  !unit.dead && unit.hp > 0 && unit.deployed && !unit.reserve;

const other = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

const unitMaterial = (unit: Unit): number =>
  unit.points * Math.max(0.2, unit.hp / Math.max(1, unit.maxHp));

const nearestDistance = (from: HexCoord, to: HexCoord[]): number =>
  to.length === 0
    ? 0
    : Math.min(...to.map(hex => hexDistance(from, hex)));

const uniqueHexes = (hexes: HexCoord[]): HexCoord[] => {
  const seen = new Set<string>();
  return hexes.filter(hex => {
    const key = `${hex.q},${hex.r}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const focusFor = (
  mode: ReturnType<typeof battlePlanFor>['mode'],
  vpLead: number,
  remainingTurns: number,
  objectiveCount: number,
): StrategicFocus => {
  if (mode === 'defend' || (remainingTurns <= 2 && vpLead > 1)) {
    return 'survival';
  }
  if (objectiveCount > 0 && (mode === 'objective' || vpLead <= 0)) {
    return 'objectives';
  }
  return 'attrition';
};

/** Строит многотуровый план для указанного игрока. */
export const strategicPlanFor = (
  state: GameState,
  player: PlayerId,
): StrategicPlan => {
  const base = battlePlanFor(state, player);
  const score = scoreMatch(state.scenario, state.stats);
  const opponent = other(player);
  const own = state.units.filter(unit => unit.player === player && alive(unit));
  const enemies = state.units.filter(
    unit => unit.player !== player && alive(unit),
  );
  const ownMaterial = own.reduce((sum, unit) => sum + unitMaterial(unit), 0);
  const enemyMaterial = enemies.reduce(
    (sum, unit) => sum + unitMaterial(unit),
    0,
  );
  const forecast = scoreForecast(state);
  const vpLead = forecast.next[player] - forecast.next[opponent];
  const materialLead = ownMaterial - enemyMaterial;
  const markers = state.scenarioMarkers.filter(
    marker => marker.kind !== 'lindwurmTail',
  );
  const targetObjectives = uniqueHexes(
    markers
      .filter(marker => marker.owner !== player)
      .map(marker => marker.position),
  );
  const ownObjectives = uniqueHexes(
    markers
      .filter(marker => marker.owner === player)
      .map(marker => marker.position),
  );
  const fallbackObjectives =
    targetObjectives.length > 0
      ? targetObjectives
      : ownObjectives.length > 0
        ? ownObjectives
        : enemies.map(unit => unit.position);
  const markerCarriers = new Set(
    state.scenarioMarkers
      .map(marker => marker.carrierUnitId)
      .filter((id): id is string => Boolean(id)),
  );
  const keyEnemies = [...enemies]
    .map(unit => ({
      unit,
      value:
        (unit.isLeader ? 4 : 0) +
        Math.max(0, unit.points ?? 0) / 20 +
        (unit.hp * 2 <= unit.maxHp ? 0.8 : 0) +
        (markerCarriers.has(unit.id) ? 1.5 : 0) +
        unitSupportValue(unit) * 0.4,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
    .map(entry => entry.unit.id);
  const keyOwn = [...own]
    .map(unit => ({
      unit,
      value:
        (unit.isLeader ? 4 : 0) +
        Math.max(0, unit.points ?? 0) / 20 +
        unitSupportValue(unit) +
        (unit.hp * 2 <= unit.maxHp ? 0.6 : 0),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
    .map(entry => entry.unit.id);
  const ownLeaderAlive = own.some(unit => unit.isLeader);
  const enemyLeaderAlive = enemies.some(unit => unit.isLeader);
  const horizon = Math.max(1, Math.min(3, base.remainingTurns || 1));
  const focus = focusFor(
    base.mode,
    vpLead,
    base.remainingTurns,
    targetObjectives.length,
  );
  const targetPriority: StrategicTurn['targetPriority'] =
    enemyLeaderAlive &&
    (focus === 'attrition' || base.enemy.ranged > base.enemy.melee)
      ? 'leader'
      : focus === 'objectives' && markerCarriers.size > 0
        ? 'objective'
        : 'attrition';

  const turns: StrategicTurn[] = [];
  for (let index = 0; index < horizon; index += 1) {
    const turn = state.turn + index;
    const turnsLeft = Math.max(1, base.remainingTurns - index);
    let turnFocus = focus;
    if (turnsLeft <= 1 && vpLead >= 0) turnFocus = 'survival';
    else if (vpLead < -1 && targetObjectives.length > 0) {
      turnFocus = 'objectives';
    }
    const expectedVpDelta = index === 0 ? forecast.current[player] - score[player] :
      index === 1 ? forecast.next[player] - forecast.current[player] : 0;
    turns.push({
      turn,
      focus: turnFocus,
      targetPriority:
        index === 0
          ? targetPriority
          : turnFocus === 'objectives'
            ? 'objective'
            : enemyLeaderAlive
              ? 'leader'
              : 'attrition',
      objectiveHexes:
        turnFocus === 'survival' && ownObjectives.length > 0
          ? ownObjectives
          : fallbackObjectives,
      keyEnemyIds: keyEnemies,
      protectUnitIds: keyOwn,
      expectedVpDelta,
    });
  }

  return {
    player,
    horizon,
    current: turns[0]!,
    turns,
    vpLead,
    materialLead,
    ownLeaderAlive,
    enemyLeaderAlive,
  };
};

const parseHex = (id: string): HexCoord | null => {
  const [q, r] = id.split(',').map(Number);
  return Number.isFinite(q) && Number.isFinite(r)
    ? { q: q!, r: r! }
    : null;
};

const focusWeights = (focus: StrategicFocus) => {
  if (focus === 'objectives') {
    return { objective: 1, attrition: 0.35, survival: 0.5 };
  }
  if (focus === 'survival') {
    return { objective: 0.45, attrition: 0.3, survival: 1 };
  }
  return { objective: 0.35, attrition: 1, survival: 0.4 };
};

const activationUnitFor = (
  state: GameState,
  command: AgentCommand,
): Unit | undefined => {
  if (
    command.type === 'beginActivation' ||
    command.type === 'activateFromReserve'
  ) {
    return state.units.find(unit => unit.id === command.unitId);
  }
  const id = state.activation?.unitId;
  return id ? state.units.find(unit => unit.id === id) : undefined;
};

/**
 * Бонус команды по многотуровому плану. Работает для любой фракции:
 * цели, ключевые враги и защита своих миниатюр — общие понятия плана.
 */
export const strategicCommandBonus = (
  plan: StrategicPlan,
  state: GameState,
  prompt: AgentPrompt,
  command: AgentCommand,
): number => {
  const weights = focusWeights(plan.current.focus);
  const unit = activationUnitFor(state, command);
  const player = plan.player;
  const futureTurns = plan.turns.slice(1);
  const futureWeight =
    futureTurns.length > 0 ? Math.min(0.5, futureTurns.length * 0.15) : 0;
  const horizonFactor = 1 + (plan.horizon - 1) * 0.12;
  const futureObjectives = uniqueHexes(
    futureTurns.flatMap(turn => turn.objectiveHexes),
  );
  let bonus = 0;

  const movementHex = ((): HexCoord | null => {
    if (command.type === 'move') return command.to;
    if (
      command.type === 'promptOption' &&
      (prompt.kind === 'movement' ||
        prompt.payload?.purpose === 'moveDestination')
    ) {
      return parseHex(command.optionId);
    }
    return null;
  })();

  if (unit && movementHex) {
    const from = unit.position;
    const to = movementHex;
    const escort = state.scenarioMarkers.some(m => m.carrierUnitId === unit.id && m.kind === 'prisoner') &&
      (state.scenario === 'rescue' || state.scenario === 'exodus');
    const delivery = state.scenario === 'etherWells' && (unit.carriedCrystals ?? 0) > 0;
    const objectives = escort ? state.deploymentZones.find(z => z.player === player)?.hexsons ?? [] :
      delivery ? state.scenarioMarkers.filter(m => m.isWell).map(m => m.position) : plan.current.objectiveHexes;
    const urgency = escort || delivery ? 2.4 :
      state.scenarioMarkers.some(m => m.kind !== 'lindwurmTail') && plan.vpLead <= 0
        ? (state.turn >= 4 ? 1.1 : 0.4) : 0;
    const delegate = rearSupport(unit) && !escort && !delivery &&
      !state.scenarioMarkers.some(m => m.carrierUnitId === unit.id) &&
      state.units.some(ally => ally.player === player && alive(ally) && !ally.isItem &&
        !ally.activated && !rearSupport(ally) && ally.canStep !== false &&
        nearestDistance(ally.position, objectives) <= nearestDistance(from, objectives) + ally.movement);
    const objectiveProgress =
      nearestDistance(from, objectives) - nearestDistance(to, objectives);
    const keyPositions = plan.current.keyEnemyIds
      .map(id => state.units.find(item => item.id === id)?.position)
      .filter((hex): hex is HexCoord => Boolean(hex));
    const keyProgress =
      nearestDistance(from, keyPositions) - nearestDistance(to, keyPositions);
    const threatBefore = threatAt(state, player, unit, from);
    const threatAfter = threatAt(state, player, unit, to);
    const protectedUnit = plan.current.protectUnitIds.includes(unit.id);
    const futureProgress =
      nearestDistance(from, futureObjectives) -
      nearestDistance(to, futureObjectives);
    bonus +=
      (delegate ? 0.12 : 1) * (objectiveProgress * (weights.objective * 0.9 + urgency) +
        futureProgress * futureWeight) +
      (rearSupport(unit) ? 0 : keyProgress * weights.attrition * 0.6) -
      Math.max(0, threatAfter - threatBefore) *
        (protectedUnit ? 0.9 : weights.survival * 0.45) *
        horizonFactor;
    if (protectedUnit && threatAfter < threatBefore) {
      bonus += 0.4;
    }
  }

  const attackTargetId = ((): string | null => {
    if (command.type === 'selectAttackTarget') return command.targetId;
    if (
      command.type === 'promptOption' &&
      prompt.payload?.purpose === 'attackTarget'
    ) {
      return command.optionId;
    }
    return null;
  })();

  if (attackTargetId) {
    const target = state.units.find(item => item.id === attackTargetId);
    if (target) {
      const key = plan.current.keyEnemyIds.includes(target.id);
      const futureKey = futureTurns.some(turn =>
        turn.keyEnemyIds.includes(target.id),
      );
      const carrier = state.scenarioMarkers.some(
        marker => marker.carrierUnitId === target.id,
      );
      bonus += (key ? 1.1 : futureKey ? 0.4 : -0.2) * horizonFactor;
      if (
        target.isLeader &&
        plan.current.targetPriority === 'leader'
      ) {
        bonus += 1.1;
      }
      if (carrier || (target.carriedCrystals ?? 0) > 0) bonus += plan.vpLead <= 0 ? 2.6 : 1.1;
      if (
        target.hp <= 3 &&
        plan.current.focus === 'attrition'
      ) {
        bonus += 0.5 * horizonFactor;
      }
    }
  }

  if (command.type === 'selectAction' && unit) {
    const tile = [...(unit.attackTiles ?? []), ...(unit.specialAttackTiles ?? [])]
      .find(item => item.id === command.actionId);
    if (tile) {
      if (
        plan.current.focus === 'objectives' &&
        (tile.kind === 'investigate' || tile.kind === 'takeItem')
      ) {
        bonus += 1.0;
      }
      if (
        plan.current.focus === 'survival' &&
        (tile.kind === 'defend' || tile.kind === 'healWounds')
      ) {
        bonus += 0.6;
      }
      if (
        plan.current.focus === 'attrition' &&
        (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack')
      ) {
        bonus += 0.35;
      }
      if (
        plan.current.focus === 'survival' &&
        (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') &&
        unit.hp * 3 <= unit.maxHp
      ) {
        bonus -= 0.4;
      }
    }
  }

  if (command.type === 'beginActivation' && unit) {
    if (plan.current.protectUnitIds.includes(unit.id)) bonus += 0.45;
    const objectiveDistance = nearestDistance(
      unit.position,
      plan.current.objectiveHexes,
    );
    if (
      plan.current.focus === 'objectives' &&
      objectiveDistance <= 3
    ) {
      bonus += 0.35;
    }
    if (
      futureObjectives.length > 0 &&
      nearestDistance(unit.position, futureObjectives) <= 3
    ) {
      bonus += Math.min(0.3, futureWeight);
    }
    const keyDistance = nearestDistance(
      unit.position,
      plan.current.keyEnemyIds
        .map(id => state.units.find(item => item.id === id)?.position)
        .filter((hex): hex is HexCoord => Boolean(hex)),
    );
    if (
      plan.current.focus === 'attrition' &&
      keyDistance <= (unit.runMovement ?? unit.movement * 2) + 1
    ) {
      bonus += 0.3;
    }
    if (
      plan.current.focus === 'survival' &&
      unit.hp * 2 <= unit.maxHp
    ) {
      bonus += 0.25;
    }
  }

  return Math.max(-2.5, Math.min(2.5, bonus));
};

/** Краткое описание плана для журнала решений. */
export const describeStrategicPlan = (plan: StrategicPlan): string => {
  const focus =
    plan.current.focus === 'objectives'
      ? 'цели сценария'
      : plan.current.focus === 'survival'
        ? 'сохранение армии'
        : 'давление и убийства';
  return `${focus}, горизонт ${plan.horizon} х.`;
};
