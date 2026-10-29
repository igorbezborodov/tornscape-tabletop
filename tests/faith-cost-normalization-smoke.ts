import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { useGameStore, canPayGodCard } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';
const s = createEmptySelection(300);
s.units.push({ unitId: 'u', slug: 'u', name: 'Лидер', points: 100, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: 'o', health: 10, defenseDice: 0, moveStep: 3, size: 'infantry' });
s.heroName = 'Лидер';
useGameStore.getState().startGameWithRosters(expandUnitsForBattle(s), expandUnitsForBattle(s), { scenario: 'meetingEngagement' });
const card: GodCardInput = { slug: 'blackthorn_embrace', name: 'Тест', faithCost: { death: 5 } as never, domains: [], tags: [], rarity: 'common', limit: 3, conditionText: '', effectText: '' };
useGameStore.setState(current => ({ ...current, godHand: { player1: [card], player2: [] }, faithByDomain: { player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 6 }, player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 6 } }, faithMarkers: { player1: 6, player2: 6 }, godPriority: 'player1' }));
console.log('canPay', canPayGodCard('player1', card, useGameStore.getState().faithByDomain));
const status = useGameStore.getState().godCardStatus('blackthorn_embrace');
console.log('status', status);
if (!status.allowed) {
  throw new Error('Стоимость в домене death не сопоставилась с Ноктиисом');
}
useGameStore.setState(current => ({
  ...current,
  faithByDomain: {
    ...current.faithByDomain,
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 3 },
  },
  faithMarkers: { player1: 3, player2: 6 },
}));
const denied = useGameStore.getState().godCardStatus('blackthorn_embrace');
console.log('denied', denied);
if (denied.reason?.includes('undefined')) {
  throw new Error('В сообщении о нехватке Веры остался undefined');
}
if (!denied.reason?.includes('Ноктиис — 5')) {
  throw new Error('В сообщении не указан требуемый домен Ноктиис');
}
console.log('OK faith cost normalization');
