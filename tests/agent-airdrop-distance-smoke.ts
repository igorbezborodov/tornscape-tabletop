/**
 * «Удар с небес» должен использовать дальность: бот выбирает площадку
 * на расстоянии 2 Гексонов от точки взлёта, а не рядом с ней.
 */
import { useGameStore } from '../src/store/gameStore';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { hexKey, hexsonDistance, hexsonNeighbors } from '../src/lib/hex';
import type { AgentPrompt } from '../src/agent/types';
import type { HexCoord, RosterUnitInput } from '../src/types/game';

const airborneUnit = (id: string): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});

useGameStore.getState().startGameWithRosters(
  [airborneUnit('p1')],
  [airborneUnit('p2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const unit = base.units.find(item => item.player === 'player2')!;
const enemy = base.units.find(item => item.player === 'player1')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q: q!, r: r! };
});
const origin = centers[Math.floor(centers.length / 2)]!;
const neighbours = hexsonNeighbors(origin).filter(center =>
  base.hexsonCenters.has(hexKey(center)),
);
const inside = neighbours[0]!;
const outside =
  neighbours.find(center => hexKey(center) !== hexKey(inside))!;
if (!outside) throw new Error('Не найдены соседние Гексоны для приземления');
const farthest = centers
  .filter(center => hexsonDistance(origin, center) > 1.5)
  .sort(
    (a, b) =>
      hexsonDistance(origin, b) - hexsonDistance(origin, a),
  )[0];
if (!farthest) {
  throw new Error('Не найдена площадка на дистанции 2 Гексона');
}

const zones = [
  {
    id: 'west' as const,
    player: 'player1' as const,
    label: 'Западная',
    hexsons: [origin],
  },
  {
    id: 'east' as const,
    player: 'player2' as const,
    label: 'Восточная',
    hexsons: [inside],
  },
];
useGameStore.setState({
  ...base,
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [],
  deploymentZones: zones,
  units: base.units.map(item =>
    item.id === unit.id
      ? {
          ...item,
          deployed: false,
          reserve: false,
          airborne: true,
          airborneOrigin: origin,
          position: origin,
          hp: 5,
          maxHp: 5,
          stateMarkers: [],
          statuses: [],
        }
      : item.id === enemy.id
        ? { ...item, deployed: false, reserve: false }
        : item,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: null,
  activation: null,
  selectionStack: [],
  pendingAbilityChoice: null,
  reachable: [],
  logs: [],
  matchFinished: false,
} as never);

const state = useGameStore.getState();
const prompt: AgentPrompt = {
  id: 'test-airdrop',
  kind: 'abilityChoice',
  player: 'player2',
  title: 'Удар с небес',
  required: true,
  options: [
    { id: hexKey(inside), label: 'Рядом' },
    { id: hexKey(outside), label: 'Соседний' },
    { id: hexKey(farthest), label: 'Впереди' },
  ],
  payload: {
    unitId: unit.id,
    specialPayload: { category: 'airdrop', actionId: 'test-airdrop' },
  },
};
const airdropCommands = [
  { type: 'promptOption' as const, optionId: hexKey(inside) },
  { type: 'promptOption' as const, optionId: hexKey(outside) },
  { type: 'promptOption' as const, optionId: hexKey(farthest) },
];
const decision = createHeuristicPolicy(1, undefined, 'hard', 'balanced')({
  state,
  observation: observationFor(state, 'player2'),
  prompt,
  commands: airdropCommands,
});
if (
  decision?.command.type !== 'promptOption' ||
  decision.command.optionId !== hexKey(farthest)
) {
  throw new Error(
    `Бот выбрал приземление ${JSON.stringify(decision?.command)} вместо дальней площадки`,
  );
}

console.log('OK: ««Удар с небес» использует дальность 2 Гексона');
