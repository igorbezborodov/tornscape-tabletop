import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexKey, hexNeighbors } from '../src/lib/hex';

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
const cover = [...base.terrain.entries()].find(([, value]) => value.type === 'ruins')?.[0];
if (!cover) throw new Error('Нет укрытия');
const [q, r] = cover.split(',').map(Number);
const hex = base.grid.find(candidate =>
  !base.terrain.has(hexKey(candidate)) && hexNeighbors(candidate).some(n => base.terrain.get(hexKey(n))?.type === 'ruins') &&
  !base.units.some(item => item.deployed && hexKey(item.position) === hexKey(candidate)),
)!;
if (!hex) throw new Error('Нет места рядом с укрытием');
const ambushUnit = {
  ...unit,
  abilities: [{ name: 'ЗАСАДА', text: '' }],
  deployed: false,
  reserve: false,
};
store.setState({
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  deploymentZones: base.deploymentZones.map((zone, index) => ({ ...zone, player: index === 0 ? 'player1' : 'player2' })),
  units: base.units.map(item => (item.id === unit.id ? ambushUnit : { ...item, deployed: true, reserve: false })),
  selectionStack: [],
});
store.getState().deployToAmbush(unit.id);
let state = store.getState();
if (!state.units.find(item => item.id === unit.id)?.ambushReady) {
  throw new Error('Засада не оставила миниатюру вне поля');
}
store.setState({ setupStage: 'complete', phase: 'endOfTurn', currentPlayer: 'player1' });
store.getState().openAmbushEntry(unit.id);
state = store.getState();
const request = [...state.selectionStack].reverse().find(item => item.payload?.purpose === 'ambushEntry');
if (!request) throw new Error('Нет выбора Гекса Засады');
state.placeAmbushUnit({ q: Number(request.options[0].id.split(',')[0]), r: Number(request.options[0].id.split(',')[1]) });
state = store.getState();
const placed = state.units.find(item => item.id === unit.id)!;
if (!placed.deployed || placed.ambushReady) throw new Error('Засада не выставила миниатюру');
console.log('OK: Засада оставляет и выставляет миниатюру у укрытия');
