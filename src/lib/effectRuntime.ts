import type { MiniStatus, StateMarker } from '../types/game';
import type {
  EffectDefinition,
  EffectOperation,
  EffectRuntimeContext,
} from '../types/effects';

const normalize = (value: string): string =>
  value
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const effectConditionMatches = (
  effect: EffectDefinition,
  context: EffectRuntimeContext,
): boolean => {
  const condition = effect.condition;
  if (!condition) return true;

  if (condition.attackKind && condition.attackKind !== context.attackKind) return false;
  if (condition.damageType && condition.damageType !== context.damageType) return false;
  if (condition.ether !== undefined && condition.ether !== context.ether) return false;
  if (condition.maxRange !== undefined && (context.range ?? 0) > condition.maxRange) {
    return false;
  }
  if (
    condition.targetWounded !== undefined &&
    condition.targetWounded !== context.targetWounded
  ) {
    return false;
  }
  if (condition.targetStatus) {
    const statuses: MiniStatus[] = context.targetStatuses ?? [];
    if (!statuses.includes(condition.targetStatus)) return false;
  }
  if (
    condition.stateMarker &&
    !(context.targetStateMarkers ?? []).includes(condition.stateMarker)
  ) {
    return false;
  }

  const keywords = (context.targetKeywords ?? []).map(normalize);
  if (condition.targetKeyword) {
    const wanted = normalize(condition.targetKeyword);
    if (!keywords.some(keyword => keyword.includes(wanted))) return false;
  }
  if (condition.targetNotKeyword) {
    const unwanted = normalize(condition.targetNotKeyword);
    if (keywords.some(keyword => keyword.includes(unwanted))) return false;
  }

  return true;
};

/** Все операции эффектов, сработавших в указанном окне. */
export const effectOperationsFor = (
  effects: EffectDefinition[] | undefined,
  context: EffectRuntimeContext,
): EffectOperation[] => {
  if (!effects || effects.length === 0) return [];
  return effects
    .filter(effect => effect.trigger === context.trigger || effect.trigger === 'passive')
    .filter(effect => effectConditionMatches(effect, context))
    .flatMap(effect => effect.operations);
};

export const poolBonusFromOperations = (
  operations: EffectOperation[],
): { attack: number; mastery: number; defense: number; agility: number } => {
  const bonus = { attack: 0, mastery: 0, defense: 0, agility: 0 };
  for (const operation of operations) {
    if (operation.op !== 'pool') continue;
    bonus[operation.pool] += operation.amount;
  }
  return bonus;
};

export const rerollsFromOperations = (
  operations: EffectOperation[],
): { attackerStep4: number; defenderStep5: number; defenderStep8: number; attackerStep9: number } => {
  const rerolls = {
    attackerStep4: 0,
    defenderStep5: 0,
    defenderStep8: 0,
    attackerStep9: 0,
  };
  for (const operation of operations) {
    if (operation.op !== 'reroll') continue;
    if (operation.step === 4) rerolls.attackerStep4 += operation.count;
    if (operation.step === 5) rerolls.defenderStep5 += operation.count;
    if (operation.step === 8) rerolls.defenderStep8 += operation.count;
    if (operation.step === 9) rerolls.attackerStep9 += operation.count;
  }
  return rerolls;
};

export const damageBonusFromOperations = (operations: EffectOperation[]): number =>
  operations
    .filter((operation): operation is Extract<EffectOperation, { op: 'damage' }> =>
      operation.op === 'damage',
    )
    .reduce((sum, operation) => sum + operation.amount, 0);

export const healAmountFromOperations = (operations: EffectOperation[]): number =>
  operations
    .filter((operation): operation is Extract<EffectOperation, { op: 'heal' }> =>
      operation.op === 'heal',
    )
    .reduce((sum, operation) => sum + operation.amount, 0);

export const markersFromOperations = (operations: EffectOperation[]): StateMarker[] =>
  operations
    .filter((operation): operation is Extract<EffectOperation, { op: 'stateMarker' }> =>
      operation.op === 'stateMarker',
    )
    .map(operation => operation.marker);

export const statusesFromOperations = (operations: EffectOperation[]): MiniStatus[] =>
  operations
    .filter((operation): operation is Extract<EffectOperation, { op: 'status' }> =>
      operation.op === 'status',
    )
    .map(operation => operation.status);
