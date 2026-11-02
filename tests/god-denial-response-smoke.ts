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

const status = useGameStore.getState().godCardStatus('denial');
if (!status.allowed) {
  throw new Error(
    `«Отказ» заблокирован при заявленной карте: ${status.reason ?? 'без причины'}`,
  );
}

console.log('god-denial-response-smoke: ok');
