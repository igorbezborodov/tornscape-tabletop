import { areaRollOptions } from './areaRoll';
import { harvestTargets } from './harvest';
import { machineFacing } from './openingTactics';
import {
  activeActions,
  summonSlot,
  battleMadnessAllowsAction,
  canSeeInState,
  fitsInDeploymentZone,
  investigateReaches,
  pendingLinkedDeploymentIds,
  reservePlacementOptions,
  sealSacrificeCandidatesFor,
  secondaryTargetCandidates,
  specialActionAvailable,
  specialActionCategory,
  takeItemCandidates,
  useGameStore,
  type GameState,
} from '../store/gameStore';
import { agentMovePath } from './tactics';
import {
  attackDistance,
  footprintAt,
  footprintsOverlap,
  isHexsonMover,
  minHexDistanceBetween,
  orientationCount,
  unitFootprint,
  unitsAdjacent,
  unitsOverlap,
} from '../lib/footprint';
import { inBounds, isCoverCell } from '../lib/boardHelpers';
import { effectiveMovement } from '../lib/stateMarkers';
import { actionById, checkActionLegality } from '../lib/actions';
import { actionRollAgilityBudget } from '../lib/actionRolls';
import { hasAbility, hasPrayerWallProtection, isProtectedByDefenderOfWeak, targetMaxRange } from '../lib/abilities';
import { defenseArcFor } from '../lib/technique';
import { hexKey } from '../lib/hex';
import type {
  DeploymentZoneId,
  DomainSlug,
  HexCoord,
  PlayerId,
  StateMarker,
} from '../types/game';
import type { AgentCommand, AgentPrompt } from './types';
import { promptFor } from './prompts';

const parseHex = (id: string): HexCoord | null => {
  const match = /^(-?\d+),(-?\d+)$/.exec(id);
  if (!match) return null;
  return { q: Number(match[1]), r: Number(match[2]) };
};

const canActivate = (
  unit: GameState['units'][number],
  player: PlayerId,
): boolean =>
  unit.player === player &&
  Boolean(unit.deployed || unit.airborne) &&
  !unit.reserve &&
  !unit.dead &&
  unit.hp > 0 &&
  !unit.isItem &&
  !unit.activated;

const isHighFlight = (unit: GameState['units'][number]): boolean =>
  hasAbility(unit, 'ВЫСОКИЙ ПОЛЕТ');

/** Сколько дистанции движения осталось на поворот. */
const availableRotationMovement = (
  state: GameState,
  unit: GameState['units'][number],
): number => {
  const usage = state.activation?.usage;
  const rotationCost = usage?.rotationCost ?? 0;
  if (usage?.movementRange !== undefined) {
    return Math.max(
      0,
      usage.movementRange -
        (usage.movementDistance ?? 0) -
        rotationCost,
    );
  }
  return Math.max(
    0,
    effectiveMovement(unit, state.terrain.get(hexKey(unit.position))) -
      rotationCost,
  );
};

/** Поворот возможен, только если новый след помещается на поле и не занят. */
const rotationAllowed = (
  state: GameState,
  unit: GameState['units'][number],
  orientation: number,
): boolean => {
  if (
    !unit.deployed ||
    state.phase !== 'activation' ||
    state.activation?.unitId !== unit.id
  ) {
    return false;
  }
  const rotated = { ...unit, orientation };
  const footprint = footprintAt(
    rotated,
    unit.position,
    state.hexsonCenters,
  );
  if (!footprint.hexes.every(inBounds)) return false;
  if (
    unit.size !== 'huge' &&
    footprint.hexes.some(hex => isCoverCell(state.terrain, hex))
  ) {
    return false;
  }
  if (
    state.units.some(
      item =>
        item.id !== unit.id &&
        item.deployed &&
        !item.dead &&
        item.hp > 0 &&
        unitsOverlap(item, rotated, state.hexsonCenters),
    )
  ) {
    return false;
  }
  return (
    unit.defenseArcs !== undefined ||
    availableRotationMovement(state, unit) >= 1
  );
};

const faithEnough = (
  state: GameState,
  player: PlayerId,
  tile: GameState['units'][number]['attackTiles'][number],
): boolean =>
  !tile.faithCost ||
  (state.faithByDomain[player][tile.faithCost.domain] ?? 0) >=
    tile.faithCost.amount;

/** Отсекает заведомо бесполезные Действия, чтобы случайный бот не зациклился. */
const actionUseful = (
  state: GameState,
  unit: GameState['units'][number],
  tile: GameState['units'][number]['attackTiles'][number],
): boolean => {
  if (tile.kind === 'takeItem') {
    return takeItemCandidates(state, unit).length > 0;
  }
  if (
    (tile.kind === 'step' || tile.kind === 'run') &&
    hasAbility(unit, 'ФАНАТИК') &&
    state.units.some(
      enemy =>
        enemy.player !== unit.player &&
        !enemy.dead &&
        enemy.hp > 0 &&
        enemy.deployed &&
        unitsAdjacent(enemy, unit, state.hexsonCenters),
    )
  ) {
    return false;
  }
  if (
    (tile.kind === 'step' || tile.kind === 'run') &&
    (unit.size === 'infantry' || unit.size === 'largeInfantry') &&
    state.units.some(
      enemy =>
        enemy.player !== unit.player &&
        !enemy.dead &&
        enemy.hp > 0 &&
        enemy.deployed &&
        hasAbility(enemy, 'УДУШАЮЩИЕ ОБЪЯТЬЯ') &&
        unitsAdjacent(enemy, unit, state.hexsonCenters),
    )
  ) {
    return false;
  }
  if (tile.kind === 'healWounds') {
    return unit.stateMarkers.includes('bleeding');
  }
  if (tile.kind === 'dispel') {
    return state.smokeCharges.length > 0 || state.poisonClouds.length > 0;
  }
  if (tile.kind === 'investigate') {
    return state.whirlwinds.some(whirlwind =>
      investigateReaches(state, unit, whirlwind.position, tile.range),
    );
  }
  if (
    state.activation?.usage.actionIds.includes(tile.id) &&
    tile.kind !== 'step' &&
    tile.kind !== 'run' &&
    tile.kind !== 'meleeAttack' &&
    tile.kind !== 'rangedAttack'
  ) {
    return false;
  }
  if (tile.kind === 'special') {
    if (!specialActionCategory(tile)) return false;
    return specialActionAvailable(state, unit, tile);
  }
  if (tile.kind === 'summon') return !!summonSlot(state, unit, tile);
  if (tile.kind === 'burrow') return !unit.underground;
  if (tile.kind === 'surface') return Boolean(unit.underground);
  if (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') {
    const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
    const enemies = state.units.filter(
      enemy =>
        enemy.player !== unit.player &&
        !enemy.dead &&
        enemy.hp > 0 &&
        enemy.deployed,
    );
    if (harvestTargets(state, unit, tile).length) return true;
    // Дистанционная Атака запрещена, если миниатюра Связана в Ближнем Бою.
    if (
      tile.kind === 'rangedAttack' &&
      !tile.assault &&
      enemies.some(enemy =>
        unitsAdjacent(unit, enemy, state.hexsonCenters),
      )
    ) {
      return false;
    }
    return enemies.some(
      enemy =>
        attackDistance(unit, enemy, state.hexsonCenters, kind) <=
          targetMaxRange(enemy, tile.range, kind) &&
        canSeeInState(state, unit, enemy).visible &&
        (!unit.defenseArcs ||
          defenseArcFor(unit, enemy, state.hexsonCenters) === 'front') &&
        !(tile.kind === 'rangedAttack' &&
          enemy.untargetableByRangedUntilActivation) &&
        !(tile.kind === 'rangedAttack' &&
          enemy.scenarioArtifact === 'obfuscationSphere' &&
          attackDistance(unit, enemy, state.hexsonCenters, 'ranged') >= 3) &&
        !(tile.ether &&
          hasPrayerWallProtection(enemy, state.units, state.hexsonCenters)) &&
        !isProtectedByDefenderOfWeak(
          enemy,
          unit,
          state.units,
          state.hexsonCenters,
          Boolean(tile.area),
        ),
    );
  }
  return true;
};

/**
 * Легальные команды для текущего окна. Возвращает только команды игрока
 * `player`; если окно принадлежит другому игроку — пустой список.
 */
export const legalCommandsFor = (
  state: GameState,
  player: PlayerId,
): AgentCommand[] => {
  const prompt = promptFor(state);
  if (!prompt || prompt.player !== player) return [];
  return commandsForPrompt(state, prompt);
};

export const commandsForPrompt = (
  state: GameState,
  prompt: AgentPrompt,
): AgentCommand[] => {
  switch (prompt.kind) {
    case 'setupInitiative':
      return [{ type: 'promptOption', optionId: 'roll' }];
    case 'setupAttacker':
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    case 'setupZone':
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    case 'deployment':
      return commandsForDeployment(state, prompt);
    case 'initiativeRoll':
      return [{ type: 'rollInitiative' }];
    case 'initiativeAdvance':
      return [{ type: 'advancePhase' }];
    case 'initiativeChoice': {
      const selectedIds = new Set(
        (Array.isArray(prompt.payload?.selected)
          ? (prompt.payload.selected as number[])
          : []
        ).map(index => `die:${index}`),
      );
      const commands: AgentCommand[] = prompt.options
        .filter(option => option.id !== 'confirm' && !selectedIds.has(option.id))
        .map(option => ({
          type: 'promptOption' as const,
          optionId: option.id,
        }));
      if (selectedIds.size >= 3) {
        commands.push({ type: 'promptOption', optionId: 'confirm' });
      }
      return commands;
    }
    case 'startOfTurn':
    case 'drawGodCard':
      return [{ type: 'advancePhase' }];
    case 'endOfTurn':
      return [{ type: 'endTurn' }];
    case 'activationSelect': {
      const groupId = state.pendingActivationGroupId;
      const groupOf = (unit: GameState['units'][number]): string | null =>
        unit.temporaryActivationGroupId ??
        unit.linkGroupId ??
        unit.coActivationGroupId ??
        null;
      const available = state.units.filter(
        unit =>
          canActivate(unit, prompt.player) &&
          (!groupId || groupOf(unit) === groupId) &&
          // Связанный участник может начать окно своей группы раньше
          // Лидера. Если Лидер погиб, помощник активируется сам; ждать
          // можно только живого, но ещё не выставленного Лидера.
          (unit.linkRole !== 'member' ||
            (groupId
              ? groupOf(unit) === groupId
              : !state.units.some(
                  leader =>
                    leader.linkRole === 'leader' &&
                    leader.linkGroupId === unit.linkGroupId &&
                    leader.hp > 0 &&
                    !leader.dead &&
                    !leader.deployed &&
                    !leader.airborne,
                ))),
      );
      const fromReserve = state.units.filter(
        unit =>
          canActivateReserve(unit, prompt.player) &&
          // В Резерв связанный участник входит только с живым Лидером.
          (unit.linkRole !== 'member' ||
            !state.units.some(
              leader =>
                leader.linkRole === 'leader' &&
                leader.linkGroupId === unit.linkGroupId &&
                leader.hp > 0 &&
                !leader.dead,
            )) &&
          (!groupId || groupOf(unit) === groupId),
      );
      const commands: AgentCommand[] = [
        ...available.map(unit => ({
          type: 'beginActivation' as const,
          unitId: unit.id,
        })),
        ...fromReserve.flatMap(unit => {
          const { anchors, canSkip } = reservePlacementOptions(state, unit);
          const choices: AgentCommand[] = anchors.slice(0, 40).map(hex => ({
            type: 'activateFromReserve',
            unitId: unit.id,
            hex,
          }));
          if (canSkip) choices.push({ type: 'skipReserveDeployment', unitId: unit.id });
          return choices;
        }),
      ];
      return commands.length > 0
        ? commands
        : [{ type: 'advancePhase' }];
    }
    case 'actionSelect': {
      const unit = state.units.find(item => item.id === state.activation?.unitId);
      const usage = state.activation?.usage;
      if (!unit || !usage) return [];
      const facing = unit.defenseArcs && !state.activation?.selectedActionId
        ? machineFacing(state, unit).orientation : unit.orientation;
      return [
        ...(facing !== unit.orientation && rotationAllowed(state, unit, facing)
          ? [{ type: 'rotateUnit' as const, unitId: unit.id, orientation: facing }] : []),
        ...activeActions(state)
          .filter(
            tile =>
              tile.timeCost <= unit.timeMarkers &&
              faithEnough(state, prompt.player, tile) &&
              actionUseful(state, unit, tile) &&
              battleMadnessAllowsAction(state, unit, tile) &&
              !(
                state.activation?.selectedActionId === tile.id &&
                (state.activation.targetIds.length ?? 0) === 0
              ) &&
              checkActionLegality(unit, tile, usage).allowed,
          )
          .map(tile => ({ type: 'selectAction' as const, actionId: tile.id })),
        ...(
          unit.size === 'largeInfantry' || unit.size === 'huge'
            ? Array.from(
                { length: orientationCount(unit.size) },
                (_, orientation) => orientation,
              )
                .filter(
                  orientation =>
                    orientation !== (unit.orientation ?? 0) &&
                    rotationAllowed(state, unit, orientation),
                )
                .map(orientation => ({
                  type: 'rotateUnit' as const,
                  unitId: unit.id,
                  orientation,
                }))
            : []
        ),
        { type: 'finishActivation' },
      ];
    }
    case 'movement': {
      const commands: AgentCommand[] = [];
      for (const hex of state.activation?.reachable ?? []) {
        const path = agentMovePath(state, hex);
        if (!path) continue;
        commands.push({ type: 'move', to: hex, path });
      }
      commands.push({ type: 'finishActivation' });
      return commands;
    }
    case 'attackTarget': {
      const targetIds = state.activation?.targetIds ?? [];
      const commands: AgentCommand[] = targetIds.map(targetId => ({
        type: 'selectAttackTarget',
        targetId,
      }));
      const allAllies =
        targetIds.length > 0 &&
        targetIds.every(targetId => {
          const target = state.units.find(unit => unit.id === targetId);
          return Boolean(target && target.player === prompt.player);
        });
      // Атака без урона может выбирать союзников, но бот не должен
      // тратить на это действие, если врагов в цели нет.
      if (allAllies) commands.push({ type: 'finishActivation' });
      return commands;
    }
    case 'regionAttack': {
      const current =
        typeof prompt.payload?.orientation === 'number'
          ? prompt.payload.orientation
          : state.activation?.regionOrientation;
      return [
        ...Array.from({ length: 6 }, (_, orientation) => orientation)
          .filter(orientation => orientation !== current)
          .map(orientation => ({
            type: 'rotateRegionAttack' as const,
            orientation,
          })),
        { type: 'confirmRegionAttack' as const },
      ];
    }
    case 'attackConfirm': {
      const targetId =
        typeof prompt.payload?.targetId === 'string'
          ? prompt.payload.targetId
          : state.activation?.selectedTargetId;
      if (!targetId) return [];
      const activation = state.activation;
      const active = activation
        ? state.units.find(unit => unit.id === activation.unitId)
        : undefined;
      const target = state.units.find(unit => unit.id === targetId);
      const tile =
        active && activation?.selectedActionId
          ? actionById(
              active,
              activation.selectedActionId,
              state.terrain.get(hexKey(active.position)),
            )
          : undefined;
      const base = {
        type: 'confirmAttack' as const,
        targetId,
      };
      const centers = tile?.area === 'area' && target &&
        activation?.selectedTargetId === targetId && !activation.targetConfirmed &&
        (!activation.areaHexsonConfirmed || !activation.areaHexson)
        ? unitFootprint(target, state.hexsonCenters).hexsons : [];
      const variants = centers.length > 1 ? centers.map(areaHexson => ({ ...base, areaHexson })) : [base];
      if (!active || !target || !tile?.multi || tile.multi <= 1) {
        return variants;
      }
      const candidates = secondaryTargetCandidates(
        state,
        active,
        target,
        tile,
      ).multi.slice(0, 8);
      if (candidates.length === 0) return variants;
      const limit = Math.min(tile.multi - 1, candidates.length);
      const combinations: string[][] = [[]];
      const walk = (start: number, current: string[]) => {
        if (current.length > 0) combinations.push([...current]);
        if (current.length >= limit || combinations.length >= 32) return;
        for (let index = start; index < candidates.length; index += 1) {
          walk(index + 1, [...current, candidates[index]!.id]);
          if (combinations.length >= 32) break;
        }
      };
      walk(0, []);
      return variants.flatMap(variant => combinations.map(ids => ({
        ...variant,
        secondaryMultiTargets: ids,
      })));
    }
    case 'attackStage':
      return commandsForAttackStage(state);
    case 'step11':
      return [{ type: 'promptOption', optionId: 'finish' }];
    case 'externalDamage':
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    case 'areaTarget':
      return areaRollOptions(state).map(o => ({ type: 'promptOption', optionId: o.id }));
    case 'actionRoll':
      return commandsForActionRoll(state);
    case 'whirlwindMovement':
      return commandsForWhirlwindMovement(prompt);
    case 'godCard': {
      const pending =
        typeof prompt.payload?.pendingSlug === 'string'
          ? prompt.payload.pendingSlug
          : null;
      if (pending) {
        return prompt.options.map(option => ({
          type: 'promptOption',
          optionId: option.id,
        }));
      }
      const commands: AgentCommand[] = [
        { type: 'promptOption', optionId: 'pass' },
      ];
      for (const card of state.godHand[prompt.player]) {
        if (!state.godCardStatus(card.slug).allowed) continue;
        commands.push({
          type: 'promptOption',
          optionId: `card:${card.slug}`,
        });
      }
      return commands;
    }
    case 'freeAttackPlan':
    case 'selection':
    case 'abilityChoice':
    case 'officer':
    case 'scenarioRole':
    case 'hunterMark':
    case 'mulLink':
    case 'whirlwindDomain':
    case 'potion':
    case 'faithAction':
    case 'sealFaith':
    case 'lifeConduit':
    case 'deathConduit':
    case 'smokeCharge':
    case 'foretell':
    case 'spoilage':
    case 'feast':
    case 'takeItem':
    case 'rampageCancel':
    case 'bellyEmptying':
    case 'surface':
    case 'flankEntry':
    case 'ambushEntry':
    case 'ghostGate':
    case 'deathSave':
    case 'ethereal':
    case 'etherealCopyAttack': {
      if (prompt.payload?.purpose === 'deployHex') {
        const unitId =
          typeof prompt.payload?.unitId === 'string'
            ? prompt.payload.unitId
            : null;
        const unit = unitId
          ? state.units.find(item => item.id === unitId)
          : undefined;
        if (unit) {
          const orientation = unit.orientation ?? 0;
          const placements = deploymentPlacements(state, unit);
          const hasPlacement = placements.some(
            placement => placement.orientation === orientation,
          );
          // Зона заполнена: в окне выбора могли остаться только занятые
          // Гексы. Без варианта Резерва бот перебирает невалидные Гексы
          // и расстановка зависает, поэтому уводим миниатюру в Резерв.
          if (!hasPlacement) {
            if (unit.size === 'huge' && placements.length) {
              return placements.map(p => ({ type: 'deployUnit', unitId: unit.id, ...p }));
            }
            return [{ type: 'deployToReserve', unitId: unit.id }];
          }
        }
      }
      if (prompt.payload?.purpose === 'attackTarget') {
        const enemyOptions = prompt.options.filter(option => {
          const target = state.units.find(unit => unit.id === option.id);
          return !target || target.player !== prompt.player;
        });
        if (enemyOptions.length === 0) {
          return [{ type: 'finishActivation' }];
        }
        return enemyOptions.map(option => ({
          type: 'promptOption',
          optionId: option.id,
        }));
      }
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    }
    case 'none':
    default:
      return [];
  }
};

export const deploymentPlacements = (
  state: GameState,
  unit: GameState['units'][number],
): Array<{ hex: HexCoord; orientation: number }> => {
  const zone = state.deploymentZones.find(item => item.player === unit.player);
  if (!zone) return [];
  const gridKeys = new Set(state.grid.map(hexKey));
  const occupied = state.units
    .filter(item => item.deployed && !item.dead && item.hp > 0)
    .map(item => unitFootprint(item, state.hexsonCenters));
  const orientations =
    unit.size === 'infantry' || (unit.size === 'big' && unit.defenseArcs)
      ? [unit.orientation ?? 0]
      : [0, 1, 2, 3, 4, 5];
  const seen = new Set<string>();
  const placements: Array<{ hex: HexCoord; orientation: number }> = [];
  for (const hex of state.grid) {
    if (
      isHexsonMover(unit.size) &&
      !state.hexsonCenters.has(hexKey(hex))
    ) {
      continue;
    }
    for (const orientation of orientations) {
      if (!fitsInDeploymentZone(state, zone, unit, hex, orientation)) {
        continue;
      }
      const footprint = footprintAt(
        unit,
        hex,
        state.hexsonCenters,
        orientation,
      );
      if (!footprint.hexes.every(cell => gridKeys.has(hexKey(cell)))) {
        continue;
      }
      // Тот же запрет, что и в deployUnit: кроме Огромных, Миниатюры
      // не могут выставляться на Объёмный Ландшафт.
      if (
        unit.size !== 'huge' &&
        footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
      ) {
        continue;
      }
      if (
        state.scenario === 'etherWells' &&
        footprint.hexes.some(cell =>
          state.scenarioMarkers.some(
            marker =>
              marker.isWell && hexKey(marker.position) === hexKey(cell),
          ),
        )
      ) {
        continue;
      }
      if (occupied.some(item => footprintsOverlap(footprint, item))) {
        continue;
      }
      const signature = `${hexKey(hex)}:${footprint.hexes
        .map(hexKey)
        .sort()
        .join('|')}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      placements.push({ hex, orientation });
    }
  }
  return placements;
};

const canActivateReserve = (
  unit: GameState['units'][number],
  player: PlayerId,
): boolean =>
  unit.player === player &&
  unit.reserve &&
  !unit.dead &&
  unit.hp > 0 &&
  !unit.isItem &&
  !unit.activated;

const unitHasRuleText = (
  unit: GameState['units'][number],
  text: string,
): boolean =>
  [...(unit.abilities ?? []).map(ability => ability.name), ...(unit.keywords ?? [])]
    .some(value => value.toUpperCase().includes(text));

const commandsForDeployment = (
  state: GameState,
  prompt: AgentPrompt,
): AgentCommand[] => {
  const linkedPending = pendingLinkedDeploymentIds(state.units, prompt.player);
  const pendingUnits = state.units.filter(
    unit =>
      unit.player === prompt.player &&
      !unit.isItem &&
      unit.compositeRole !== 'tail' &&
      !unit.deployed &&
      !unit.reserve &&
      !unit.flankReady &&
      !unit.ambushReady &&
      (linkedPending.size === 0 || linkedPending.has(unit.id)),
  );
  if (pendingUnits.length === 0) {
    return [{ type: 'finishDeployment' }];
  }

  const commands: AgentCommand[] = [];
  for (const unit of pendingUnits) {
    if (unit.linkRole === 'member' && !linkedPending.has(unit.id)) continue;
    let placements = deploymentPlacements(state, unit);
    if (unit.linkRole === 'member') {
      const leader = state.units.find(
        item =>
          item.linkRole === 'leader' &&
          item.linkGroupId === unit.linkGroupId &&
          item.deployed,
      );
      if (leader) {
        const leaderFootprint = unitFootprint(
          leader,
          state.hexsonCenters,
        );
        placements = placements.filter(placement =>
          minHexDistanceBetween(
            footprintAt(
              unit,
              placement.hex,
              state.hexsonCenters,
              placement.orientation,
            ),
            leaderFootprint,
          ) <= 1,
        );
      }
    }
    for (const placement of placements) {
      commands.push({
        type: 'deployUnit',
        unitId: unit.id,
        hex: placement.hex,
        orientation: unit.defenseArcs
          ? machineFacing(state, { ...unit, deployed: true, position: placement.hex }).orientation
          : placement.orientation,
      });
    }
    if (unitHasRuleText(unit, 'АТАКА С ФЛАНГА')) {
      commands.push({ type: 'deployToFlank', unitId: unit.id });
    }
    if (
      unitHasRuleText(unit, 'ЗАСАДА') ||
      unitHasRuleText(unit, 'ЛЕСНАЯ ЗАСАДА')
    ) {
      commands.push({ type: 'deployToAmbush', unitId: unit.id });
    }
    // «Высокий Полёт»: можно сознательно оставить миниатюру в Резерве
    // и выбрать удобный момент/площадку в Ходах 1–3.
    if (isHighFlight(unit) && unit.linkRole !== 'member') {
      commands.push({ type: 'deployToReserve', unitId: unit.id });
    }
  }

  if (commands.length === 0) {
    // У связанных спутников не осталось мест рядом с Лидером. Отправляем
    // в Резерв именно спутника: движок уведёт всю связку целиком. Если
    // доступных мест нет у обычных миниатюр — их тоже можно отправить в
    // Резерв напрямую.
    const reservable = pendingUnits.filter(unit => unit.linkRole !== 'member');
    const targets = reservable.length > 0 ? reservable : pendingUnits;
    return targets.map(unit => ({ type: 'deployToReserve', unitId: unit.id }));
  }
  return commands;
};

const rerollCombinations = <T,>(items: T[], maxSize: number): T[][] => {
  const result: T[][] = [];
  const walk = (start: number, current: T[]): void => {
    if (current.length > 0) result.push([...current]);
    if (current.length >= maxSize) return;
    for (let index = start; index < items.length; index += 1) {
      current.push(items[index]!);
      walk(index + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return result;
};

const commandsForActionRoll = (state: GameState): AgentCommand[] => {
  const pending = state.pendingActionRoll;
  if (!pending) {
    return [{ type: 'promptOption', optionId: 'continue' }];
  }
  const commands: AgentCommand[] = [
    { type: 'promptOption', optionId: 'continue' },
  ];
  const unit = state.units.find(item => item.id === pending.unitId);
  if (!unit) return commands;
  const crystals = state.crystals[unit.player] ?? 0;
  if (!pending.agilityUsed) {
    const budget = actionRollAgilityBudget(pending.dice);
    const candidates = pending.dice.filter(die => die.type !== 'agility');
    if (budget > 0 && candidates.length > 0) {
      for (const combo of rerollCombinations(
        candidates,
        Math.min(2, budget),
      )) {
        commands.push({
          type: 'promptOption',
          optionId: `actionReroll:agility:${combo
            .map(die => die.id)
            .join(',')}`,
        });
      }
    }
  }
  if (!pending.crystalUsed && crystals > 0) {
    for (const combo of rerollCombinations(
      pending.dice,
      Math.min(2, crystals),
    )) {
      commands.push({
        type: 'promptOption',
        optionId: `actionReroll:ether:${combo
          .map(die => die.id)
          .join(',')}`,
      });
    }
  }
  const healTarget =
    pending.resolution?.kind === 'specialHeal'
      ? state.units.find(
          item => item.id === pending.resolution!.targetId,
        )
      : undefined;
  const healCriticals = pending.dice.filter(
    die => die.face === 'critical',
  ).length;
  const healMarkersUsed = pending.healMarkersUsed?.length ?? 0;
  if (
    healTarget &&
    healCriticals > healMarkersUsed &&
    healTarget.stateMarkers.length > 0
  ) {
    for (const marker of [...new Set(healTarget.stateMarkers)]) {
      commands.push({
        type: 'promptOption',
        optionId: `healMarker:${marker}`,
      });
    }
  }
  const fateCards = (unit.equipment ?? []).find(
    item => item.slug === 'fate_cards' && !item.discarded,
  );
  const fateCandidates = pending.dice.filter(
    die =>
      die.type === 'attack' &&
      die.face !== 'success' &&
      die.face !== 'critical',
  );
  if (fateCards && fateCandidates.length > 0) {
    for (const combo of rerollCombinations(
      fateCandidates,
      fateCandidates.length,
    )) {
      commands.push({
        type: 'promptOption',
        optionId: `actionReroll:fate:${combo
          .map(die => die.id)
          .join(',')}`,
      });
    }
  }
  return commands;
};

const commandsForAttackStage = (
  state: GameState,
): AgentCommand[] => {
  const stage = state.pendingAttackStage;
  if (!stage) return [];
  const commands: AgentCommand[] = [];
  if (
    stage.phase === 'comparison' &&
    stage.ctx.kind === 'melee' &&
    !stage.ctx.defenseCriticalStrategy
  ) {
    commands.push(
      {
        type: 'promptOption',
        optionId: 'defenseCritical:cancelCritical',
      },
      { type: 'promptOption', optionId: 'defenseCritical:counter' },
    );
  }
  commands.push({ type: 'promptOption', optionId: 'continue' });
  if (stage.phase === 'attackAgility' || stage.phase === 'defenseAgility') {
    commands.push({ type: 'promptOption', optionId: 'skipAgility' });
  }
  if (stage.phase === 'comparison' && stage.sealSacrificeId === undefined) {
    const seals = sealSacrificeCandidatesFor(state, stage.targetId);
    for (const seal of seals) {
      commands.push({
        type: 'promptOption',
        optionId: `sealSacrifice:${seal.id}`,
      });
    }
    if (seals.length > 0) {
      commands.push({ type: 'promptOption', optionId: 'sealSacrifice:none' });
    }
  }
  const rerollPhase =
    stage.phase === 'attackerReroll' ||
    stage.phase === 'defenderDefenseReroll';
  const actorId =
    stage.phase === 'defenderDefenseReroll'
      ? stage.targetId
      : stage.attackerId;
  const actor = state.units.find(unit => unit.id === actorId);
  const crystals = actor ? (state.crystals[actor.player] ?? 0) : 0;
  const rerollUsed =
    stage.phase === 'attackerReroll'
      ? stage.staged.attackCrystalUsed
      : stage.staged.defenseCrystalUsed;
  const candidates =
    stage.phase === 'attackerReroll'
      ? stage.attackDice.filter(
          die =>
            (die.type === 'attack' ||
              die.type === 'mastery' ||
              die.type === 'agility') &&
            die.face === 'blank',
        )
      : (stage.defenseDice ?? []).filter(
          die =>
            (die.type === 'defense' || die.type === 'agility') &&
            die.face === 'blank',
        );
  if (rerollPhase && !rerollUsed && crystals > 0 && candidates.length > 0) {
    // Бот сам выбирает, какие кубики перебросить и сколько Кристаллов
    // потратить; ниже перечислены варианты с конкретными кубиками.
    for (const combo of rerollCombinations(
      candidates,
      Math.min(2, crystals),
    )) {
      commands.push({
        type: 'promptOption',
        optionId: `spendCrystal:${combo.map(die => die.id).join(',')}`,
      });
    }
  }
  return commands;
};

const commandsForWhirlwindMovement = (
  prompt: AgentPrompt,
): AgentCommand[] => {
  const stage = prompt.payload?.stage;
  if (stage === 'start') return [{ type: 'startWhirlwindMovement' }];
  if (stage === 'select') {
    return prompt.options.map(option => ({
      type: 'selectWhirlwind',
      whirlwindId: option.id,
    }));
  }
  if (stage === 'roll') return [{ type: 'rollWhirlwindMovement' }];
  if (stage === 'rotate') {
    return prompt.options.flatMap(option => {
      const match = /^rotate:(\d)$/.exec(option.id);
      return match
        ? [{ type: 'rotateWhirlwind' as const, orientation: Number(match[1]) }]
        : [];
    });
  }
  return [];
};

/**
 * Применяет команду к тому же движку, которым пользуется интерфейс.
 * Возвращает false, если окно уже сменилось и команда больше не применима.
 */
export const applyAgentCommand = (command: AgentCommand): boolean => {
  const store = useGameStore.getState();
  switch (command.type) {
    case 'prepareGodCard':
      store.prepareGodCard(command.slug);
      return Boolean(useGameStore.getState().pendingGodCard);
    case 'convertEtherToFaith':
      return useGameStore
        .getState()
        .convertEtherToFaith(
          command.player,
          command.domain,
          command.amount,
        );
    case 'advancePhase':
      store.advancePhase();
      return true;
    case 'rollInitiative':
      store.rollInitiative();
      return true;
    case 'endTurn':
      store.endTurn();
      return true;
    case 'beginActivation':
      store.beginActivation(command.unitId);
      return true;
    case 'rotateUnit':
      store.rotateUnit(command.unitId, command.orientation);
      return true;
    case 'activateFromReserve':
      return store.activateFromReserve(command.unitId, command.hex);
    case 'skipReserveDeployment':
      return store.skipReserveDeployment(command.unitId);
    case 'deployUnit':
      return store.deployUnit(
        command.unitId,
        command.hex,
        command.orientation,
      );
    case 'deployToReserve':
      store.deployToReserve(command.unitId);
      return true;
    case 'deployToFlank':
      store.deployToFlank(command.unitId);
      return true;
    case 'deployToAmbush':
      store.deployToAmbush(command.unitId);
      return true;
    case 'finishDeployment':
      store.finishDeployment();
      return true;
    case 'discardEquipment':
      store.discardEquipment(command.unitId, command.slug, {
        allowBot: true,
      });
      return true;
    case 'selectAction':
      store.selectAction(command.actionId);
      return true;
    case 'move': {
      const moved = store.moveActiveUnit(command.to, command.path);
      if (!moved) {
        const current = useGameStore.getState();
        const active = current.units.find(
          unit => unit.id === current.activation?.unitId,
        );
        if (!active || active.dead || active.hp <= 0) {
          current.finishActivation();
          const after = useGameStore.getState();
          if (!after.activation && after.selectionStack.length > 0) {
            after.closeSelection();
          }
        }
      }
      return moved;
    }
    case 'selectAttackTarget':
      store.selectAttackTarget(command.targetId);
      return true;
    case 'rotateRegionAttack':
      store.setRegionAttackOrientation(command.orientation);
      return true;
    case 'confirmRegionAttack':
      store.confirmRegionAttack();
      return true;
    case 'confirmAttack':
      if (command.areaHexson) {
        if (store.activation?.selectedTargetId !== command.targetId) return false;
        store.selectAreaAttackHexson(command.areaHexson);
        const current = useGameStore.getState().activation;
        if (!current?.areaHexsonConfirmed || !current.areaHexson ||
            hexKey(current.areaHexson) !== hexKey(command.areaHexson)) return false;
      }
      store.confirmAttack(command.targetId, {
        evasion: command.evasion,
        skipReactions: command.skipReactions,
        skipAgility: command.skipAgility,
        secondaryMultiTargets: command.secondaryMultiTargets,
      });
      return true;
    case 'finishActivation':
      store.finishActivation();
      return true;
    case 'declareReaction':
      store.declareReaction(
        command.unitId,
        command.reaction,
        command.tileId,
        command.reactionTargetId,
      );
      return true;
    case 'setDefenseChoice':
      store.setDefenseChoice(command.choice);
      return true;
    case 'setCounterDefenseChoice':
      store.setCounterDefenseChoice(command.choice, { allowBot: true });
      return true;
    case 'startWhirlwindMovement':
      store.startWhirlwindMovement();
      return true;
    case 'selectWhirlwind':
      store.selectWhirlwindForMovement(command.whirlwindId);
      return true;
    case 'rollWhirlwindMovement':
      store.rollWhirlwindMovement();
      return true;
    case 'rotateWhirlwind':
      store.rotateWhirlwindAfterMove(command.orientation);
      return true;
    case 'promptOption':
      return applyPromptOption(command.optionId);
    default:
      return false;
  }
};

const applyPromptOption = (optionId: string): boolean => {
  const state = useGameStore.getState();
  const prompt = promptFor(state);
  if (!prompt) return false;
  switch (prompt.kind) {
    case 'setupInitiative':
      state.rollSetupInitiative();
      return true;
    case 'setupAttacker':
      state.chooseAttacker(optionId as PlayerId);
      return true;
    case 'setupZone':
      state.chooseDeploymentZone(optionId as DeploymentZoneId);
      return true;
    case 'initiativeChoice':
      if (optionId === 'confirm') {
        if ((state.pendingInitiativeChoice?.selected.length ?? 0) !== 3) {
          return false;
        }
        state.confirmInitiativeChoice();
        return true;
      }
      if (optionId.startsWith('die:')) {
        state.chooseInitiativeDie(Number(optionId.slice(4)));
        return true;
      }
      return false;
    case 'attackStage':
      return applyAttackStageOption(state, optionId);
    case 'regionAttack':
      if (optionId === 'confirm') {
        state.confirmRegionAttack();
        return true;
      }
      if (optionId.startsWith('orientation:')) {
        const orientation = Number(optionId.slice('orientation:'.length));
        if (!Number.isFinite(orientation)) return false;
        state.setRegionAttackOrientation(orientation);
        return true;
      }
      return false;
    case 'step11':
      state.finishStep11();
      return true;
    case 'externalDamage':
      if (optionId === 'applyDamage') {
        state.resolveExternalDamage(null);
        return true;
      }
      if (optionId.startsWith('applySeal:')) {
        state.resolveExternalDamage(optionId.slice('applySeal:'.length));
        return true;
      }
      return false;
    case 'areaTarget':
      if (optionId.startsWith('areaRoll:')) {
        if (!areaRollOptions(state).some(o => o.id === optionId)) return false;
        const source = optionId.startsWith('areaRoll:ether:') ? 'ether' : 'agility';
        state.rerollAreaDefense(source, optionId.slice(optionId.indexOf(':', 9) + 1).split(','));
        return true;
      }
      if (optionId !== 'continue') return false;
      state.confirmAreaTarget();
      return true;
    case 'actionRoll': {
      if (optionId === 'continue') {
        state.continueActionRoll();
        return true;
      }
      if (optionId.startsWith('healMarker:')) {
        state.spendHealCritical(
          optionId.slice('healMarker:'.length) as StateMarker,
        );
        return true;
      }
      if (optionId.startsWith('actionReroll:')) {
        const [, source, idsRaw] = optionId.split(':');
        const pending = state.pendingActionRoll;
        if (!pending) return false;
        if (source === 'fate') {
          state.discardEquipment(pending.unitId, 'fate_cards', {
            allowBot: true,
            ...(idsRaw !== undefined
              ? { fateDieIds: idsRaw.split(',').filter(Boolean) }
              : {}),
          });
          return true;
        }
        if (source !== 'agility' && source !== 'ether') return false;
        state.rerollActionRoll(
          source,
          idsRaw?.split(',').filter(Boolean),
        );
        return true;
      }
      return false;
    }
    case 'abilityChoice':
      state.resolveAbilityChoice(optionId);
      return true;
    case 'officer':
      if (optionId.startsWith('unit:')) {
        state.toggleOfficerAlly(optionId.slice(5));
        return true;
      }
      if (optionId === 'confirm') {
        state.confirmOfficerActivation();
        return true;
      }
      if (optionId === 'cancel') {
        state.cancelOfficerActivation();
        return true;
      }
      return false;
    case 'scenarioRole':
      state.chooseScenarioRole(optionId);
      return true;
    case 'hunterMark':
      state.chooseHunterMark(optionId);
      return true;
    case 'mulLink':
      state.confirmMulLink(optionId);
      return true;
    case 'whirlwindDomain':
      state.chooseWhirlwindDomain(optionId as DomainSlug);
      return true;
    case 'sealFaith':
      state.chooseSealFaithDomain(optionId as DomainSlug);
      return true;
    case 'potion':
      if (optionId.startsWith('marker:')) {
        state.confirmPotionUse(optionId.slice(7) as StateMarker);
        return true;
      }
      if (optionId === 'confirm') {
        state.confirmPotionUse();
        return true;
      }
      if (optionId === 'cancel') {
        state.cancelPotionUse();
        return true;
      }
      return false;
    case 'faithAction':
      state.resolveFaithActionCancellation(optionId);
      return true;
    case 'lifeConduit':
      state.resolveLifeConduit(optionId);
      return true;
    case 'deathConduit':
      state.resolveDeathConduit(optionId);
      return true;
    case 'smokeCharge': {
      const [q, r] = optionId.split(',').map(Number);
      if (!Number.isFinite(q) || !Number.isFinite(r)) return false;
      state.resolveSmokeCharge({ q, r });
      return true;
    }
    case 'foretell':
      state.resolveForetell(optionId as 'keep' | 'god' | 'ether' | 'both');
      return true;
    case 'spoilage':
      state.resolveSpoilage(Number(optionId));
      return true;
    case 'feast': {
      if (optionId === 'skip') {
        state.resolveFeastTransfer(null, null);
        return true;
      }
      const separator = optionId.indexOf(':');
      if (separator <= 0) return false;
      const marker = optionId.slice(0, separator);
      const allyId = optionId.slice(separator + 1);
      state.resolveFeastTransfer(marker as StateMarker, allyId);
      return true;
    }
    case 'takeItem':
      if (optionId === 'resolve') {
        state.resolveTakeItem();
        return true;
      }
      if (optionId === 'cancel') {
        state.cancelTakeItem();
        return true;
      }
      state.selectTakeItemTarget(optionId);
      return true;
    case 'rampageCancel': {
      const separator = optionId.indexOf(':');
      if (separator < 1) return false;
      const mode = optionId.slice(0, separator);
      const entryId = optionId.slice(separator + 1);
      if (!entryId || (mode !== 'cancel' && mode !== 'keep')) return false;
      state.resolveRampageCancel(entryId, mode === 'cancel');
      return true;
    }
    case 'bellyEmptying': {
      if (optionId === 'skip') {
        state.resolveBellyEmptying(null);
        return true;
      }
      const hex = parseHex(optionId);
      if (!hex) return false;
      state.resolveBellyEmptying(hex);
      return true;
    }
    case 'surface': {
      const hex = parseHex(optionId);
      if (!hex) return false;
      return state.resolveSurfacePlacement(hex);
    }
    case 'flankEntry': {
      const unitId =
        typeof prompt.payload?.unitId === 'string'
          ? prompt.payload.unitId
          : null;
      if (!unitId) return false;
      state.openFlankEntry(unitId);
      return true;
    }
    case 'ambushEntry': {
      const unitId =
        typeof prompt.payload?.unitId === 'string'
          ? prompt.payload.unitId
          : null;
      if (!unitId) return false;
      if (optionId === 'wait') {
        state.deferAmbush(unitId);
        return useGameStore.getState().units.some(u => u.id === unitId && u.ambushDeferredTurn === state.turn);
      }
      if (optionId !== 'open') return false;
      state.openAmbushEntry(unitId);
      return useGameStore.getState().selectionStack.length > state.selectionStack.length;
    }
    case 'ghostGate':
      state.openGhostGatePlacement();
      return true;
    case 'deathSave': {
      const unitId =
        typeof prompt.payload?.unitId === 'string'
          ? prompt.payload.unitId
          : null;
      if (!unitId) return false;
      state.resolvePendingDeathSave(
        unitId,
        optionId as 'unlife' | 'serum' | 'death',
      );
      return true;
    }
    case 'ethereal':
      state.resolveNextEthereal();
      return true;
    case 'etherealCopyAttack':
      state.resolveEtherealCopyAttack(optionId === 'evasion' ? 'evasion' : 'defend');
      return true;
    case 'godCard':
      if (optionId === 'pass') {
        if (state.godStack.length) {
          state.passGodPriority();
        } else if (prompt.payload?.stage === 'deathWindow') {
          state.passStep11GodWindow();
        } else if (state.godReactionWindow) {
          state.passGodReactionWindow();
        } else {
          state.passGodPriority();
        }
        return true;
      }
      if (optionId === 'cancelGodCard') {
        state.cancelGodCard();
        state.closeSelection();
        return true;
      }
      if (optionId === 'confirmGodCard') {
        state.playGodCard();
        return true;
      }
      if (optionId.startsWith('target:')) {
        state.playGodCard(optionId.slice('target:'.length));
        state.closeSelection();
        return true;
      }
      if (optionId.startsWith('card:')) {
        state.prepareGodCard(optionId.slice(5));
        return true;
      }
      return false;
    case 'freeAttackPlan':
      if (optionId !== 'all' && optionId !== 'none') return false;
      state.resolveFreeAttackPlan(optionId);
      return true;
    case 'selection':
      return applySelectionOption(state, prompt, optionId);
    default:
      return false;
  }
};

const applyAttackStageOption = (
  state: ReturnType<typeof useGameStore.getState>,
  optionId: string,
): boolean => {
  if (optionId === 'continue') {
    state.continueAttack(false);
    return true;
  }
  if (optionId === 'skipAgility') {
    state.continueAttack(true);
    return true;
  }
  if (optionId === 'spendCrystal' || optionId.startsWith('spendCrystal:')) {
    const dieIds = optionId.startsWith('spendCrystal:')
      ? optionId
          .slice('spendCrystal:'.length)
          .split(',')
          .filter(Boolean)
      : undefined;
    state.spendEtherCrystalReroll(dieIds);
    return true;
  }
  if (optionId.startsWith('sealSacrifice:')) {
    const sealId = optionId.slice('sealSacrifice:'.length);
    state.chooseSealSacrifice(sealId === 'none' ? null : sealId);
    return true;
  }
  if (optionId.startsWith('defenseCritical:')) {
    state.setDefenseCriticalStrategy(
      optionId.endsWith('counter') ? 'counter' : 'cancelCritical',
    );
    return true;
  }
  return false;
};

const applySelectionOption = (
  state: ReturnType<typeof useGameStore.getState>,
  prompt: AgentPrompt,
  optionId: string,
): boolean => {
  const purpose = prompt.payload?.purpose;
  if (purpose === 'godHex') {
    if (optionId.startsWith('whirlwind:')) {
      const whirlwindId = optionId.slice('whirlwind:'.length);
      const whirlwind = state.whirlwinds.find(item => item.id === whirlwindId);
      if (!whirlwind) return false;
      state.chooseGodHex(whirlwind.position, whirlwindId);
      return true;
    }
    const hex = parseHex(optionId);
    if (!hex) return false;
    state.chooseGodHex(hex);
    return true;
  }
  if (purpose === 'godChoice') {
    state.chooseGodChoice(optionId);
    return true;
  }
  if (purpose === 'returnHex') {
    const hex = parseHex(optionId);
    return hex ? state.placeReturnedUnit(hex) : false;
  }
  if (purpose === 'madnessTarget') {
    state.chooseForcedActionTarget(optionId);
    return true;
  }
  if (purpose === 'denialTarget') {
    state.chooseDenialTarget(optionId);
    return true;
  }
  if (purpose === 'strikeShadowTarget') {
    state.resolveStrikeShadowTarget(optionId);
    return true;
  }
  if (purpose === 'investigateWhirlwind') {
    state.chooseInvestigateWhirlwind(optionId);
    return true;
  }
  if (purpose === 'equipmentChoice') {
    state.chooseEquipmentChoice(optionId);
    return true;
  }
  if (
    purpose === 'etherealCopySpawn' ||
    prompt.payload?.stage === 'etherealCopySpawn'
  ) {
    state.confirmEtherealCopySpawn(optionId);
    return true;
  }
  if (purpose === 'ethereal') {
    state.chooseEtherealOption(optionId);
    return true;
  }
  if (purpose === 'attackTarget') {
    state.selectAttackTarget(optionId);
    return true;
  }
  if (purpose === 'faithChoice') {
    const choiceId =
      typeof prompt.payload?.choiceId === 'string'
        ? prompt.payload.choiceId
        : null;
    if (!choiceId) return false;
    state.resolveFaithChoice(choiceId, optionId as DomainSlug);
    return true;
  }
  if (purpose === 'moveDestination') {
    const hex = parseHex(optionId);
    if (!hex) return false;
    const path = agentMovePath(state, hex) ?? undefined;
    return state.moveActiveUnit(hex, path);
  }
  if (purpose === 'displacementHex') {
    const hex = parseHex(optionId);
    if (!hex) return false;
    state.resolveDisplacement(hex);
    return true;
  }
  if (purpose === 'deployHex') {
    const unitId =
      typeof prompt.payload?.unitId === 'string'
        ? prompt.payload.unitId
        : null;
    const hex = parseHex(optionId);
    return unitId && hex ? state.deployUnit(unitId, hex) : false;
  }
  if (purpose === 'reserveHex') {
    const unitId =
      typeof prompt.payload?.unitId === 'string'
        ? prompt.payload.unitId
        : null;
    const hex = parseHex(optionId);
    return unitId && hex ? state.activateFromReserve(unitId, hex) : false;
  }
  if (purpose === 'flankEntry') {
    const hex = parseHex(optionId);
    return hex ? state.placeFlankUnit(hex) : false;
  }
  if (purpose === 'ambushEntry') {
    const hex = parseHex(optionId);
    return hex ? state.placeAmbushUnit(hex) : false;
  }
  if (purpose === 'ghostGateHex') {
    const hex = parseHex(optionId);
    return hex ? state.placeGhostGateUnit(hex) : false;
  }
  state.selectSelectionOption(optionId);
  return true;
};
