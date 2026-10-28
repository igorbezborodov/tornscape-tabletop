import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { markerCarryLimit, useGameStore } from '../src/store/gameStore';

const build = (tag: string) => {
  const s = createEmptySelection(300);
  s.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `${tag}-0`, points: 50, limit: 1,
    weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `option-${tag}-0`,
  });
  s.heroName = `Лидер ${tag}`;
  return s;
};
const store = useGameStore;
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const withAbility = { ...unit, abilities: [{ name: 'ВМЕСТИТЕЛЬНЫЙ', text: '' }] };
if (markerCarryLimit(withAbility) !== 2 || markerCarryLimit(unit) !== 1) {
  throw new Error('Вместительный не изменил лимит маркеров');
}

const chronicler = {
  ...unit,
  abilities: [{ name: 'ЛЕТОПИСЕЦ', text: '' }],
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  dead: false,
};
store.setState({
  units: base.units.map(item => (item.id === unit.id ? chronicler : item)),
  setupStage: 'complete',
  phase: 'endOfTurn',
  matchFinished: false,
});
store.getState().finishMatch();
const state = store.getState();
if (!state.logs.some(log => log.text.includes('Летописец'))) {
  throw new Error('Летописец не начислил VP');
}
console.log('OK: Вместительный и Летописец работают');
