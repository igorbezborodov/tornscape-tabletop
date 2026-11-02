/**
 * Опустевший Эфирный Вихрь не должен оставаться на поле и не должен
 * запускать эффекты. В сценарии 15 стартовые Вихри остаются как цели захвата,
 * но их эффекты при 0 Эфира тоже не срабатывают.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';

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

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const plain = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const center = plain.find(hex =>
  hexNeighbors(hex).some(next => plain.some(cell => hexKey(cell) === hexKey(next))),
)!;
const nearHex = hexNeighbors(center).find(next =>
  plain.some(cell => hexKey(cell) === hexKey(next)),
)!;

const setup = (unitPosition: typeof center, vortex = createWhirlwind(center, {
  domain: 'torgvar',
  etherCrystals: 1,
})) => {
  useGameStore.setState({
    units: base.units.map(unit => {
      if (unit.id === active.id) {
        return {
          ...unit,
          position: unitPosition,
          deployed: true,
          reserve: false,
          activated: false,
          hp: 10,
          maxHp: 10,
          timeMarkers: 2,
          stateMarkers: [],
          statuses: [],
        };
      }
      if (unit.id === enemy.id) {
        return {
          ...unit,
          deployed: true,
          reserve: false,
          position: { q: 40, r: -40 },
        };
      }
      return { ...unit, deployed: false, reserve: false };
    }),
    terrain: new Map(),
    whirlwinds: [vortex],
    ethereal: { ...emptyEtherealState(), deck: [], unreturned: [] },
    scenarioMarkers: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
};

// Опустевший Вихрь, эффекты которого уже получены: после Исследования
// с последним Кристаллом он сразу убирается.
{
  const vortex = createWhirlwind(center, {
    domain: 'torgvar',
    etherCrystals: 1,
  });
  setup(nearHex, vortex);
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    useGameStore.getState().beginActivation(active.id);
    useGameStore.setState(state => ({
      activation: state.activation
        ? { ...state.activation, whirlwindHits: [vortex.id] }
        : null,
    }));
    useGameStore.getState().selectAction('investigate');
    const request = useGameStore
      .getState()
      .selectionStack.find(item => item.payload?.purpose === 'investigateWhirlwind');
    if (!request) throw new Error('Выбор Вихря не открылся');
    useGameStore.getState().chooseInvestigateWhirlwind(request.options[0]!.id);
    useGameStore.getState().continueActionRoll();
  } finally {
    Math.random = originalRandom;
  }
  const state = useGameStore.getState();
  if (state.whirlwinds.some(item => item.id === vortex.id)) {
    throw new Error('Опустевший Вихрь остался на поле');
  }
}

// Вихрь с 0 Эфира не должен запускать эффект при начале Активации.
{
  const vortex = createWhirlwind(center, {
    domain: 'torgvar',
    etherCrystals: 0,
  });
  setup(center, vortex);
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    useGameStore.getState().beginActivation(active.id);
  } finally {
    Math.random = originalRandom;
  }
  const state = useGameStore.getState();
  if (state.ethereal.context || state.ethereal.draws.length > 0) {
    throw new Error('Вихрь без Эфира запустил Карты Эфирных Явлений');
  }
}

console.log('whirlwind-depleted-smoke: ok');
