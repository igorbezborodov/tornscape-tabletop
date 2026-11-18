/**
 * Окно «Выберите Эфирный Вихрь для Исследования» не должно оставаться
 * в стеке после выбора Вихря, отмены действия или загрузки сохранения:
 * иначе оно блокирует интерфейс.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  name,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
});
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `${tag} unit`,
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-0`,
  });
  selection.heroName = tag;
  return selection;
};

useGameStore
  .getState()
  .startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const active = base.units.find(item => item.player === 'player1')!;
const investigateRequest = (id: string) => ({
  id,
  kind: 'option' as const,
  title: 'Выберите Эфирный Вихрь для Исследования',
  required: true,
  options: [{ id: 'test-whirlwind', label: 'Вихрь' }],
  payload: {
    purpose: 'investigateWhirlwind',
    unitId: active.id,
    actionId: 'investigate',
  },
});
const hasInvestigateRequest = () =>
  useGameStore
    .getState()
    .selectionStack.some(
      request => request.payload?.purpose === 'investigateWhirlwind',
    );

// 1. Повторный выбор «Исследовать» не копит окна: при выборе Вихря
//    удаляются все такие запросы.
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: null,
  selectionStack: [investigateRequest('inv-1'), investigateRequest('inv-2')],
  matchFinished: false,
});
useGameStore.getState().chooseInvestigateWhirlwind('test-whirlwind');
expect(!hasInvestigateRequest(), 'После выбора Вихря окно Исследования осталось');

// 2. «Закрыть окно» убирает устаревший запрос, даже если действие уже
//    разрешилось и selectedActionId пуст.
useGameStore.setState({
  ...base,
  selectionStack: [investigateRequest('inv-stale')],
  activation: {
    unitId: active.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
});
useGameStore.getState().cancelActionSelection();
expect(!hasInvestigateRequest(), 'Кнопка закрытия не убрала устаревшее окно');

// 3. Загрузка старого сохранения также вычищает устаревшее окно.
const snapshot = Object.fromEntries(
  Object.entries(useGameStore.getState()).filter(
    ([, value]) => typeof value !== 'function',
  ),
) as Record<string, unknown>;
snapshot.selectionStack = [investigateRequest('inv-loaded')];
snapshot.activation = {
  ...(snapshot.activation as Record<string, unknown>),
  selectedActionId: null,
};
useGameStore.getState().hydrateGame(snapshot);
expect(!hasInvestigateRequest(), 'Загрузка сохранения оставила устаревшее окно');

// 4. Если действие всё ещё выбрано, окно законно остаётся.
const snapshotWithAction = {
  ...snapshot,
  selectionStack: [investigateRequest('inv-active')],
  activation: {
    ...(snapshot.activation as Record<string, unknown>),
    selectedActionId: 'investigate',
  },
};
useGameStore.getState().hydrateGame(snapshotWithAction);
expect(
  hasInvestigateRequest(),
  'Загрузка убрала окно, пока действие «Исследовать» ещё выбрано',
);

console.log('OK: окно выбора Вихря не переживает Исследование');
