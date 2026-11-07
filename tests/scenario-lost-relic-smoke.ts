import { existsSync } from 'node:fs';
import path from 'node:path';
import { markerPushCandidates } from '../src/lib/movementRules';
import { footprintFor } from '../src/lib/footprint';
import { generateHexsonGrid, hexesOfHexson, hexKey } from '../src/lib/hex';
import { useGameStore, relicForStateMarker } from '../src/store/gameStore';
import type {
  ActionTile,
  ScenarioArtifactId,
  ScenarioMarker,
  StateMarker,
} from '../src/types/game';

// «Утерянная Реликвия»: закрытые хранилища и Торгвар-Реликвия.

for (const asset of [
  'public/scenario/marker.png',
  'public/scenario/torgvar-marker.png',
]) {
  if (!existsSync(path.resolve(asset))) {
    throw new Error(`Не найден ассет сценария 2: ${asset}`);
  }
}

const mapping: Array<[StateMarker, ScenarioArtifactId]> = [
  ['burning', 'livingMetalShield'],
  ['bleeding', 'bloodStone'],
  ['stunned', 'skyWings'],
  ['poisoned', 'obfuscationSphere'],
  ['slowed', 'ringOfFour'],
  ['panic', 'doomBlade'],
];
for (const [state, artifact] of mapping) {
  if (relicForStateMarker(state) !== artifact) {
    throw new Error(
      `Сценарий 2: для «${state}» ожидалась Реликвия ${artifact}, получена ${relicForStateMarker(state)}`,
    );
  }
}

useGameStore.getState().startGameWithRosters(
  [
    {
      id: 'relic-p1',
      slug: 'relic-p1',
      name: 'Искатель',
      factionSlug: 'relic-test',
      size: 'infantry',
      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 1, agility: 0 },
      attackTiles: [],
      points: 20,
    },
  ],
  [
    {
      id: 'relic-p2',
      slug: 'relic-p2',
      name: 'Страж',
      factionSlug: 'relic-test',
      size: 'infantry',
      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 1, agility: 0 },
      attackTiles: [],
      points: 20,
    },
  ],
  { scenario: 'lostRelic', hazard: 'none' },
);
const base = useGameStore.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const cacheMarker: ScenarioMarker = {
  id: 'test-relic-cache',
  kind: 'portable',
  position: { q: 0, r: 0 },
  owner: null,
  carrierUnitId: null,
  revealed: false,
  relicDomain: 'torgvar',
};
useGameStore.setState({
  ...base,
  units: base.units.map(item => ({ ...item, deployed: false, reserve: true })),
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  pendingAbilityChoice: {
    id: 'relicPlacement',
    unitId: unit.id,
    player: unit.player,
    title: 'Размещение хранилища',
    description: 'Выберите Гекс.',
    options: [{ id: '10,-1', label: 'Гекс 10,-1' }],
    payload: { marker: cacheMarker },
  },
});
useGameStore.getState().resolveAbilityChoice('10,-1');
const placed = useGameStore
  .getState()
  .scenarioMarkers.find(marker => marker.id === cacheMarker.id);
if (!placed || placed.position.q !== 10 || placed.position.r !== -1) {
  throw new Error('Сценарий 2: хранилище не размещено в выбранном Гексе');
}
if (placed.relicDomain !== 'torgvar' || placed.revealed !== false) {
  throw new Error('Сценарий 2: потеряны закрытость или сторона Торгвара');
}

// Выбор Гекса при выталкивании маркера также применяется на поле.
const pushedMarker: ScenarioMarker = {
  id: 'test-pushed-marker',
  kind: 'portable',
  position: { q: 8, r: -5 },
  owner: null,
  carrierUnitId: null,
  revealed: false,
  relicDomain: 'rouna',
};
useGameStore.setState(state => ({
  ...state,
  pendingAbilityChoice: {
    id: 'markerPush',
    unitId: unit.id,
    player: unit.player,
    title: 'Выталкивание маркера',
    description: 'Выберите Гекс.',
    options: [{ id: '12,3', label: 'Гекс 12,3' }],
    payload: { marker: pushedMarker },
  },
}));
useGameStore.getState().resolveAbilityChoice('12,3');
const pushedResult = useGameStore
  .getState()
  .scenarioMarkers.find(marker => marker.id === pushedMarker.id);
if (
  !pushedResult ||
  pushedResult.position.q !== 12 ||
  pushedResult.position.r !== 3
) {
  throw new Error('Сценарий 2: вытолкнутый маркер не перемещён в выбранный Гекс');
}

// Большая миниатюра выталкивает маркер и получает все ближайшие варианты,
// причём занятый другим маркером Гекс исключается.
const grid = generateHexsonGrid(7);
const center = { q: 10, r: -1 };
const marker: ScenarioMarker = {
  id: 'push-test-marker',
  kind: 'portable',
  position: center,
  owner: null,
  carrierUnitId: null,
  revealed: false,
  relicDomain: 'rouna',
};
const pushState = {
  hexsonCenters: grid.hexsonCenters,
  units: [],
  terrain: new Map(),
  scenarioMarkers: [marker],
  whirlwinds: [],
  poisonClouds: [],
  deploymentZones: [],
};
const bigFootprint = footprintFor(
  'big',
  center,
  0,
  grid.hexsonCenters,
);
const footprintKeys = new Set(hexesOfHexson(center).map(hexKey));
const options = markerPushCandidates(
  pushState,
  [],
  bigFootprint,
  marker,
);
if (options.length < 2) {
  throw new Error('Сценарий 2: для Большой миниатюры нет нескольких вариантов выталкивания');
}
if (options.some(option => footprintKeys.has(hexKey(option)))) {
  throw new Error('Сценарий 2: маркер предлагается вытолкнуть внутрь следа миниатюры');
}
const blockedOption = options[0]!;
const optionsWithSecondMarker = markerPushCandidates(
  {
    ...pushState,
    scenarioMarkers: [
      marker,
      {
        ...marker,
        id: 'push-test-marker-2',
        position: blockedOption,
      },
    ],
  },
  [],
  bigFootprint,
  marker,
);
if (optionsWithSecondMarker.some(option => hexKey(option) === hexKey(blockedOption))) {
  throw new Error('Сценарий 2: два маркера могут попасть в один Гекс');
}

// Открытие Торгвар-маркера: Кубик Состояний выбирает Реликвию.
{
  const takeTile: ActionTile = {
    id: 'take-test',
    name: 'ВЗЯТЬ ПРЕДМЕТ',
    kind: 'takeItem',
    timeCost: 1,
    range: 1,
  };
  const build = (id: string, name: string) => ({
    id,
    slug: id,
    name,
    factionSlug: 'relic-open-test',
    size: 'infantry' as const,
    maxHp: 10,
    movement: 3,
    runMovement: 6,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [takeTile],
    points: 20,
  });
  useGameStore
    .getState()
    .startGameWithRosters(
      [build('open-p1', 'Искатель')],
      [build('open-p2', 'Страж')],
      { scenario: 'lostRelic', hazard: 'none' },
    );
  const base = useGameStore.getState();
  const unit = base.units.find(item => item.player === 'player1')!;
  const markerPosition = { q: unit.position.q + 1, r: unit.position.r };
  const marker: ScenarioMarker = {
    id: 'open-torgvar',
    kind: 'portable',
    position: markerPosition,
    owner: null,
    carrierUnitId: null,
    revealed: false,
    relicDomain: 'torgvar',
  };
  useGameStore.setState({
    ...base,
    units: base.units.map((item, index) => ({
      ...item,
      deployed: true,
      reserve: false,
      position: index === 0 ? { q: 10, r: -1 } : { q: 8, r: -1 },
      hp: 10,
      maxHp: 10,
    })),
    scenarioMarkers: [marker],
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    turn: 1,
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  const oldRandom = Math.random;
  Math.random = () => 0;
  try {
    useGameStore.getState().beginActivation(unit.id);
    useGameStore.getState().selectAction('take-test');
    useGameStore.getState().selectTakeItemTarget(marker.id);
    useGameStore.getState().resolveTakeItem();
  } finally {
    Math.random = oldRandom;
  }
  const opened = useGameStore
    .getState()
    .scenarioMarkers.find(item => item.id === marker.id);
  if (
    !opened ||
    opened.revealed !== true ||
    opened.artifactId !== 'obfuscationSphere'
  ) {
    throw new Error(
      'Сценарий 2: бросок Кубика Состояний не открыл нужную Реликвию',
    );
  }
  if (
    useGameStore.getState().units.find(item => item.id === unit.id)
      ?.scenarioArtifact !== 'obfuscationSphere'
  ) {
    throw new Error('Сценарий 2: Реликвия не применилась к носителю');
  }
}

console.log(
  'OK: сценарий 2 — закрытые маркеры, Торгвар-Реликвия, размещение и выталкивание',
);
