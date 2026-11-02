import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexDistance, hexKey, hexNeighbors, hexsonNeighbors } from '../src/lib/hex';
import { movePathOptionsFor, useGameStore } from '../src/store/gameStore';
import type { HexCoord, TerrainData } from '../src/types/game';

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
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const grid = new Set(base.grid.map(hexKey));

// Ищем A -> B -> C и альтернативный A -> D -> C, чтобы проверить,
// что вручную выбранный путь определяет срабатывание ландшафта.
let pathA: HexCoord | null = null;
let pathB: HexCoord | null = null;
let pathC: HexCoord | null = null;
let pathD: HexCoord | null = null;
outer: for (const a of base.grid) {
  for (const b of hexNeighbors(a)) {
    if (!grid.has(hexKey(b))) continue;
    for (const c of hexNeighbors(b)) {
      if (!grid.has(hexKey(c)) || hexDistance(a, c) !== 2) continue;
      const d = hexNeighbors(a).find(
        hex =>
          grid.has(hexKey(hex)) &&
          hexKey(hex) !== hexKey(b) &&
          hexDistance(hex, c) === 1,
      );
      if (d) {
        pathA = a;
        pathB = b;
        pathC = c;
        pathD = d;
        break outer;
      }
    }
  }
}
if (!pathA || !pathB || !pathC || !pathD) {
  throw new Error('Не найдены две альтернативные траектории');
}

const reset = (terrain: Map<string, TerrainData>, overrides: Partial<ReturnType<typeof store.getState>['units'][number]> = {}) => {
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(unit => {
      if (unit.id === active.id) {
        return {
          ...unit,
          deployed: true,
          reserve: false,
          position: pathA!,
          hp: 10,
          maxHp: 10,
          movement: 3,
          runMovement: 6,
          size: 'infantry',
          orientation: 0,
          timeMarkers: 2,
          activated: false,
          stateMarkers: [],
          statuses: [],
          ...overrides,
        };
      }
      if (unit.id === enemy.id) {
        return {
          ...unit,
          deployed: true,
          reserve: false,
          position: { q: 40, r: -40 },
          hp: 10,
          maxHp: 10,
        };
      }
      return { ...unit, deployed: false, reserve: false };
    }),
    terrain,
    whirlwinds: [],
    ethereal: emptyEtherealState(),
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  store.getState().beginActivation(active.id);
};

// 1. Ручной маршрут через Пламенную Землю срабатывает.
reset(new Map([[hexKey(pathB), { type: 'flame', coverBonus: 0 }]]));
store.getState().selectAction('step');
const options = movePathOptionsFor(store.getState(), []);
if (!options.some(hex => hexKey(hex) === hexKey(pathB))) {
  throw new Error('Соседний Гекс не предложен как следующий шаг маршрута');
}
if (!store.getState().moveActiveUnit(pathC, [pathA, pathB, pathC])) {
  throw new Error('Ручной маршрут через опасный ландшафт не принят');
}
let state = store.getState();
let unit = state.units.find(item => item.id === active.id)!;
if (hexKey(unit.position) !== hexKey(pathC)) {
  throw new Error('Миниатюра не завершила движение в выбранном Гексе');
}
if (!unit.stateMarkers.includes('burning')) {
  throw new Error('Проход через Пламенную Землю не наложил Горение');
}
if (!state.logs.some(entry => entry.text.includes('Проход через Опасный ландшафт'))) {
  throw new Error('В журнале нет прохода через Опасный ландшафт');
}
if (
  !state.battleJournal.events.some(
    event => event.type === 'activation_start' && event.actor?.id === active.id,
  )
) {
  throw new Error('Начало Активации не попало в структурированный журнал');
}
const moveEvent = state.battleJournal.events.find(
  event => event.type === 'move' && event.actor?.id === active.id,
);
if (
  !moveEvent ||
  !moveEvent.from ||
  !moveEvent.to ||
  hexKey(moveEvent.from) !== hexKey(pathA) ||
  hexKey(moveEvent.to) !== hexKey(pathC) ||
  moveEvent.action?.id !== 'step'
) {
  throw new Error('Перемещение не попало в структурированный журнал');
}

// 2. Альтернативный ручной маршрут обходит опасный Гекс.
reset(new Map([[hexKey(pathB), { type: 'flame', coverBonus: 0 }]]));
store.getState().selectAction('step');
if (!store.getState().moveActiveUnit(pathC, [pathA, pathD, pathC])) {
  throw new Error('Обходной ручной маршрут не принят');
}
state = store.getState();
unit = state.units.find(item => item.id === active.id)!;
if (unit.stateMarkers.includes('burning')) {
  throw new Error('Обход Пламенной Земли всё равно вызвал Горение');
}
if (state.logs.some(entry => entry.text.includes('Проход через Опасный ландшафт'))) {
  throw new Error('Обход Пламенной Земли всё равно засчитал проход');
}

// 3. Непрерывность маршрута проверяется: A -> C без промежуточного шага.
reset(new Map());
store.getState().selectAction('step');
if (store.getState().moveActiveUnit(pathC, [pathA, pathC])) {
  throw new Error('Разрывный маршрут ошибочно принят');
}
state = store.getState();
unit = state.units.find(item => item.id === active.id)!;
if (hexKey(unit.position) !== hexKey(pathA)) {
  throw new Error('Миниатюра сдвинулась при отклонённом маршруте');
}
if (!state.logs.some(entry => entry.text.includes('смежными'))) {
  throw new Error('Нет сообщения о разрыве маршрута');
}

// 4. Большая миниатюра двигается по Гексонам, а не по Гексам.
const centerA = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(center =>
    hexsonNeighbors(center).some(next => base.hexsonCenters.has(hexKey(next))),
  )!;
const centerB = hexsonNeighbors(centerA).find(next =>
  base.hexsonCenters.has(hexKey(next)),
)!;
reset(new Map(), {
  position: centerA,
  size: 'big',
  movement: 1,
  runMovement: 2,
  orientation: 0,
});
store.getState().selectAction('step');
const bigOptions = movePathOptionsFor(store.getState(), []);
if (bigOptions.length === 0 || bigOptions.some(option => !base.hexsonCenters.has(hexKey(option)))) {
  throw new Error('Для Большой миниатюры предложены не Гексоны');
}
if (!store.getState().moveActiveUnit(centerB, [centerA, centerB])) {
  throw new Error('Маршрут Большой миниатюры по Гексонам не принят');
}
state = store.getState();
unit = state.units.find(item => item.id === active.id)!;
if (hexKey(unit.position) !== hexKey(centerB)) {
  throw new Error('Большая миниатюра не переместилась по Гексонам');
}
if (
  !state.lastMove?.path ||
  state.lastMove.path.length !== 2 ||
  hexKey(state.lastMove.path[0]!) !== hexKey(centerA) ||
  hexKey(state.lastMove.path[1]!) !== hexKey(centerB) ||
  !state.lastMove.animationId
) {
  throw new Error('Маршрут перемещения не сохранён для анимации бота');
}

console.log('OK: ручной маршрут движения по Гексам и Гексонам');
