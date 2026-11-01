import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { HEXSON_DIRS, hexKey } from '../src/lib/hex';
import {
  emptyEtherealState,
  makeEtherealDraw,
} from '../src/lib/etherealPhenomena';
import { whirlwindDirectionIndex, whirlwindSymbolPairFor } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { DieFace, DieResult } from '../src/types/game';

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
    moveRun: 6,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const pair = whirlwindSymbolPairFor([
  { id: 'test-a', type: 'attack', face: 'blank' as DieFace },
  { id: 'test-b', type: 'attack', face: 'blank' as DieFace },
] as DieResult[]);

const setup = (() => {
  const centers = [...base.hexsonCenters].map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  });
  for (const center of centers) {
    for (let orientation = 0; orientation < 6; orientation += 1) {
      const direction = whirlwindDirectionIndex(orientation, pair);
      const destination = {
        q: center.q + HEXSON_DIRS[direction].q,
        r: center.r + HEXSON_DIRS[direction].r,
      };
      if (base.hexsonCenters.has(hexKey(destination))) {
        return { center, destination, orientation };
      }
    }
  }
  throw new Error('Не найдены стартовый и конечный Гексоны для Вихря');
})();

const whirlwind = {
  id: 'flow-ww',
  position: setup.center,
  etherCrystals: 3,
  allegiance: null,
  domain: null,
  orientation: setup.orientation,
};
store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: {
    unitId: active.id,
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
    startPosition: active.position,
    startOrientation: 0,
    whirlwindHits: [],
    whirlwindStabilized: [],
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    timeMarkers: 2,
    stateMarkers: [],
    statuses: [],
  })),
  whirlwinds: [whirlwind],
  terrain: new Map(),
  scenarioMarkers: [],
  selectionStack: [],
  logs: [],
  matchFinished: false,
  ethereal: {
    ...emptyEtherealState(),
    deck: [],
    unreturned: ['flow_of_chaos'],
    draws: [makeEtherealDraw('flow_of_chaos', 'positive')],
    context: {
      unitId: active.id,
      player: 'player1',
      whirlwindId: whirlwind.id,
      whirlwindPosition: whirlwind.position,
      source: 'researchSuccess',
      domain: 'torgvar',
      activeUnitId: active.id,
      startPosition: active.position,
      startOrientation: 0,
    },
    resolving: true,
  },
});

const originalRandom = Math.random;
Math.random = () => 0.9;
try {
  store.getState().resolveNextEthereal();
} finally {
  Math.random = originalRandom;
}
let request = [...store.getState().selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
if (!request || request.payload?.stage !== 'vortexTarget') {
  throw new Error('Течение Хаоса не предложило выбрать Вихрь');
}
if (request.kind !== 'hex') {
  throw new Error('Течение Хаоса открыло список, а не выбор на поле');
}
const vortexOption = request.options.find(
  option => option.id === `whirlwind:${whirlwind.id}`,
);
if (!vortexOption) {
  throw new Error('Течение Хаоса не подсветило Вихрь на поле');
}
Math.random = () => 0.9;
try {
  store.getState().chooseEtherealOption(vortexOption.id);
} finally {
  Math.random = originalRandom;
}
request = [...store.getState().selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
if (!request || request.payload?.stage !== 'vortexRotation') {
  throw new Error('Течение Хаоса не предложило повернуть Вихрь');
}
const afterMove = store.getState().whirlwinds[0];
if (hexKey(afterMove.position) !== hexKey(setup.destination)) {
  throw new Error('Течение Хаоса не переместило Вихрь на 1 Гексон');
}
if (!store.getState().logs.some(entry => entry.text.includes('«Течение Хаоса»: бросок'))) {
  throw new Error('Течение Хаоса не записало бросок 2 Кубиков Атаки');
}
const targetOrientation = (setup.orientation + 2) % 6;
store.getState().chooseEtherealOption(String(targetOrientation));
const final = store.getState();
if (final.ethereal.context) {
  throw new Error('Течение Хаоса не завершило эффект');
}
if (final.whirlwinds[0]?.orientation !== targetOrientation) {
  throw new Error('Течение Хаоса не сохранило поворот Вихря');
}
if (final.selectionStack.some(item => item.payload?.purpose === 'ethereal')) {
  throw new Error('Течение Хаоса оставило незакрытый выбор');
}
console.log(
  'Tide of Chaos:',
  final.logs.slice(0, 5).map(entry => entry.text),
);
console.log('OK flow of chaos');
