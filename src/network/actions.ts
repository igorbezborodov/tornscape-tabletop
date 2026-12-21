import type { AgentPromptKind } from '../agent/types';
import type { PlayerId } from '../types/game';

/**
 * Действия, которые меняют только локальный UI и не должны уходить на
 * авторитетный сервер.
 */
export const LOCAL_ONLY_ACTIONS = new Set([
  'godCardStatus',
  'openSelection',
  'selectSelectionOption',
  'closeSelection',
  'hydrateGame',
  'logAgentDecision',
]);

/**
 * Действия, запрещённые в сетевой партии. Партия начинается уже
 * подготовленной; сброс/новая партия и UI-выборы — операции комнаты.
 */
export const BLOCKED_ACTIONS = new Set([
  'resetGame',
  'startGameWithRosters',
  'moveWhirlwinds',
  'dispatchGameEvent',
  'emitCardEffect',
  'setScenario',
]);

/**
 * Полный список команд, которые клиент может попросить выполнить на
 * сервере. Список статический: произвольное имя метода стора по сети
 * отправить нельзя.
 */
export const AUTHORITATIVE_ACTION_NAMES = new Set([
  'chooseHunterMark',
  'resolveDisplacement',
  'attemptDisplacementEvasion',
  'acceptDisplacement',
  'setFreeAttackDecision',
  'setFreeAttackTile',
  'moveFreeAttackInOrder',
  'setFreeAttackEvasion',
  'resolveFreeAttackPlan',
  'setCounterDefenseChoice',
  'setPushFreeAttackChoice',
  'setProtectorFreeAttackChoice',
  'setDefenseChoice',
  'setFreeAttackPolicy',
  'setPrisonerGuardPolicy',
  'prepareGodCard',
  'playGodCard',
  'cancelGodCard',
  'resolveFaithChoice',
  'convertEtherToFaith',
  'chooseSealFaithDomain',
  'confirmPotionUse',
  'cancelPotionUse',
  'resolveLifeConduit',
  'resolveDeathConduit',
  'resolveSmokeCharge',
  'resolveForetell',
  'resolveSpoilage',
  'resolveFeastTransfer',
  'selectTakeItemTarget',
  'resolveTakeItem',
  'activateTorgvarPortal',
  'cancelTakeItem',
  'resolveRampageCancel',
  'resolveBellyEmptying',
  'chooseWhirlwindDomain',
  'resolveWhirlwindHit',
  'resolveNextPendingWhirlwindHit',
  'passGodPriority',
  'passGodReactionWindow',
  'discardEquipment',
  'chooseEquipmentChoice',
  'resolveFaithActionCancellation',
  'resolveSurfacePlacement',
  'chooseInvestigateWhirlwind',
  'chooseScenarioRole',
  'rollSetupInitiative',
  'chooseAttacker',
  'chooseDeploymentZone',
  'deployUnit',
  'deployToReserve',
  'deployToFlank',
  'openFlankEntry',
  'placeFlankUnit',
  'deployToAmbush',
  'deferAmbush',
  'openAmbushEntry',
  'placeAmbushUnit',
  'finishDeployment',
  'rotateUnit',
  'confirmMulLink',
  'activateFromReserve',
  'skipReserveDeployment',
  'advancePhase',
  'rollInitiative',
  'chooseInitiativeDie',
  'confirmInitiativeChoice',
  'continueActionRoll',
  'spendHealCritical',
  'rerollActionRoll',
  'beginActivation',
  'toggleOfficerAlly',
  'confirmOfficerActivation',
  'cancelOfficerActivation',
  'resolveAbilityChoice',
  'selectAction',
  'cancelActionSelection',
  'toggleOverload',
  'moveActiveUnit',
  'selectAttackTarget',
  'rotateRegionAttack',
  'setRegionAttackOrientation',
  'confirmRegionAttack',
  'selectAreaAttackHexson',
  'toggleMultiTarget',
  'continueAttack',
  'rerollStagedAgility',
  'spendEtherCrystalReroll',
  'setDefenseCriticalStrategy',
  'chooseSealSacrifice',
  'resolveExternalDamage',
  'rerollAreaDefense',
  'confirmAreaTarget',
  'confirmAttack',
  'declareReaction',
  'finishActivation',
  'finishStep11',
  'passStep11GodWindow',
  'resolvePendingDeathSave',
  'placeReturnedUnit',
  'chooseGodChoice',
  'chooseForcedActionTarget',
  'chooseDenialTarget',
  'placeGhostGateUnit',
  'openGhostGatePlacement',
  'chooseGodHex',
  'resolveStrikeShadowTarget',
  'beginEtherealDraw',
  'resolveNextEthereal',
  'chooseEtherealOption',
  'resolveEtherealCopyAttack',
  'confirmEtherealCopySpawn',
  'startWhirlwindMovement',
  'selectWhirlwindForMovement',
  'rollWhirlwindMovement',
  'rotateWhirlwindAfterMove',
  'endTurn',
  'passActivation',
  'finishMatch',
]);

export type ActionWindowRule = {
  /** Какие окна ввода допускают команду; `any` — любое окно. */
  prompts: AgentPromptKind[] | 'any';
  /** Разрешить действие не владельцу текущего окна (защита, настройки). */
  anySeat?: boolean;
  /** Индекс аргумента, который должен совпадать со стороной отправителя. */
  selfSeatArg?: number;
};

/**
 * Окна, в которых разрешено действие. Для не перечисленных здесь команд
 * действует общая проверка: команду может отправить только владелец
 * текущего окна. Список закрывает самые опасные подмены — например,
 * защищающийся не сможет нажать «Продолжить атаку» за атакующего.
 */
export const ACTION_WINDOW_RULES: Partial<Record<string, ActionWindowRule>> = {
  beginActivation: { prompts: ['activationSelect'] },
  selectAction: { prompts: ['actionSelect'] },
  cancelActionSelection: {
    prompts: ['actionSelect', 'attackTarget', 'regionAttack', 'attackConfirm'],
  },
  toggleOverload: {
    prompts: ['actionSelect', 'attackTarget', 'attackConfirm'],
  },
  moveActiveUnit: { prompts: ['movement'] },
  selectAttackTarget: { prompts: ['attackTarget'] },
  rotateRegionAttack: { prompts: ['regionAttack'] },
  setRegionAttackOrientation: { prompts: ['regionAttack'] },
  confirmRegionAttack: { prompts: ['regionAttack'] },
  selectAreaAttackHexson: {
    prompts: ['attackTarget', 'attackConfirm', 'regionAttack'],
  },
  toggleMultiTarget: {
    prompts: ['attackTarget', 'attackConfirm'],
  },
  continueAttack: { prompts: ['attackStage'] },
  rerollStagedAgility: { prompts: ['attackStage'] },
  spendEtherCrystalReroll: {
    prompts: ['attackStage', 'actionRoll', 'areaTarget'],
  },
  setDefenseCriticalStrategy: { prompts: ['attackStage'] },
  chooseSealSacrifice: { prompts: ['attackStage', 'externalDamage'] },
  resolveExternalDamage: { prompts: ['externalDamage'] },
  rerollAreaDefense: { prompts: ['areaTarget'] },
  confirmAreaTarget: { prompts: ['areaTarget'] },
  confirmAttack: { prompts: ['attackConfirm'] },
  declareReaction: {
    prompts: ['attackConfirm', 'reaction', 'selection'],
    anySeat: true,
  },
  finishActivation: {
    prompts: [
      'actionSelect',
      'movement',
      'attackTarget',
      'regionAttack',
      'attackConfirm',
    ],
  },
  passActivation: { prompts: ['activationSelect'] },
  finishStep11: { prompts: ['step11', 'godCard'] },
  resolvePendingDeathSave: { prompts: ['deathSave'] },
  resolveFreeAttackPlan: { prompts: ['freeAttackPlan'] },
  prepareGodCard: { prompts: ['godCard'] },
  playGodCard: { prompts: ['godCard'] },
  cancelGodCard: { prompts: ['godCard'] },
  passGodPriority: { prompts: ['godCard'] },
  passGodReactionWindow: { prompts: ['godCard'] },
  chooseGodChoice: { prompts: ['selection', 'godCard'] },
  chooseForcedActionTarget: { prompts: ['selection', 'godCard'] },
  chooseDenialTarget: { prompts: ['selection', 'godCard'] },
  chooseGodHex: { prompts: ['selection', 'godCard'] },
  resolveStrikeShadowTarget: { prompts: ['selection', 'godCard'] },
  placeGhostGateUnit: { prompts: ['selection', 'ghostGate'] },
  placeReturnedUnit: { prompts: ['selection', 'godCard'] },
  resolveFaithChoice: { prompts: ['selection'] },
  chooseSealFaithDomain: { prompts: ['selection', 'sealFaith'] },
  confirmPotionUse: { prompts: ['potion'] },
  cancelPotionUse: { prompts: ['potion'] },
  resolveLifeConduit: { prompts: ['lifeConduit'] },
  resolveDeathConduit: { prompts: ['deathConduit'] },
  resolveSmokeCharge: { prompts: ['smokeCharge'] },
  resolveForetell: { prompts: ['foretell'] },
  resolveSpoilage: { prompts: ['spoilage'] },
  resolveFeastTransfer: { prompts: ['feast'] },
  selectTakeItemTarget: { prompts: ['takeItem', 'selection'] },
  resolveTakeItem: { prompts: ['takeItem'] },
  cancelTakeItem: { prompts: ['takeItem'] },
  resolveRampageCancel: { prompts: ['rampageCancel'] },
  resolveBellyEmptying: { prompts: ['bellyEmptying'] },
  chooseWhirlwindDomain: { prompts: ['whirlwindDomain', 'selection'] },
  toggleOfficerAlly: { prompts: ['officer'] },
  confirmOfficerActivation: { prompts: ['officer'] },
  cancelOfficerActivation: { prompts: ['officer'] },
  resolveAbilityChoice: { prompts: ['abilityChoice', 'selection'] },
  continueActionRoll: { prompts: ['actionRoll'] },
  spendHealCritical: { prompts: ['actionRoll'] },
  rerollActionRoll: { prompts: ['actionRoll'] },
  resolveFaithActionCancellation: { prompts: ['faithAction'] },
  resolveSurfacePlacement: { prompts: ['surface'] },
  chooseScenarioRole: { prompts: ['scenarioRole'] },
  rollSetupInitiative: { prompts: ['setupInitiative'] },
  chooseAttacker: { prompts: ['setupAttacker'] },
  chooseDeploymentZone: { prompts: ['setupZone'] },
  deployUnit: { prompts: ['deployment'] },
  deployToReserve: { prompts: ['deployment'] },
  deployToFlank: { prompts: ['deployment', 'flankEntry'] },
  openFlankEntry: { prompts: ['deployment', 'flankEntry'] },
  placeFlankUnit: { prompts: ['selection', 'flankEntry'] },
  deployToAmbush: { prompts: ['deployment', 'ambushEntry'] },
  deferAmbush: { prompts: ['ambushEntry'] },
  openAmbushEntry: { prompts: ['ambushEntry'] },
  placeAmbushUnit: { prompts: ['selection'] },
  finishDeployment: { prompts: ['deployment'] },
  confirmMulLink: { prompts: ['mulLink'] },
  chooseHunterMark: { prompts: ['hunterMark'] },
  resolveEtherealCopyAttack: { prompts: ['etherealCopyAttack'] },
  confirmEtherealCopySpawn: { prompts: ['selection'] },
  resolveNextEthereal: { prompts: ['ethereal'] },
  chooseEtherealOption: { prompts: ['ethereal', 'selection'] },
  advancePhase: {
    prompts: [
      'startOfTurn',
      'drawGodCard',
      'initiativeRoll',
      'initiativeAdvance',
      'endOfTurn',
    ],
  },
  rollInitiative: { prompts: ['initiativeRoll'] },
  chooseInitiativeDie: { prompts: ['initiativeChoice'] },
  confirmInitiativeChoice: { prompts: ['initiativeChoice'] },
  endTurn: { prompts: ['endOfTurn'] },
  setDefenseChoice: { prompts: 'any', anySeat: true },
  setCounterDefenseChoice: { prompts: 'any', anySeat: true },
  setPushFreeAttackChoice: { prompts: 'any', anySeat: true },
  setProtectorFreeAttackChoice: { prompts: 'any', anySeat: true },
  setFreeAttackDecision: { prompts: 'any', anySeat: true },
  setFreeAttackTile: { prompts: 'any', anySeat: true },
  moveFreeAttackInOrder: { prompts: 'any', anySeat: true },
  setFreeAttackEvasion: { prompts: 'any', anySeat: true },
  setFreeAttackPolicy: { prompts: 'any', anySeat: true, selfSeatArg: 0 },
  setPrisonerGuardPolicy: { prompts: 'any', anySeat: true, selfSeatArg: 0 },
  convertEtherToFaith: { prompts: 'any', anySeat: true, selfSeatArg: 0 },
  discardEquipment: { prompts: 'any' },
  rotateUnit: { prompts: 'any' },
  resolveDisplacement: { prompts: 'any' },
  attemptDisplacementEvasion: { prompts: 'any' },
  acceptDisplacement: { prompts: 'any' },
  activateTorgvarPortal: { prompts: 'any' },
  finishMatch: { prompts: 'any' },
  startWhirlwindMovement: { prompts: 'any' },
  selectWhirlwindForMovement: { prompts: 'any' },
  rollWhirlwindMovement: { prompts: 'any' },
  rotateWhirlwindAfterMove: { prompts: 'any' },
  resolveWhirlwindHit: { prompts: 'any' },
  resolveNextPendingWhirlwindHit: { prompts: 'any' },
  openGhostGatePlacement: { prompts: 'any' },
  beginEtherealDraw: { prompts: 'any' },
  chooseInvestigateWhirlwind: { prompts: 'any' },
  chooseEquipmentChoice: { prompts: ['selection'] },
  activateFromReserve: { prompts: ['activationSelect'] },
  skipReserveDeployment: { prompts: ['activationSelect'] },
  passStep11GodWindow: { prompts: ['godCard'] },
};

export const isAuthoritativeAction = (action: string): boolean =>
  AUTHORITATIVE_ACTION_NAMES.has(action) &&
  !LOCAL_ONLY_ACTIONS.has(action) &&
  !BLOCKED_ACTIONS.has(action);

export const actionAllowedForWindow = (
  action: string,
  prompt: { player: PlayerId; kind: AgentPromptKind } | null,
  seat: PlayerId,
  args: unknown[],
): boolean => {
  if (!isAuthoritativeAction(action)) return false;
  const rule = ACTION_WINDOW_RULES[action];
  if (
    rule?.selfSeatArg !== undefined &&
    args[rule.selfSeatArg] !== seat
  ) {
    return false;
  }
  if (!prompt) return rule?.prompts === 'any' || !rule;
  if (prompt.player !== seat && !rule?.anySeat) return false;
  if (rule && rule.prompts !== 'any' && !rule.prompts.includes(prompt.kind)) {
    return false;
  }
  return true;
};

export const hasActionWindowRule = (action: string): boolean =>
  ACTION_WINDOW_RULES[action] !== undefined;
