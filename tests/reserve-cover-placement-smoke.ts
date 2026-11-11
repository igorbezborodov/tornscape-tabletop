/**
 * «Удар с небес» и обычное выставление из Резерва не должны разрешать
 * посадку на Гекс/Гексон с Укрытием даже частично.
 */
import {
  reservePlacementAnchors,
  useGameStore,
} from '../src/store/gameStore';
import { footprintAt } from '../src/lib/footprint';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const airdrop: ActionTile = {
  id: 'test-airdrop',
  name: 'УДАР С НЕБЕС',
  kind: 'special',
  timeCost: 2,
  range: 2,
  description: 'Приземление в пределах 2 Гексонов от точки взлёта.',
};

const unit = (id: string, extra: Partial<RosterUnitInput> = {}): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [airdrop],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [{ name: 'ВЫСОКИЙ ПОЛЕТ' }],
  equipment: [],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [unit('airdrop-unit')],
  [unit('airdrop-enemy', { abilities: [], attackTiles: [] })],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const actor = base.units.find(entry => entry.name === 'airdrop-unit')!;
const enemy = base.units.find(entry => entry.name === 'airdrop-enemy')!;
const origin = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const coverHex = hexNeighbors(origin).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const terrain = new Map(base.terrain);
terrain.set(hexKey(coverHex), { type: 'ruins', coverBonus: 0 });

const zones = [
  {
    id: 'west' as const,
    player: 'player1' as const,
    label: 'Западная зона',
    hexsons: [origin],
  },
  {
    id: 'east' as const,
    player: 'player2' as const,
    label: 'Восточная зона',
    hexsons: base.grid.filter(hex => base.hexsonCenters.has(hexKey(hex))).slice(-1),
  },
];

useGameStore.setState({
  ...base,
  terrain,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: actor.id,
  activation: {
    unitId: actor.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: origin,
    startOrientation: 0,
  },
  deploymentZones: zones,
  units: base.units.map(entry => {
    if (entry.id === actor.id) {
      return {
        ...entry,
        position: origin,
        deployed: false,
        reserve: false,
        airborne: true,
        airborneOrigin: { ...origin },
        hp: 5,
        maxHp: 5,
      };
    }
    return {
      ...entry,
      position: { q: origin.q - 3, r: origin.r + 1 },
      deployed: true,
      reserve: false,
      hp: 5,
    };
  }),
  selectionStack: [],
  logs: [],
});

// Обычный Резерв: площадки с Укрытием не предлагаются.
const reserveUnit = {
  ...actor,
  reserve: true,
  airborne: false,
  deployed: false,
};
const anchors = reservePlacementAnchors(
  useGameStore.getState(),
  reserveUnit,
);
for (const anchor of anchors) {
  const footprint = footprintAt(
    reserveUnit,
    anchor,
    useGameStore.getState().hexsonCenters,
  );
  if (
    footprint.hexes.some(
      hex => useGameStore.getState().terrain.get(hexKey(hex))?.type === 'ruins',
    )
  ) {
    throw new Error('Резерв предложил площадку на Укрытии');
  }
}

// «Удар с небес»: вариант с Гексом под Укрытием не попадает в выбор.
useGameStore.getState().selectAction(airdrop.id);
let state = useGameStore.getState();
const choices = state.pendingAbilityChoice?.options ?? [];
if (choices.length === 0) {
  throw new Error('«Удар с небес» не открыл выбор площадки');
}
if (choices.some(option => option.id === hexKey(coverHex))) {
  throw new Error('«Удар с небес» предложил Гекс с Укрытием');
}

// Даже прямой вызов со старым/поддельным Гексом не должен выставить миниатюру.
useGameStore.getState().resolveAbilityChoice(hexKey(coverHex));
state = useGameStore.getState();
const after = state.units.find(entry => entry.id === actor.id)!;
if (!after.airborne || after.deployed || state.pendingAbilityChoice) {
  throw new Error(
    `«Удар с небес» выставил миниатюру на Укрытие: ${JSON.stringify({
      airborne: after.airborne,
      deployed: after.deployed,
      pending: Boolean(state.pendingAbilityChoice),
    })}`,
  );
}

console.log('OK: Укрытие не используется при выставлении из Резерва и Ударе с небес');
