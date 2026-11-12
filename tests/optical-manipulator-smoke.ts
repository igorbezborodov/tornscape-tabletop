/** «Оптический манипулятор» не должен предлагать самого активируемого носителя в роли Контролёра. */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, name: string): RosterUnitInput => ({
  id, slug: id, name, factionSlug: 'test', size: 'infantry', maxHp: 10,
  movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 1 },
  attackTiles: [], points: 30,
});
const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-hadram', 'Хадрам'), unit('p1-controller', 'Контролёр')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const hadram = base.units.find(item => item.name === 'Хадрам')!;
const controller = base.units.find(item => item.name === 'Контролёр')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const allyHex = hexNeighbors(center)[0]!;
const far = base.grid.find(hex => hexNeighbors(center).every(next => hexKey(next) !== hexKey(hex)))!;
store.setState({
  ...base,
  units: base.units.map(item => {
    if (item.id === hadram.id) {
      return {
        ...item, position: center, deployed: true, reserve: false, hp: 10, maxHp: 10,
        timeMarkers: 2, activated: false, stateMarkers: [], statuses: [],
        keywords: [], faithDomains: [], equipment: [],
        abilities: [
          { name: 'ХАДИР-АЙН: ОПТИЧЕСКИЙ МАНИПУЛЯТОР - УР.1', text: '' },
          { name: 'ОПТИЧЕСКИЙ КОНТРОЛЕР', text: '' },
        ],
      };
    }
    if (item.id === controller.id) {
      return {
        ...item, position: allyHex, deployed: true, reserve: false, hp: 10,
        maxHp: 10, timeMarkers: 2, activated: false, stateMarkers: [], statuses: [],
        keywords: [], faithDomains: [], equipment: [],
        abilities: [{ name: 'ОПТИЧЕСКИЙ КОНТРОЛЕР', text: '' }],
      };
    }
    return {
      ...item, position: far, deployed: true, reserve: false, hp: 10,
      maxHp: 10, stateMarkers: [], statuses: [],
    };
  }),
  terrain: new Map(), whirlwinds: [], setupStage: 'complete', phase: 'activation',
  currentPlayer: 'player1', activeUnitId: null, activation: null,
  pendingAbilityChoice: null, selectionStack: [], logs: [], matchFinished: false,
});
store.getState().beginActivation(hadram.id);
const state = store.getState();
if (state.pendingAbilityChoice?.id !== 'hadir') {
  throw new Error('Хадир-айн не открыл выбор модели');
}
const options = state.pendingAbilityChoice.options;
const selfOptions = options.filter(option => option.id === hadram.id);
if (selfOptions.length !== 1) {
  throw new Error(`Сам активируемый юнит предложен ${selfOptions.length} раз`);
}
if (!options.some(option => option.id === controller.id)) {
  throw new Error('Оптический Контролёр не попал в выбор');
}

// Ур. 2: дистанция 3 Гексона. Контролёр в 4 Гексонах не должен предлагаться.
const controllerHexAt = (distance: number) =>
  base.grid.find(
    hex =>
      hexDistance(hex, center) === distance &&
      !base.terrain.has(hexKey(hex)) &&
      !base.whirlwinds.some(
        whirlwind => hexKey(whirlwind.position) === hexKey(hex),
      ),
  );
const setupManipulator = (level: number, controllerHex: { q: number; r: number }) => {
  store.setState({
    ...base,
    units: base.units.map(item => {
      if (item.id === hadram.id) {
        return {
          ...item,
          position: center,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          timeMarkers: 2,
          activated: false,
          stateMarkers: [],
          statuses: [],
          keywords: [],
          faithDomains: [],
          equipment: [],
          abilities: [
            {
              name: `ХАДИР-АЙН: ОПТИЧЕСКИЙ МАНИПУЛЯТОР - УР.${level}`,
              text: '',
            },
          ],
        };
      }
      if (item.id === controller.id) {
        return {
          ...item,
          position: controllerHex,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          timeMarkers: 2,
          activated: false,
          stateMarkers: [],
          statuses: [],
          keywords: [],
          faithDomains: [],
          equipment: [],
          abilities: [{ name: 'ОПТИЧЕСКИЙ КОНТРОЛЕР', text: '' }],
        };
      }
      return {
        ...item,
        position: far,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        stateMarkers: [],
        statuses: [],
      };
    }),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingAbilityChoice: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
};

const tooFar = controllerHexAt(4);
const inRange = controllerHexAt(3);
if (!tooFar || !inRange) {
  throw new Error('На поле нет Гексов на дистанции 3/4 Гексона');
}
setupManipulator(2, tooFar);
store.getState().beginActivation(hadram.id);
let rangedState = store.getState();
const offeredFar =
  rangedState.pendingAbilityChoice?.id === 'hadir' &&
  rangedState.pendingAbilityChoice.options.some(
    option => option.id === controller.id,
  );
const groupedFar = rangedState.units.some(
  item =>
    item.id === controller.id &&
    Boolean(item.temporaryActivationGroupId) &&
    item.temporaryActivationGroupId ===
      rangedState.units.find(unit => unit.id === hadram.id)
        ?.temporaryActivationGroupId,
);
if (offeredFar || groupedFar) {
  throw new Error('Ур. 2 предложил Контролёра на дистанции 4 Гексона');
}

setupManipulator(2, inRange);
store.getState().beginActivation(hadram.id);
rangedState = store.getState();
const offeredInRange =
  rangedState.pendingAbilityChoice?.id === 'hadir' &&
  rangedState.pendingAbilityChoice.options.some(
    option => option.id === controller.id,
  );
const groupedInRange = rangedState.units.some(
  item =>
    item.id === controller.id &&
    Boolean(item.temporaryActivationGroupId) &&
    item.temporaryActivationGroupId ===
      rangedState.units.find(unit => unit.id === hadram.id)
        ?.temporaryActivationGroupId,
);
if (!offeredInRange && !groupedInRange) {
  throw new Error('Ур. 2 не предложил Контролёра на дистанции 3 Гексона');
}

console.log('optical-manipulator-smoke: ok');
