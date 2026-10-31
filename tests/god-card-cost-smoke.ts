/**
 * «Молния» стоит 2 Веры. Скидка «Амулета Божественного Взора» действует
 * только на носителя цели, а не на любую карту. Отмена/сброс разрешения
 * не должны оставлять бесплатный `resolvingGodCardPlayer`.
 */
import { canPayGodCard, useGameStore } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

const store = useGameStore;
const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['creation'],
  tags: ['Торгвар'],
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушен. Провести Атаку: 1 1',
};
const unit = (id: string, name: string) => ({
  id, name, size: 'infantry' as const, maxHp: 10, movement: 3, runMovement: 6,
  defensePool: { defense: 1, agility: 1 }, attackTiles: [],
  points: 50, isLeader: true,
});
const setup = (faith: number) => {
  store.getState().startGameWithRosters(
    [unit('p1', 'Человек')],
    [unit('p2', 'Бот')],
    { scenario: 'meetingEngagement', hazard: 'none', godCards: { player1: [lightning], player2: [] } },
  );
  const base = store.getState();
  const p1 = base.units.find(entry => entry.player === 'player1')!;
  const p2 = base.units.find(entry => entry.player === 'player2')!;
  store.setState({
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player2',
    activeUnitId: p2.id,
    godPriority: 'player1',
    godHand: { player1: [lightning], player2: [] },
    godStack: [],
    godPasses: 0,
    godReactionWindow: {
      player: 'player1',
      timing: 'activationStart',
      title: 'Начало Активации',
      key: `cost-${faith}`,
    },
    faithByDomain: {
      player1: { torgvar: faith, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: faith, player2: 0 },
    units: base.units.map(entry => ({ ...entry, deployed: true, reserve: false })),
    activation: {
      unitId: p2.id,
      owner: 'player2',
      controller: 'player2',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
    },
    pendingGodCard: null,
    pendingGodCardPlayer: null,
    resolvingGodCardPlayer: null,
    selectionStack: [],
  });
  return { p1, p2 };
};

if (canPayGodCard('player1', lightning, {
  player1: { torgvar: 1, otraaks: 0, rouna: 0, noktiis: 0 },
  player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
})) {
  throw new Error('Молния за 2 Веры признана оплачиваемой при 1 Вере');
}
if (!canPayGodCard('player1', lightning, {
  player1: { torgvar: 1, otraaks: 0, rouna: 0, noktiis: 0 },
  player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
}, 1)) {
  throw new Error('Скидка Амулета не применена к оплате карты');
}

// 1 Вера: карта не должна даже открывать выбор цели.
let { p1, p2 } = setup(1);
if (store.getState().godCardStatus('lightning').allowed) {
  throw new Error('Карта доступна при нехватке Веры');
}
store.getState().prepareGodCard('lightning');
if (store.getState().pendingGodCard) {
  throw new Error('Карта открыла выбор цели при нехватке Веры');
}
store.getState().playGodCard(p2.id);
if (store.getState().godStack.length > 0) {
  throw new Error('Карта ушла в стек без оплаты');
}

// 2 Веры: карта оплачивается и уходит в стек.
({ p1, p2 } = setup(2));
store.getState().prepareGodCard('lightning');
if (store.getState().pendingGodCardPlayer !== 'player1') {
  throw new Error('Владелец карты определён неверно');
}
store.getState().playGodCard(p2.id);
let state = store.getState();
if (state.godStack.length !== 1) {
  throw new Error('Оплаченная карта не ушла в стек');
}
if (state.faithByDomain.player1.torgvar !== 0 || state.faithMarkers.player1 !== 0) {
  throw new Error('Стоимость карты не списана');
}

// Просроченный resolving не должен разрешать карту бесплатно.
({ p1, p2 } = setup(1));
store.setState({
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: 'player1',
});
store.getState().playGodCard(p2.id);
state = store.getState();
if (state.resolvingGodCardPlayer !== null) {
  throw new Error('Просроченный resolving не сброшен');
}
if (state.godStack.length > 0 || state.pendingGodCard) {
  throw new Error('Просроченный resolving применил карту без оплаты');
}

// Отмена разрешения очищает владельца, приоритет и выбор цели.
store.setState({
  pendingGodCard: lightning,
  resolvingGodCardPlayer: 'player1',
  pendingGodCardPlayer: 'player1',
  godPriority: 'player2',
  selectionStack: [{
    id: 'god-card-selection',
    kind: 'unit',
    title: 'Цель',
    options: [],
    payload: { source: 'godCard', cardSlug: 'lightning' },
  }],
});
store.getState().cancelGodCard();
state = store.getState();
if (
  state.pendingGodCard ||
  state.pendingGodCardPlayer ||
  state.resolvingGodCardPlayer ||
  state.selectionStack.length > 0
) {
  throw new Error('Отмена карты не очистила состояние выбора');
}

console.log('god-card-cost-smoke: ok');
