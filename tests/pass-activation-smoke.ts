/** «Передать ход» передаёт очередь Активации, а не завершает Фазу IV. */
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
  [unit('p1a', 'Игрок 1 A'), unit('p1b', 'Игрок 1 B')],
  [unit('p2a', 'Игрок 2 A'), unit('p2b', 'Игрок 2 B')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
store.setState({
  ...base,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item => ({
    ...item,
    deployed: item.player === 'player1' ? false : item.player === 'player2',
    activated: item.player === 'player1',
    reserve: false,
  })),
});
store.getState().passActivation();
let state = store.getState();
if (state.currentPlayer !== 'player2' || state.phase !== 'activation') {
  throw new Error(
    `Передача хода не переключила игрока: ${state.currentPlayer}, ${state.phase}`,
  );
}

// Если у оппонента нет неактивированных миниатюр, передача завершает Фазу.
store.setState({
  ...state,
  units: state.units.map(item => ({ ...item, activated: true })),
});
store.getState().passActivation();
state = store.getState();
if (state.phase !== 'whirlwindMovement') {
  throw new Error(`После передачи последнего хода ожидалась Фаза V, получено ${state.phase}`);
}

console.log('OK: «Передать ход» переключает очередь Активации');
