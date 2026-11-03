/**
 * Расстановка: миниатюры, у которых «Исследовать» даёт больше одного
 * кубика, ставятся ближе к Эфирным Вихрям.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { hexKey, hexsonDistance, hexsonNeighbors, hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const investigate: ActionTile = {
  id: 'investigate',
  name: 'ИССЛЕДОВАТЬ',
  kind: 'investigate',
  timeCost: 1,
  range: 1,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const unit = (id: string, extra: Partial<RosterUnitInput> = {}): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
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

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('scout', { attackTiles: [investigate] })],
  [unit('enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const p1Zone = zones.find(zone => zone.player === 'player1')!;
const scout = base.units.find(entry => entry.name === 'scout')!;
const enemy = base.units.find(entry => entry.name === 'enemy')!;
const gridKeys = new Set(base.grid.map(hexKey));
const zoneCenters = new Set(p1Zone.hexsons.map(hexKey));
const whirlwindPosition = p1Zone.hexsons.find(center =>
  hexsonNeighbors(center).some(neighbor =>
    zoneCenters.has(hexKey(neighbor)) && gridKeys.has(hexKey(neighbor)),
  ),
)!;

store.setState({
  ...base,
  setupStage: 'deployment',
  phase: 'startOfTurn',
  currentPlayer: 'player1',
  deployingPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  deploymentZones: zones,
  units: base.units.map(entry =>
    entry.id === scout.id
      ? { ...entry, deployed: false, reserve: false, position: base.grid[0]! }
      : { ...entry, deployed: false, reserve: false },
  ),
  whirlwinds: [
    {
      id: 'investigate-ww',
      position: whirlwindPosition,
      etherCrystals: 3,
      allegiance: null,
      domain: null,
      orientation: 0,
    },
  ],
  terrain: new Map(),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const prompt = promptFor(store.getState());
if (!prompt || prompt.kind !== 'deployment') {
  throw new Error('Не открылось окно расстановки');
}
const commands = legalCommandsFor(store.getState(), 'player1');
const policy = createHeuristicPolicy(1, undefined, 'normal', 'balanced');
const decision = policy({
  state: store.getState(),
  observation: { player: 'player1' } as never,
  prompt,
  commands,
});
if (!decision || decision.command.type !== 'deployUnit') {
  throw new Error(
    `Бот не выбрал выставление исследователя: ${JSON.stringify(decision?.command ?? null)}`,
  );
}
const chosen = decision.command.hex;
const chosenHexson = hexsonOf(chosen, store.getState().hexsonCenters);
const distance = hexsonDistance(whirlwindPosition, chosenHexson);
if (distance !== 1) {
  throw new Error(
    `Исследователь выставлен на ${hexKey(chosen)} (${distance} Гексонов от Вихря), ожидался соседний Гексон`,
  );
}

console.log('OK: исследователь с 2 кубиками ставится к Вихрю');
