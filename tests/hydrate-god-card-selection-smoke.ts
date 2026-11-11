/**
 * После перезагрузки сохранения выбранная цель Карты Бога должна
 * сохраняться за человеком: иначе селект сбрасывается, а «Применить»
 * остаётся заблокированной.
 */
import { useAgentConfigStore } from '../src/agent/configStore';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});

useGameStore.getState().startGameWithRosters(
  [unit('blue', 'player1')],
  [unit('red', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const blue = base.units.find(item => item.player === 'player1')!;
const red = base.units.find(item => item.player === 'player2')!;
const disease: GodCardInput = {
  slug: 'disease',
  name: 'Болезнь',
  faithCost: 5,
  domains: ['noktiis'],
  tags: [],
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает Отравлен, Оглушен и Замедлен.',
};
const selection = {
  id: 'test-god-target',
  kind: 'unit' as const,
  title: 'Цель карты «Болезнь»',
  required: true,
  options: [{ id: red.id, label: 'Красный' }],
  payload: {
    source: 'godCard',
    cardSlug: disease.slug,
    player: 'player1',
  },
  selectedId: red.id,
};
const snapshot = {
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: red.id,
  pendingGodCard: disease,
  pendingGodCardPlayer: 'player1',
  pendingGodCardPlayerName: blue.name,
  selectionStack: [selection],
};

useAgentConfigStore.setState({
  controllers: { player1: { kind: 'human' }, player2: { kind: 'bot' } },
  rosterModes: { player1: 'manual', player2: 'manual' },
});
useGameStore.getState().hydrateGame(snapshot as never);
let after = useGameStore.getState();
let godSelection = after.selectionStack.find(
  request => request.payload?.source === 'godCard',
);
if (!godSelection || godSelection.selectedId !== red.id) {
  throw new Error('Загрузка потеряла выбранную цель Карты Бога человека');
}

useAgentConfigStore.setState(current => ({
  ...current,
  controllers: { player1: { kind: 'bot' }, player2: { kind: 'bot' } },
}));
useGameStore.getState().hydrateGame(snapshot as never);
after = useGameStore.getState();
godSelection = after.selectionStack.find(
  request => request.payload?.source === 'godCard',
);
if (godSelection) {
  throw new Error('Загрузка оставила выбор цели Карты Бога за ботом');
}

console.log('OK: цель Карты Бога сохраняется за человеком и снимается у бота');
