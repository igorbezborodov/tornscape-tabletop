import {
  activeActions,
  autoMovePathFor,
  useGameStore,
  type GameState,
} from '../store/gameStore';
import { footprintAt, footprintsOverlap, unitDistance, unitFootprint } from '../lib/footprint';
import { hexDistance, hexKey } from '../lib/hex';
import { fitsInZone } from '../lib/setup';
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
  unit.deployed &&
  !unit.reserve &&
  !unit.dead &&
  unit.hp > 0 &&
  !unit.isItem &&
  !(unit.activated && unit.reactivations >= 1);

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
    return (
      state.scenarioMarkers.length > 0 ||
      state.units.some(item => item.isItem)
    );
  }
  if (tile.kind === 'healWounds') {
    return unit.stateMarkers.includes('bleeding');
  }
  if (tile.kind === 'dispel') {
    return state.smokeCharges.length > 0 || state.poisonClouds.length > 0;
  }
  if (tile.kind === 'investigate') {
    return state.whirlwinds.some(
      whirlwind =>
        hexDistance(unit.position, whirlwind.position) <=
        Math.max(1, tile.range) * 3,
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
  if (tile.kind === 'burrow') return !unit.underground;
  if (tile.kind === 'surface') return Boolean(unit.underground);
  if (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack') {
    return state.units.some(
      enemy =>
        enemy.player !== unit.player &&
        !enemy.dead &&
        enemy.hp > 0 &&
        enemy.deployed &&
        unitDistance(unit, enemy, state.hexsonCenters) <= tile.range,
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
    case 'initiativeChoice':
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    case 'startOfTurn':
    case 'drawGodCard':
      return [{ type: 'advancePhase' }];
    case 'endOfTurn':
      return [{ type: 'endTurn' }];
    case 'activationSelect':
      return state.units
        .filter(unit => canActivate(unit, prompt.player))
        .map(unit => ({ type: 'beginActivation', unitId: unit.id }));
    case 'actionSelect': {
      const unit = state.units.find(item => item.id === state.activation?.unitId);
      if (!unit) return [];
      return [
        ...activeActions(state)
          .filter(
            tile =>
              tile.timeCost <= unit.timeMarkers &&
              faithEnough(state, prompt.player, tile) &&
              actionUseful(state, unit, tile),
          )
          .map(tile => ({ type: 'selectAction' as const, actionId: tile.id })),
        { type: 'finishActivation' },
      ];
    }
    case 'movement': {
      const commands: AgentCommand[] = [];
      for (const hex of state.activation?.reachable ?? []) {
        const path = autoMovePathFor(state, hex);
        if (!path) continue;
        commands.push({ type: 'move', to: hex, path });
      }
      commands.push({ type: 'finishActivation' });
      return commands;
    }
    case 'attackTarget':
      return (state.activation?.targetIds ?? []).map(targetId => ({
        type: 'selectAttackTarget',
        targetId,
      }));
    case 'attackConfirm': {
      const targetId =
        typeof prompt.payload?.targetId === 'string'
          ? prompt.payload.targetId
          : state.activation?.selectedTargetId;
      return targetId ? [{ type: 'confirmAttack', targetId }] : [];
    }
    case 'attackStage':
      return commandsForAttackStage(state);
    case 'step11':
      return [{ type: 'promptOption', optionId: 'finish' }];
    case 'actionRoll':
      return [{ type: 'promptOption', optionId: 'continue' }];
    case 'whirlwindMovement':
      return commandsForWhirlwindMovement(prompt);
    case 'godCard':
      // Phase 1: бот не разыгрывает Карты Богов, чтобы не застрять на цели
      // карты. Он всегда может передать приоритет — это легальный ход.
      return prompt.options
        .filter(
          option =>
            option.id === 'pass' ||
            option.id === 'confirmGodCard',
        )
        .map(option => ({
          type: 'promptOption',
          optionId: option.id,
        }));
    case 'selection':
    case 'abilityChoice':
    case 'officer':
    case 'mulLink':
    case 'whirlwindDomain':
    case 'potion':
    case 'faithAction':
    case 'sealFaith':
    case 'lifeConduit':
    case 'deathConduit':
    case 'foretell':
    case 'spoilage':
    case 'feast':
    case 'takeItem':
    case 'rampageCancel':
    case 'bellyEmptying':
    case 'surface':
    case 'ghostGate':
    case 'deathSave':
    case 'ethereal':
      return prompt.options.map(option => ({
        type: 'promptOption',
        optionId: option.id,
      }));
    case 'none':
    default:
      return [];
  }
};

const commandsForDeployment = (
  state: GameState,
  prompt: AgentPrompt,
): AgentCommand[] => {
  const pendingUnits = state.units.filter(
    unit =>
      unit.player === prompt.player &&
      !unit.isItem &&
      !unit.deployed &&
      !unit.reserve &&
      !unit.flankReady &&
      !unit.ambushReady,
  );
  if (pendingUnits.length === 0) {
    return [{ type: 'finishDeployment' }];
  }

  const zone = state.deploymentZones.find(item => item.player === prompt.player);
  if (!zone) return [];
  const gridKeys = new Set(state.grid.map(hexKey));
  const occupied = state.units
    .filter(unit => unit.deployed && !unit.dead && unit.hp > 0)
    .map(unit => unitFootprint(unit, state.hexsonCenters));

  const commands: AgentCommand[] = [];
  for (const unit of pendingUnits) {
    if (unit.linkRole === 'member') continue;
    const orientation = unit.orientation ?? 0;
    for (const hex of state.grid) {
      if (!fitsInZone(zone, hex, unit.size, orientation)) continue;
      const footprint = footprintAt(
        unit,
        hex,
        state.hexsonCenters,
        orientation,
      );
      if (!footprint.hexes.every(cell => gridKeys.has(hexKey(cell)))) continue;
      if (occupied.some(item => footprintsOverlap(footprint, item))) continue;
      commands.push({ type: 'deployUnit', unitId: unit.id, hex });
    }
  }

  if (commands.length === 0) {
    return pendingUnits
      .filter(unit => unit.linkRole !== 'member')
      .map(unit => ({ type: 'deployToReserve', unitId: unit.id }));
  }
  return commands;
};

const commandsForAttackStage = (
  state: GameState,
): AgentCommand[] => {
  const stage = state.pendingAttackStage;
  if (!stage) return [];
  const commands: AgentCommand[] = [
    { type: 'promptOption', optionId: 'continue' },
    { type: 'promptOption', optionId: 'skipAgility' },
  ];
  const actorId =
    stage.phase === 'defenderDefenseReroll'
      ? stage.targetId
      : stage.attackerId;
  if ((state.crystals[state.units.find(unit => unit.id === actorId)?.player ?? 'player1'] ?? 0) > 0) {
    commands.push({ type: 'promptOption', optionId: 'spendCrystal' });
  }
  if (stage.phase === 'comparison' && stage.ctx.kind === 'melee') {
    commands.push(
      { type: 'promptOption', optionId: 'defenseCritical:cancelCritical' },
      { type: 'promptOption', optionId: 'defenseCritical:counter' },
    );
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
    case 'deployUnit':
      return store.deployUnit(command.unitId, command.hex);
    case 'deployToReserve':
      store.deployToReserve(command.unitId);
      return true;
    case 'finishDeployment':
      store.finishDeployment();
      return true;
    case 'selectAction':
      store.selectAction(command.actionId);
      return true;
    case 'move':
      return store.moveActiveUnit(command.to, command.path);
    case 'selectAttackTarget':
      store.selectAttackTarget(command.targetId);
      return true;
    case 'confirmAttack':
      store.confirmAttack(command.targetId, {
        evasion: command.evasion,
        skipReactions: command.skipReactions,
        skipAgility: command.skipAgility,
      });
      return true;
    case 'finishActivation':
      store.finishActivation();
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
    case 'step11':
      state.finishStep11();
      return true;
    case 'actionRoll':
      state.continueActionRoll();
      return true;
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
      const [marker, allyId] = optionId.split(':');
      if (!marker || !allyId) return false;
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
      const [mode, entryId] = optionId.split(':');
      if (!entryId) return false;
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
    case 'godCard':
      if (optionId === 'pass') {
        state.passGodPriority();
        return true;
      }
      if (optionId === 'confirmGodCard') {
        state.playGodCard();
        return true;
      }
      if (optionId.startsWith('card:')) {
        state.prepareGodCard(optionId.slice(5));
        return true;
      }
      return false;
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
  if (optionId === 'spendCrystal') {
    state.spendEtherCrystalReroll();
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
    const path = autoMovePathFor(state, hex) ?? undefined;
    return state.moveActiveUnit(hex, path);
  }
  state.selectSelectionOption(optionId);
  return true;
};
