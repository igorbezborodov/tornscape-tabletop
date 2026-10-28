import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import type { MiniSize } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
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

for (const size of ['big', 'huge'] as MiniSize[]) {
  store.setState({
    ...base,
    setupStage: 'deployment',
    phase: 'startOfTurn',
    currentPlayer: 'player1',
    deployingPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(unit =>
      unit.id === p1.id
        ? {
            ...unit,
            size,
            orientation: 0,
            deployed: false,
            reserve: false,
            position: base.grid[0]!,
          }
        : { ...unit, deployed: false, reserve: false },
    ),
    deploymentZones: base.deploymentZones,
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    ethereal: emptyEtherealState(),
    pendingTakeItem: null,
    pendingSurface: null,
    godStack: [],
    godPriority: null,
    pendingGodCard: null,
    matchFinished: false,
  });
  const state = store.getState();
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== 'deployment') {
    throw new Error(`${size}: не открылось окно расстановки`);
  }
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) {
    throw new Error(`${size}: нет команд расстановки`);
  }
  const deploy = commands.find(
    command => command.type === 'deployUnit',
  );
  const reserve = commands.find(
    command => command.type === 'deployToReserve',
  );
  if (!deploy && !reserve) {
    throw new Error(`${size}: нет ни выставления, ни Резерва`);
  }
  if (!applyAgentCommand(deploy ?? reserve!)) {
    throw new Error(`${size}: команда расстановки не применилась`);
  }
  const after = store.getState().units.find(unit => unit.id === p1.id)!;
  if (!after.deployed && !after.reserve) {
    throw new Error(`${size}: миниатюра не выставлена и не в Резерве`);
  }
}

console.log('OK: расстановка Больших и Огромных миниатюр');
