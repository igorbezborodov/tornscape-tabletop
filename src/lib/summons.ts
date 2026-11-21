import type { HexCoord, PlayerId, RosterUnitInput, Unit } from '../types/game';
import { unitFromRoster } from './unitFactory';

/** Поля состояния, нужные проверке активных призывов. */
type SummonState = { units: Unit[] };

let summonCounter = 0;
const summonKindByTemplate: Record<string, string> = {
  'summon-alraune': 'alraune',
  'summon-untoten': 'untoten',
  'summon-thornling': 'thornling',
  'summon-marauder': 'marauder',
  'summon-succubus': 'succubus',
  'summon-vepr-razgula': 'veprRazgula',
};

export const makeSummonedUnit = (
  template: RosterUnitInput,
  player: PlayerId,
  position: HexCoord,
  name = template.name,
  summoned?: Unit['summoned'],
): Unit => {
  summonCounter += 1;
  const unit = unitFromRoster(template, player, position, summonCounter);
  return {
    ...unit,
    id: `summon-${Date.now()}-${summonCounter}`,
    name,
    position,
    deployed: true,
    reserve: false,
    activated: true,
    timeMarkers: 0,
    hp: template.maxHp,
    maxHp: template.maxHp,
    summoned:
      summoned ??
      ({
        kind: summonKindByTemplate[template.id] ?? 'summon',
      } satisfies Unit['summoned']),
  };
};

/** Трансформация на месте: сохраняет владельца, позицию и нужные Маркеры. */
export const makeTransformedUnit = (
  template: RosterUnitInput,
  source: Unit,
  position: HexCoord,
  options: { hp?: number; keepMarkers?: boolean } = {},
): Unit => {
  const transformed = makeSummonedUnit(
    template,
    source.player,
    position,
    template.name,
  );
  return {
    ...transformed,
    summoned: undefined,
    transformed: true,
    // Правило Трансформации: новая Миниатюра считается активированной
    // в этом Ходу.
    activated: true,
    timeMarkers: 0,
    orientation: source.orientation,
    position,
    hp: Math.max(0, options.hp ?? template.maxHp),
    maxHp: template.maxHp,
    stateMarkers: options.keepMarkers ? [...source.stateMarkers] : [],
    statuses: options.keepMarkers ? [...source.statuses] : [],
    isLeader: source.isLeader,
    scenarioRole: source.scenarioRole,
    scenarioArtifact: source.scenarioArtifact,
    linkGroupId: undefined,
    linkRole: undefined,
    coActivationGroupId: undefined,
  };
};

/** Живые призывы указанного вида, которыми управляет игрок. */
export const activeSummonsOf = (
  units: Unit[],
  player: PlayerId,
  kind: string,
  sourceUnitId?: string,
): Unit[] =>
  units.filter(
    unit =>
      unit.player === player &&
      unit.summoned?.kind === kind &&
      unit.hp > 0 &&
      !unit.dead &&
      (!sourceUnitId || unit.summoned.sourceUnitId === sourceUnitId),
  );

/** У Монаха-Габриэлита есть подконтрольная призванная миниатюра. */
export const sourceHasActiveSummon = (state: SummonState, sourceId: string): boolean => {
  const source = state.units.find(unit => unit.id === sourceId);
  if (!source) return false;
  return state.units.some(
    unit =>
      unit.player === source.player &&
      unit.hp > 0 &&
      !unit.dead &&
      unit.summoned?.dependsOnSource === true &&
      unit.summoned.sourceUnitId === sourceId,
  );
};
