/**
 * Сценарий 15 «Ловец Вихрей»:
 *  - сценарный Вихрь без Эфира остаётся на поле и не двигается;
 *  - нахождение в нём всё равно даёт Попадание в Вихрь (вход/остановка).
 */
import { hexesOfHexson, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput, Whirlwind } from '../src/types/game';

const store = useGameStore;

const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'hunter-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  canInvestigate: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  domain: 'torgvar',
  faithDomains: ['torgvar'],
});

const start = () => {
  store.getState().startGameWithRosters(
    [unit('p1-researcher', 'Исследователь')],
    [unit('p2-enemy', 'Враг')],
    { scenario: 'whirlwindHunter', hazard: 'none' },
  );
  return store.getState();
};

const targetWhirlwind = (base: ReturnType<typeof start>, zero = true): Whirlwind => {
  const target = base.whirlwinds[0]!;
  return {
    ...target,
    etherCrystals: zero ? 0 : 3,
    // Специальный флаг важнее initial: старые сохранения могли потерять initial.
    special: true,
    initial: zero ? false : true,
  };
};

const findEntry = (
  base: ReturnType<typeof start>,
  target: Whirlwind,
): { inside: { q: number; r: number }; outside: { q: number; r: number } } => {
  const cells = hexesOfHexson(target.position).filter(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  );
  for (const inside of cells) {
    if (base.terrain.has(hexKey(inside))) continue;
    for (const outside of hexNeighbors(inside)) {
      if (!base.grid.some(cell => hexKey(cell) === hexKey(outside))) continue;
      if (base.terrain.has(hexKey(outside))) continue;
      if (cells.some(cell => hexKey(cell) === hexKey(outside))) continue;
      if (
        base.whirlwinds.some(whirlwind =>
          hexesOfHexson(whirlwind.position).some(
            cell => hexKey(cell) === hexKey(outside),
          ),
        )
      ) {
        continue;
      }
      return { inside, outside };
    }
  }
  throw new Error('Не найдены Гексы для входа в сценарный Вихрь');
};

const farHex = (base: ReturnType<typeof start>) =>
  base.grid.find(
    hex =>
      !base.terrain.has(hexKey(hex)) &&
      !base.whirlwinds.some(whirlwind =>
        hexesOfHexson(whirlwind.position).some(
          cell => hexKey(cell) === hexKey(hex),
        ),
      ),
  )!;

// 1. Сценарный Вихрь с нулём Эфира остаётся на поле и не попадает в очередь
//    движения, даже если в старом сохранении потерян initial.
{
  const base = start();
  const target = targetWhirlwind(base);
  const enemy = base.units.find(item => item.player === 'player2')!;
  store.setState({
    ...base,
    phase: 'whirlwindMovement',
    whirlwindMovement: null,
    whirlwinds: base.whirlwinds.map(item =>
      item.id === target.id ? target : item,
    ),
    units: base.units.map(item =>
      item.id === enemy.id
        ? { ...item, deployed: true, reserve: false, position: farHex(base) }
        : item,
    ),
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    matchFinished: false,
  });
  store.getState().startWhirlwindMovement();
  const state = store.getState();
  if (!state.whirlwinds.some(item => item.id === target.id)) {
    throw new Error('Сценарный Вихрь без Эфира исчез из Фазы V');
  }
  if (state.whirlwindMovement?.remainingIds.includes(target.id)) {
    throw new Error('Сценарный Вихрь без Эфира попал в очередь движения');
  }
}

// 2. Вход и остановка в сценарном Вихре без Эфира дают Попадание в Вихрь.
{
  const base = start();
  const target = targetWhirlwind(base);
  const { inside, outside } = findEntry(base, target);
  const researcher = base.units.find(item => item.player === 'player1')!;
  const enemy = base.units.find(item => item.player === 'player2')!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === researcher.id
        ? {
            ...item,
            position: outside,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 2,
            activated: false,
          }
        : item.id === enemy.id
          ? { ...item, position: farHex(base), deployed: true, reserve: false }
          : item,
    ),
    whirlwinds: base.whirlwinds.map(item =>
      item.id === target.id ? target : item,
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: researcher.id,
    activation: {
      unitId: researcher.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: 'step',
      reachable: [inside],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
      startPosition: outside,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    ethereal: {
      deck: ['brazier'],
      unreturned: [],
      draws: [],
      context: null,
      resolving: false,
    },
    pendingWhirlwindDomain: null,
    whirlwindDomainOverride: null,
    selectionStack: [],
    pendingActionRoll: null,
    logs: [],
    matchFinished: false,
  });
  if (!store.getState().moveActiveUnit(inside, [outside, inside])) {
    throw new Error('Не удалось переместиться внутрь Вихря');
  }
  const state = store.getState();
  if (!state.activation?.whirlwindHits?.includes(target.id)) {
    throw new Error('Вход в Вихрь без Эфира не дал Попадания в Вихрь');
  }
  if (!state.whirlwinds.some(item => item.id === target.id)) {
    throw new Error('Вихрь исчез после входа в него');
  }
}

// 3. Начало Активации внутри Вихря без Эфира также даёт Попадание.
{
  const base = start();
  const target = targetWhirlwind(base);
  const { inside } = findEntry(base, target);
  const researcher = base.units.find(item => item.player === 'player1')!;
  const enemy = base.units.find(item => item.player === 'player2')!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === researcher.id
        ? {
            ...item,
            position: inside,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 0,
            activated: false,
          }
        : item.id === enemy.id
          ? { ...item, position: farHex(base), deployed: true, reserve: false }
          : item,
    ),
    whirlwinds: base.whirlwinds.map(item =>
      item.id === target.id ? target : item,
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    ethereal: {
      deck: ['brazier'],
      unreturned: [],
      draws: [],
      context: null,
      resolving: false,
    },
    pendingWhirlwindDomain: null,
    whirlwindDomainOverride: null,
    selectionStack: [],
    pendingActionRoll: null,
    logs: [],
    matchFinished: false,
  });
  store.getState().beginActivation(researcher.id);
  const state = store.getState();
  if (!state.activation?.whirlwindHits?.includes(target.id)) {
    throw new Error('Старт Активации в Вихре без Эфира не дал Попадания');
  }
  if (!state.whirlwinds.some(item => item.id === target.id)) {
    throw new Error('Вихрь исчез после старта Активации в нём');
  }
}

// 4. Исследование опустошённого сценарного Вихря не убирает его с поля.
{
  const base = start();
  const target = targetWhirlwind(base);
  const { inside } = findEntry(base, target);
  const researcher = base.units.find(item => item.player === 'player1')!;
  const enemy = base.units.find(item => item.player === 'player2')!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === researcher.id
        ? {
            ...item,
            position: inside,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 2,
            activated: false,
          }
        : item.id === enemy.id
          ? { ...item, position: farHex(base), deployed: true, reserve: false }
          : item,
    ),
    whirlwinds: base.whirlwinds.map(item =>
      item.id === target.id ? target : item,
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: researcher.id,
    activation: {
      unitId: researcher.id,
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
      startPosition: inside,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    ethereal: {
      deck: ['brazier'],
      unreturned: [],
      draws: [],
      context: null,
      resolving: false,
    },
    pendingWhirlwindDomain: null,
    whirlwindDomainOverride: null,
    selectionStack: [],
    pendingActionRoll: null,
    logs: [],
    matchFinished: false,
  });
  store.getState().selectAction('investigate');
  let state = store.getState();
  const request = [...state.selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'investigateWhirlwind');
  if (!request) {
    throw new Error('Не открылся выбор Вихря для Исследования');
  }
  store.getState().chooseInvestigateWhirlwind(target.id);
  state = store.getState();
  if (!state.pendingActionRoll) {
    throw new Error('Не начался бросок Исследования');
  }
  store.setState({
    pendingActionRoll: {
      ...state.pendingActionRoll,
      dice: [{ id: 'fixed-success', type: 'attack', face: 'success' }],
    },
  });
  store.getState().continueActionRoll();
  state = store.getState();
  if (!state.whirlwinds.some(item => item.id === target.id)) {
    throw new Error('Опустошённый сценарный Вихрь исчез после Исследования');
  }
}

console.log('OK: сценарные Вихри с нулём Эфира');
