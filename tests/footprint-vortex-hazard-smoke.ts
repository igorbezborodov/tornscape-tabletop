import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { footprintFor } from '../src/lib/footprint';
import { hexKey, hexsonNeighbors } from '../src/lib/hex';import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { HexCoord } from '../src/types/game';

const store = useGameStore;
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
    health: 30,
    defenseDice: 0,
    moveStep: 1,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const centers = base.hexsonCenters;
const centerCoords = [...centers].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
let from: HexCoord | null = null;
let to: HexCoord | null = null;
let underFootprint: HexCoord | null = null;
for (const candidate of centerCoords) {
  for (const next of hexsonNeighbors(candidate)) {
    if (!centers.has(hexKey(next))) continue;
    const startFootprint = footprintFor('huge', candidate, 0, centers);
    const endFootprint = footprintFor('huge', next, 0, centers);
    const startKeys = new Set(startFootprint.hexsons.map(hexKey));
    const outside = endFootprint.hexsons.find(
      center =>
        centers.has(hexKey(center)) &&
        hexKey(center) !== hexKey(next) &&
        !startKeys.has(hexKey(center)),
    );
    if (outside) {
      from = candidate;
      to = next;
      underFootprint = outside;
      break;
    }
  }
  if (from) break;
}
if (!from || !to || !underFootprint) {
  throw new Error('Не найдено положение Огромной с Вихрем/ландшафтом под следом');
}

const makeState = (options: {
  whirlwinds?: ReturnType<typeof createWhirlwind>[];
  terrain?: Map<string, { type: 'flame'; coverBonus: number }>;
}) => ({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === active.id) {
      return {
        ...unit,
        position: from,
        size: 'huge' as const,
        orientation: 0,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 30,
        maxHp: 30,
        movement: 1,
        runMovement: 2,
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
  terrain: options.terrain ?? new Map(),
  whirlwinds: options.whirlwinds ?? [],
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

// Вихрь стоит в Гексоне, который входит в след Огромной только после хода.
const vortex = createWhirlwind(underFootprint, { domain: 'torgvar' });
store.setState(makeState({ whirlwinds: [vortex] }));
store.getState().beginActivation(active.id);
store.getState().selectAction('step');
if (!store.getState().moveActiveUnit(to, [from, to])) {
  throw new Error('Ход Огромной к Вихрю под следом не принят');
}
let state = store.getState();
console.log(
  'huge vortex',
  state.activation?.whirlwindHits,
  state.logs.slice(0, 7).map(entry => entry.text),
);
if (!(state.activation?.whirlwindHits ?? []).includes(vortex.id)) {
  throw new Error('Вихрь под следом Огромной не вызвал Попадание');
}

// Опасный ландшафт стоит в Гексоне под следом, но не под якорем.
const hazardHex = underFootprint;
store.setState(
  makeState({
    terrain: new Map([[hexKey(hazardHex), { type: 'flame' as const, coverBonus: 0 }]]),
  }),
);
store.getState().beginActivation(active.id);
store.getState().selectAction('step');
if (!store.getState().moveActiveUnit(to, [from, to])) {
  throw new Error('Ход Огромной к опасному ландшафту под следом не принят');
}
state = store.getState();
const moved = state.units.find(unit => unit.id === active.id)!;
console.log(
  'huge hazard',
  moved.stateMarkers,
  state.activation?.hazardsTriggered,
  state.logs.slice(0, 7).map(entry => entry.text),
);
if (!state.activation?.hazardsTriggered.includes('flame')) {
  throw new Error('Опасный ландшафт под следом Огромной не сработал');
}

console.log('OK huge footprint triggers vortex and hazard');
