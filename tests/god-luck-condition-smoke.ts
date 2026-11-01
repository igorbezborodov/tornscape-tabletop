import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const luck: GodCardInput = {
  slug: 'luck',
  name: 'Удача',
  faithCost: 2,
  domains: ['torgvar'],
  rarity: 'common',
  conditionText:
    'После совершения броска кубиков для определения успеха любого Действия.',
  effectText: 'Игрок перебрасывает все не успешные Кубики Атаки.',
  tags: ['Торгвар'],
};

const store = useGameStore;
store.getState().hydrateGame(saved);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1')!;
store.setState({
  currentPlayer: 'player1',
  phase: 'activation',
  setupStage: 'complete',
  selectionStack: [],
  godHand: { player1: [luck], player2: [] },
  godPriority: 'player1',
  faithByDomain: {
    ...base.faithByDomain,
    player1: { torgvar: 9, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { ...base.faithMarkers, player1: 9 },
  pendingAttackStage: null,
  pendingActionRoll: null,
  pendingGodCard: null,
  resolvingGodCardPlayer: null,
  pendingGodCardPlayer: null,
  godStack: [],
  logs: [],
});

const withoutRoll = store.getState().godCardStatus('luck');
if (withoutRoll.allowed) {
  throw new Error('«Удача» разрешена без броска кубиков');
}
const prepare = store.getState();
prepare.prepareGodCard('luck');
if (store.getState().pendingGodCard) {
  throw new Error('«Удача» подготовлена без броска кубиков');
}

// Уже подготовленная «Удача» из старой партии снимается при попытке
// розыгрыша, иначе бот повторяет попытку и зависает.
const decay = { ...luck, slug: 'decay', name: 'Тлен' };
store.setState({
  pendingGodCard: luck,
  pendingGodCardPlayer: 'player1',
  godPriority: 'player1',
  godStack: [{ id: 'decay', card: decay, player: 'player2' }],
  pendingAttackStage: null,
  pendingActionRoll: null,
});
store.getState().playGodCard();
if (store.getState().pendingGodCard) {
  throw new Error('Недействительная «Удача» осталась в окне ожидания');
}

const dice = [
  { id: 'die-1', type: 'attack' as const, face: 'blank' as const },
  { id: 'die-2', type: 'attack' as const, face: 'success' as const },
];
store.setState({
  pendingActionRoll: { unitId: unit.id, actionId: 'test-investigate', dice },
});
const withRoll = store.getState().godCardStatus('luck');
if (!withRoll.allowed) {
  throw new Error(`«Удача» не разрешена после броска Действия: ${withRoll.reason}`);
}

store.setState({
  pendingGodCard: luck,
  pendingGodCardPlayer: 'player1',
  resolvingGodCardPlayer: 'player1',
});
store.getState().playGodCard();
const after = store.getState();
const rerolled = after.pendingActionRoll?.dice ?? [];
if (rerolled[1]?.face !== 'success') {
  throw new Error('«Удача» перебросила успешный кубик Действия');
}
if (!after.logs.some(entry => /переброшены неуспешные/i.test(entry.text))) {
  throw new Error('«Удача» не применилась к броску Действия');
}

// Снимок со «Удачей» без броска очищается при загрузке.
store.getState().hydrateGame({
  ...saved,
  pendingGodCard: luck,
  pendingGodCardPlayer: 'player2',
  godPriority: 'player2',
  godStack: [{ id: 'decay', card: decay, player: 'player1' }],
  pendingAttackStage: null,
  pendingActionRoll: null,
});
if (store.getState().pendingGodCard) {
  throw new Error('Загрузка оставила зависшую «Удачу»');
}

console.log('OK: «Удача» доступна только после броска и работает с броском Действия');
