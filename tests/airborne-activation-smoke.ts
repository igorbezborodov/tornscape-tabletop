/**
 * Миниатюра «в небе» остаётся в очереди Фазы IV: иначе после активации
 * остальных миниатюр Фаза завершалась, и «Удар с небес» было уже не сыграть.
 */
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type { RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [unit('air-enemy')],
  [unit('air-ground'), unit('air-unit')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const neighbor = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const enemy = base.units.find(entry => entry.name === 'air-enemy')!;
const ground = base.units.find(entry => entry.name === 'air-ground')!;
const airborne = base.units.find(entry => entry.name === 'air-unit')!;

useGameStore.setState({
  ...base,
  units: base.units.map(entry => {
    if (entry.id === enemy.id) {
      return {
        ...entry,
        position: { q: center.q - 3, r: center.r + 1 },
        deployed: true,
        reserve: false,
        activated: true,
        hp: 5,
        maxHp: 5,
      };
    }
    if (entry.id === ground.id) {
      return {
        ...entry,
        position: center,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 5,
        maxHp: 5,
      };
    }
    return {
      ...entry,
      position: neighbor,
      deployed: false,
      reserve: false,
      airborne: true,
      airborneOrigin: { ...neighbor },
      activated: false,
      hp: 5,
      maxHp: 5,
      attackTiles: [
        {
          id: 'air-strike',
          name: 'УДАР С НЕБЕС',
          kind: 'special',
          timeCost: 2,
          range: 2,
          description: 'Приземление в пределах 2 Гексонов от точки взлёта.',
        },
      ],
    };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [] },
  godReactionWindow: null,
  selectionStack: [],
  logs: [],
});

const before = promptFor(useGameStore.getState());
if (
  before?.kind !== 'activationSelect' ||
  !(before.payload?.availableUnitIds as string[] | undefined)?.includes(
    airborne.id,
  )
) {
  throw new Error('Юнит в небе не попал в окно выбора Активации');
}

useGameStore.setState({
  activeUnitId: ground.id,
  activation: {
    unitId: ground.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
    startOrientation: 0,
  },
});

useGameStore.getState().finishActivation();
const after = useGameStore.getState();
if (after.phase !== 'activation') {
  throw new Error(
    `Фаза IV завершилась, хотя юнит в небе ещё не активирован: ${after.phase}`,
  );
}
const afterPrompt = promptFor(after);
if (
  afterPrompt?.kind !== 'activationSelect' ||
  !(afterPrompt.payload?.availableUnitIds as string[] | undefined)?.includes(
    airborne.id,
  )
) {
  throw new Error('После завершения Активации юнит в небе пропал из очереди');
}

console.log('OK: юнит в небе остаётся в очереди Фазы IV');
