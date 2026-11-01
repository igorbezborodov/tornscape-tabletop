/**
 * Дистанционная Атака при смежном враге:
 *  - обычная запрещена;
 *  - «Штурмовая» разрешена только по смежным врагам.
 */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

const store = useGameStore;
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 30,
});

store.getState().startGameWithRosters(
  [unit('shooter', 'Стрелок')],
  [unit('near', 'Смежный враг'), unit('far', 'Дальний враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const shooterBase = base.units.find(item => item.name === 'Стрелок')!;
const nearBase = base.units.find(item => item.name === 'Смежный враг')!;
const farBase = base.units.find(item => item.name === 'Дальний враг')!;

const ranged: ActionTile = {
  id: 'test-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const assault: ActionTile = { ...ranged, id: 'test-assault', name: 'Штурмовой выстрел', assault: true };
const melee: ActionTile = {
  id: 'test-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const nearHex = hexNeighbors(center)[0]!;
const farHex = base.grid.find(
  hex =>
    hexDistance(hex, center) >= 2 &&
    hexDistance(hex, center) <= 4 &&
    !base.terrain.get(hexKey(hex)),
)!;
if (!nearHex || !farHex) throw new Error('Не найдены Гексы для теста');

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  flankReady: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  faithDomains: [],
  equipment: [],
});

const setup = (): void => {
  store.setState({
    ...base,
    units: base.units.map(item => {
      if (item.id === shooterBase.id) {
        return { ...clean(item, center), attackTiles: [melee, ranged, assault] };
      }
      if (item.id === nearBase.id) return clean(item, nearHex);
      return clean(item, farHex);
    }),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: shooterBase.id,
    activation: {
      unitId: shooterBase.id,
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
      startPosition: center,
    },
    pendingAbilityChoice: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
};

// Обычная Дистанционная Атака при смежном враге не имеет целей.
setup();
store.getState().selectAction(ranged.id);
let state = store.getState();
if ((state.activation?.targetIds ?? []).length > 0) {
  throw new Error('Обычная Дистанционная Атака получила цель при смежном враге');
}
if (!state.logs.some(entry => entry.text.includes('нет легальных целей'))) {
  throw new Error('Нет сообщения об отсутствии целей у Дистанционной Атаки');
}

// Штурмовая Атака может выбрать только смежного врага.
setup();
store.getState().selectAction(assault.id);
state = store.getState();
const targetIds = state.activation?.targetIds ?? [];
if (!targetIds.includes(nearBase.id)) {
  throw new Error('Штурмовая Атака не выбрала смежного врага');
}
if (targetIds.includes(farBase.id)) {
  throw new Error('Штурмовая Атака выбрала дальнего врага в обход смежного');
}

console.log('OK: Дистанционная Атака при смежном враге и Штурмовая Атака');
