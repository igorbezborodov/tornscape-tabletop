import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const reactivate: ActionTile = {
  id: 'test-reactivate',
  name: 'ЖЕСТОКИЙ ПРИКАЗ!',
  kind: 'special',
  timeCost: 1,
  range: 2,
  description: 'Нанести союзному Инкубу 1 урон, после чего он Реактивируется',
};
const flight: ActionTile = {
  id: 'test-flight',
  name: 'ВЗЛЕТЕТЬ В НЕБО',
  kind: 'special',
  timeCost: 2,
  range: 0,
};
const airdrop: ActionTile = {
  id: 'test-airdrop',
  name: 'УДАР С НЕБЕС',
  kind: 'special',
  timeCost: 1,
  range: 2,
};
const unit = (id: string, name: string, tiles: ActionTile[], keywords: string[] = []): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'rule-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: tiles,
  keywords,
  points: 30,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('p1-lord', 'Лорд', [reactivate]),
    unit('p1-incubus', 'Инкуб', [], ['Инкуб', 'Живой']),
    unit('p1-wings', 'Крылатый', [flight, airdrop]),
  ],
  [unit('p2-enemy', 'Враг', [])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const lord = base.units.find(item => item.name === 'Лорд')!;
const incubus = base.units.find(item => item.name === 'Инкуб')!;
const wings = base.units.find(item => item.name === 'Крылатый')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const grid = base.grid;

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    activated: false,
    position:
      item.id === lord.id
        ? grid[0]!
        : item.id === incubus.id
          ? grid[1]!
          : item.id === wings.id
            ? grid[2]!
            : grid[3]!,
  })),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  scenarioMarkers: [],
  selectionStack: [],
});

store.getState().beginActivation(lord.id);
store.getState().selectAction(reactivate.id);
let state = store.getState();
if (state.pendingAbilityChoice?.id !== 'specialAction') {
  throw new Error('«Жестокий Приказ!» не открыл выбор Инкуба');
}
store.getState().resolveAbilityChoice(incubus.id);
state = store.getState();
if (state.pendingReactivation?.unitId !== incubus.id) {
  throw new Error('Реактивация не запланирована после основной Активации');
}
store.getState().finishActivation();
state = store.getState();
if (state.activeUnitId !== incubus.id) {
  throw new Error('Реактивированная миниатюра не начала Активацию после основной');
}
store.getState().finishActivation();

// Полёт и обязательный «Удар с Небес» в следующую Активацию.
state = store.getState();
store.setState({
  ...state,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: state.units.map(item =>
    item.id === wings.id ? { ...item, activated: false } : item,
  ),
});
store.getState().beginActivation(wings.id);
store.getState().selectAction(flight.id);
state = store.getState();
if (!state.units.find(item => item.id === wings.id)?.airborne) {
  throw new Error('«Взлететь в Небо» не убрало миниатюру с поля');
}
store.getState().finishActivation();
state = store.getState();
if (state.activeUnitId !== null) {
  throw new Error('Активация после взлёта не завершилась');
}

// Следующая Активация: без «Удара с Небес» завершить нельзя.
store.setState({
  ...state,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  units: state.units.map(item =>
    item.id === wings.id ? { ...item, activated: false } : item,
  ),
});
store.getState().beginActivation(wings.id);
const beforeFinish = store.getState().activeUnitId;
store.getState().finishActivation();
if (store.getState().activeUnitId !== beforeFinish) {
  throw new Error('Активацию в небе удалось завершить без «Удара с Небес»');
}
store.getState().selectAction(airdrop.id);
state = store.getState();
if (state.pendingAbilityChoice?.id !== 'specialAction') {
  throw new Error('«Удар с Небес» не открыл выбор места приземления');
}
store.getState().resolveAbilityChoice(state.pendingAbilityChoice.options[0]!.id);
store.getState().finishActivation();
state = store.getState();
if (state.units.find(item => item.id === wings.id)?.airborne) {
  throw new Error('После «Удара с Небес» миниатюра осталась в небе');
}
if (state.units.find(item => item.id === enemy.id)?.dead) {
  throw new Error('Приземление не должно убивать врага само по себе');
}

console.log('OK: реактивация после основной Активации и обязательный «Удар с Небес»');
