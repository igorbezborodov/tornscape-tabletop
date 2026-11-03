/**
 * Бот должен выбирать тактический Гекс выхода с фланга/из засады,
 * а не первый попавшийся вариант.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import type { AgentPrompt } from '../src/agent/types';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: tag === 'p1' ? 'Фланкер' : 'Цель',
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(
      whirlwind => hexKey(whirlwind.position) === hexKey(hex),
    ),
);
if (plainHexes.length < 6) throw new Error('Не найдены свободные гексы');
const current = plainHexes[0]!;
const near = plainHexes.find(hex => hexDistance(current, hex) === 2)!;
const far = plainHexes.find(hex => hexDistance(current, hex) >= 5)!;
if (!near || !far) throw new Error('Не найдены ближний и дальний гексы');

const unit = {
  ...p1,
  deployed: true,
  reserve: false,
  position: current,
  attackTiles: [
    {
      id: 'test-melee',
      name: 'Атака Ближнего Боя',
      kind: 'meleeAttack' as const,
      timeCost: 1,
      range: 1,
      damage: 1,
      pool: { attack: 2, agility: 0, mastery: 0 },
    },
  ],
  statuses: [],
  stateMarkers: [],
};
const enemy = {
  ...p2,
  deployed: true,
  reserve: false,
  position: near,
  attackTiles: [],
  statuses: [],
  stateMarkers: [],
};
store.setState({
  ...base,
  units: [unit, enemy],
  setupStage: 'complete',
  phase: 'endOfTurn',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingFlankEntry: null,
  selectionStack: [],
  matchFinished: false,
} as never);

const makePrompt = (purpose: 'flankEntry' | 'ambushEntry'): AgentPrompt => ({
  id: `selection-${purpose}`,
  kind: 'selection',
  player: 'player1',
  title: purpose,
  required: true,
  options: [
    { id: hexKey(far!), label: 'Дальний' },
    { id: hexKey(near!), label: 'Ближний' },
  ],
  payload: { purpose, unitId: unit.id },
});
const state = store.getState();
for (const purpose of ['flankEntry', 'ambushEntry'] as const) {
  const prompt = makePrompt(purpose);
  const commands = prompt.options.map(option => ({
    type: 'promptOption' as const,
    optionId: option.id,
  }));
  const decision = createHeuristicPolicy(3, undefined, 'hard', 'aggressive')({
    state,
    observation: observationFor(state, 'player1'),
    prompt,
    commands,
  });
  if (
    decision?.command.type !== 'promptOption' ||
    decision.command.optionId !== hexKey(near!)
  ) {
    throw new Error(
      `${purpose}: бот выбрал не ближний тактический Гекс: ${JSON.stringify(decision?.command)}`,
    );
  }
}

/** 2. При расстановке выбирается фланг, если обычная позиция хуже. */
const eastZone = base.deploymentZones.find(zone => zone.id === 'east')!;
const deployEnemy = {
  ...p2,
  deployed: true,
  reserve: false,
  position: eastZone.hexsons[0] ?? base.grid[0]!,
  attackTiles: [],
  statuses: [],
  stateMarkers: [],
};
const flankUnit = {
  ...p1,
  abilities: [{ name: 'АТАКА С ФЛАНГА', text: '' }],
  attackTiles: [
    {
      id: 'test-melee',
      name: 'Атака Ближнего Боя',
      kind: 'meleeAttack' as const,
      timeCost: 1,
      range: 1,
      damage: 1,
      pool: { attack: 2, agility: 0, mastery: 0 },
    },
  ],
  deployed: false,
  reserve: false,
  flankReady: false,
  ambushReady: false,
  statuses: [],
  stateMarkers: [],
};
store.setState({
  ...base,
  deploymentZones: base.deploymentZones.map(zone => ({
    ...zone,
    player: zone.id === 'west' ? 'player1' : 'player2',
  })),
  units: [flankUnit, deployEnemy],
  setupStage: 'deployment',
  phase: 'deployment',
  currentPlayer: 'player1',
  deployingPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingTakeItem: null,
  pendingFeast: null,
  selectionStack: [],
  matchFinished: false,
} as never);
const deployState = store.getState();
const deployPrompt = promptFor(deployState);
if (!deployPrompt || deployPrompt.kind !== 'deployment') {
  throw new Error(`Не открылось окно расстановки: ${deployPrompt?.kind}`);
}
const deployCommands = legalCommandsFor(deployState, deployPrompt.player);
const deployDecision = createHeuristicPolicy(
  3,
  undefined,
  'hard',
  'aggressive',
)({
  state: deployState,
  observation: observationFor(deployState, 'player1'),
  prompt: deployPrompt,
  commands: deployCommands,
});
if (
  deployDecision?.command.type !== 'deployToFlank' ||
  deployDecision.command.unitId !== flankUnit.id
) {
  throw new Error(
    `Бот не выбрал фланг при плохой обычной позиции: ${JSON.stringify(deployDecision?.command)}`,
  );
}

console.log('agent-infiltration-smoke: ok');
