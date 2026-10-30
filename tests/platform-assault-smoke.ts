/**
 * «Поднять на Платформу» и «На Приступ!»: две пехотные цели за применение,
 * промежуточные окна выбора и завершение действия.
 */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

const platform: ActionTile = {
  id: 'test-platform', name: 'ПОДНЯТЬ НА ПЛАТФОРМУ', kind: 'special',
  timeCost: 1, range: 1, pool: { attack: 0, mastery: 0, agility: 0 },
};
const assault: ActionTile = {
  id: 'test-assault', name: 'НА ПРИСТУП!', kind: 'special',
  timeCost: 1, range: 2, pool: { attack: 0, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id, slug: id, name, factionSlug: 'test', size: 'infantry', maxHp: 10,
  movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 1 },
  attackTiles: [], points: 30,
});
const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-a', 'Носитель'), unit('p1-b', 'Боец Б'), unit('p1-c', 'Боец В')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const a = base.units.find(item => item.name === 'Носитель')!;
const b = base.units.find(item => item.name === 'Боец Б')!;
const c = base.units.find(item => item.name === 'Боец В')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const bHex = hexNeighbors(center)[0]!;
const cHex = hexNeighbors(center)[1]!;
const far = base.grid.find(
  hex => hexDistance(hex, center) > 5,
)!;

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit, position, deployed: true, reserve: false, flankReady: false,
  hp: 10, maxHp: 10, timeMarkers: 2, activated: false, stateMarkers: [],
  statuses: [], keywords: [], abilities: [], faithDomains: [], equipment: [],
  onPlatform: false, platformCarrierId: undefined,
});
const setup = () => {
  store.setState({
    ...base,
    units: base.units.map(item => {
      if (item.id === a.id) {
        return {
          ...clean(item, center),
          attackTiles: [platform, assault],
        };
      }
      if (item.id === b.id) return clean(item, bHex);
      if (item.id === c.id) return clean(item, cHex);
      return { ...clean(item, far), deployed: true };
    }),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: a.id,
    activation: {
      unitId: a.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [],
      hazardsTriggered: [], selectedTargetId: null,
      counterOptions: [], pendingCounters: [], startPosition: center,
    },
    pendingAbilityChoice: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
};

// Платформа: поднять двух союзников.
setup();
store.getState().selectAction(platform.id);
let state = store.getState();
if (state.pendingAbilityChoice?.id !== 'specialAction') {
  throw new Error('Платформа не открыла выбор союзника');
}
if (
  !state.pendingAbilityChoice.options.some(option => option.id === b.id) ||
  !state.pendingAbilityChoice.options.some(option => option.id === c.id)
) {
  throw new Error('Платформа не предложила обоих союзников');
}
store.getState().resolveAbilityChoice(b.id);
state = store.getState();
if (!state.units.find(item => item.id === b.id)?.onPlatform) {
  throw new Error('Первый союзник не поднялся на платформу');
}
if (!state.pendingAbilityChoice?.options.some(option => option.id === c.id)) {
  throw new Error('Платформа не предложила вторую цель');
}
store.getState().resolveAbilityChoice(c.id);
state = store.getState();
if (!state.units.find(item => item.id === c.id)?.onPlatform) {
  throw new Error('Второй союзник не поднялся на платформу');
}
if (state.pendingAbilityChoice) {
  store.getState().resolveAbilityChoice('skip');
}

// Приступ: переместить двух союзников.
setup();
store.getState().selectAction(assault.id);
state = store.getState();
if (state.pendingAbilityChoice?.id !== 'specialAction') {
  throw new Error('«На Приступ!» не открыл выбор союзника');
}
store.getState().resolveAbilityChoice(b.id);
state = store.getState();
if (state.pendingAbilityChoice?.payload?.stage !== 'moveAllyDestination') {
  throw new Error('«На Приступ!» не открыл выбор Гекса для первого союзника');
}
const firstDestination = state.pendingAbilityChoice.options.find(
  option => option.id !== hexKey(bHex),
)?.id;
if (!firstDestination) throw new Error('Нет варианта перемещения первого союзника');
store.getState().resolveAbilityChoice(firstDestination);
state = store.getState();
if (!state.pendingAbilityChoice?.options.some(option => option.id === c.id)) {
  throw new Error('«На Приступ!» не предложил второго союзника');
}
store.getState().resolveAbilityChoice(c.id);
state = store.getState();
if (state.pendingAbilityChoice?.payload?.stage !== 'moveAllyDestination') {
  throw new Error('«На Приступ!» не открыл выбор Гекса для второго союзника');
}
const secondDestination = state.pendingAbilityChoice.options.find(
  option => option.id !== hexKey(cHex),
)?.id;
if (!secondDestination) throw new Error('Нет варианта перемещения второго союзника');
store.getState().resolveAbilityChoice(secondDestination);
state = store.getState();
if (state.pendingAbilityChoice) store.getState().resolveAbilityChoice('skip');
const bAfter = state.units.find(item => item.id === b.id)!;
const cAfter = state.units.find(item => item.id === c.id)!;
if (hexKey(bAfter.position) !== firstDestination) {
  throw new Error('Первый союзник не перемещён «На Приступ!»');
}
if (hexKey(cAfter.position) !== secondDestination) {
  throw new Error('Второй союзник не перемещён «На Приступ!»');
}

console.log('platform-assault-smoke: ok');
