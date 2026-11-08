/**
 * «Отказ» разыгрывается в ответ на уже заявленную Карту Бога, даже если
 * параллельно открыто окно начала/конца Активации.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [unit('denial-p1')],
  [unit('denial-p2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const denial: GodCardInput = {
  slug: 'denial',
  name: 'Отказ',
  faithCost: 'X',
  domains: ['noktiis'],
  tags: ['Ноктиис'],
  rarity: 'uncommon',
  limit: 2,
  conditionText: 'После заявления Оппонентом разыгрывания Карты Бога.',
  effectText: 'Отменить разыгранную Карту Бога Обычной или Необычной уникальности.',
  imageUrl: null,
};
const ignition: GodCardInput = {
  slug: 'ignition',
  name: 'Возгорание',
  faithCost: 2,
  domains: ['otraaks'],
  tags: ['Отраакс'],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Горение.',
  imageUrl: null,
};

useGameStore.setState(state => ({
  godHand: {
    ...state.godHand,
    player1: [denial, ...state.godHand.player1],
  },
  godStack: [
    {
      id: 'bot-ignition',
      card: ignition,
      player: 'player2',
      targetId: state.units.find(item => item.player === 'player1')!.id,
    },
  ],
  godReactionWindow: {
    player: 'player1',
    timing: 'activationStart',
    title: 'Начало Активации: можно разыграть Карту Бога',
    key: 'test-start-window',
    resumeSkipAgility: false,
  },
  godPriority: 'player1',
}));

const withoutFaith = useGameStore.getState().godCardStatus('denial');
if (withoutFaith.allowed) {
  throw new Error('«Отказ» разрешён без Веры на оплату X');
}

useGameStore.setState(state => ({
  faithMarkers: { ...state.faithMarkers, player1: 2 },
  faithByDomain: {
    ...state.faithByDomain,
    player1: { ...state.faithByDomain.player1, noktiis: 2 },
  },
}));
const status = useGameStore.getState().godCardStatus('denial');
if (!status.allowed) {
  throw new Error(
    `«Отказ» заблокирован при заявленной карте: ${status.reason ?? 'без причины'}`,
  );
}
useGameStore.getState().openSelection({
  kind: 'card',
  title: 'Отказ: выберите карту для отмены',
  required: true,
  options: [{ id: 'bot-ignition', label: 'Возгорание — X = 2' }],
  payload: {
    purpose: 'denialTarget',
    player: 'player1',
    denialDomain: 'noktiis',
  },
});
useGameStore.getState().chooseDenialTarget('bot-ignition');
const after = useGameStore.getState();
if (after.godStack.some(entry => entry.id === 'bot-ignition')) {
  throw new Error('«Отказ» не убрал карту из стека');
}
if (after.faithByDomain.player1.noktiis !== 0) {
  throw new Error(
    `«Отказ» оплачен не Ноктиисом: ${after.faithByDomain.player1.noktiis}`,
  );
}

// Устаревшее окно с недоступной целью не должно зависать: выбор закрывается.
useGameStore.setState(state => ({
  ...state,
  faithByDomain: {
    ...state.faithByDomain,
    player1: { ...state.faithByDomain.player1, noktiis: 0 },
  },
  godStack: [
    {
      id: 'late-ignition',
      card: ignition,
      player: 'player2',
      targetId: state.units.find(item => item.player === 'player1')!.id,
    },
  ],
}));
useGameStore.getState().openSelection({
  kind: 'card',
  title: 'Отказ: выберите карту для отмены',
  required: true,
  options: [{ id: 'late-ignition', label: 'Возгорание — X = 2' }],
  payload: {
    purpose: 'denialTarget',
    player: 'player1',
    denialDomain: 'noktiis',
  },
});
useGameStore.getState().chooseDenialTarget('late-ignition');
const recovered = useGameStore.getState();
if (
  recovered.selectionStack.some(
    request => request.payload?.purpose === 'denialTarget',
  )
) {
  throw new Error('Недоступный «Отказ» оставил окно выбора открытым');
}
if (!recovered.godStack.some(entry => entry.id === 'late-ignition')) {
  throw new Error('Недоступный «Отказ» снял карту из стека');
}

console.log('god-denial-response-smoke: ok');
