import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexPathBetween, hexsonOf } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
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
    health: 10,
    defenseDice: 0,
    moveStep: 12,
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
const gridKeys = new Set(base.grid.map(hexKey));
const centers = new Set(base.hexsonCenters);
const inGrid = (hex: HexCoord) => gridKeys.has(hexKey(hex));

let start: HexCoord | null = null;
let finish: HexCoord | null = null;
let path: HexCoord[] | null = null;
let vortexCenters: HexCoord[] = [];
for (const candidate of base.grid) {
  for (const target of base.grid) {
    const found = hexPathBetween(candidate, target, new Set(), inGrid);
    if (!found || found.length < 6 || found.length > 12) continue;
    const uniqueCenters = [
      ...new Set(
        found
          .map(hex => hexKey(hexsonOf(hex, centers)))
          .filter(key => centers.has(key)),
      ),
    ]
      .map(key => {
        const [q, r] = key.split(',').map(Number);
        return { q, r };
      })
      .filter(center => {
        const startCenter = hexKey(hexsonOf(candidate, centers));
        return center && startCenter !== hexKey(center);
      });
    if (uniqueCenters.length >= 2) {
      start = candidate;
      finish = target;
      path = found;
      vortexCenters = uniqueCenters.slice(0, 2);
      break;
    }
  }
  if (path) break;
}
if (!start || !finish || !path) {
  throw new Error('Не найден путь через два Гексона-центра');
}
const [firstVortex, secondVortex] = vortexCenters.map(center =>
  createWhirlwind(center, { domain: 'torgvar' }),
);

store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === active.id) {
      return {
        ...unit,
        position: start,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 10,
        maxHp: 10,
        movement: 12,
        runMovement: 24,
        timeMarkers: 2,
        stateMarkers: [],
        statuses: [],
        size: 'infantry',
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
  whirlwinds: [secondVortex, firstVortex],
  ethereal: {
    ...emptyEtherealState(),
    deck: ['wandering_fire', 'wandering_fire'],
    unreturned: [],
  },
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
store.getState().beginActivation(active.id);
store.getState().selectAction('step');
const reachable = store.getState().activation?.reachable ?? [];
if (!reachable.some(hex => hexKey(hex) === hexKey(finish))) {
  throw new Error('Конец пути недоступен для ручного маршрута');
}
if (!store.getState().moveActiveUnit(finish, path)) {
  throw new Error('Ручной маршрут через два Вихря не принят');
}
const state = store.getState();
const hits = state.activation?.whirlwindHits ?? [];
console.log('multi-whirlwind hits', hits, 'logs', state.logs.slice(0, 8).map(entry => entry.text));
if (!hits.includes(firstVortex.id) || !hits.includes(secondVortex.id)) {
  throw new Error('Не все Вихри на пути получили Попадание');
}
if (hits.length !== 2) {
  throw new Error(`Ожидалось 2 Вихря, получено ${hits.length}`);
}
const hitLogs = state.logs.filter(entry => entry.text.includes('Попадание в Вихрь'));
if (hitLogs.length < 2) {
  throw new Error('В журнале не отражены оба Попадания');
}

console.log('OK two whirlwinds on one manual path');
