/**
 * Уничтожение всех Миниатюр одной стороны не завершает партию в середине
 * Хода: по правилам сначала доигрываются Активации, затем Фазы V–VI.
 */
import { useGameStore } from '../src/store/gameStore';

const store = useGameStore;
const unit = (id: string, name: string) => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'infantry' as const,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 30,
});

store.getState().startGameWithRosters(
  [unit('p1', 'Выживший')],
  [unit('p2', 'Погибший')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
store.setState({
  ...base,
  units: base.units.map(item =>
    item.player === 'player2'
      ? { ...item, hp: 0, dead: true }
      : item,
  ),
  phase: 'activation',
  matchFinished: false,
});

store.getState().finishMatch();
if (store.getState().matchFinished) {
  throw new Error('Партия завершилась сразу после уничтожения стороны в Активации');
}

store.setState({ phase: 'endOfTurn' });
store.getState().finishMatch();
if (!store.getState().matchFinished) {
  throw new Error('Партия не завершилась в конце Хода после уничтожения стороны');
}

console.log('OK: уничтожение стороны завершает партию только в конце Хода');
