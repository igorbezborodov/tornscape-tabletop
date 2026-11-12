/**
 * Если у текущего игрока закончились миниатюры для расстановки, а у
 * соперника ещё остались, «Передать расстановку» должна передать очередь,
 * а не показывать пустую очередь. Хвост Составной миниатюры не считается
 * отдельной миниатюрой для расстановки.
 */
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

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
  [unit('p1-pending', 'player1')],
  [unit('p2-head', 'player2'), unit('p2-tail', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const head = base.units.find(item => item.name === 'p2-head')!;
const tail = base.units.find(item => item.name === 'p2-tail')!;

useGameStore.setState({
  ...base,
  setupStage: 'deployment',
  deployingPlayer: 'player2',
  currentPlayer: 'player1',
  units: base.units.map(item =>
    item.id === p1.id
      ? { ...item, deployed: false, reserve: false }
      : item.id === head.id
        ? { ...item, deployed: true, reserve: false }
        : item.id === tail.id
          ? {
              ...item,
              deployed: false,
              reserve: false,
              compositeGroupId: 'test-composite',
              compositeRole: 'tail' as const,
            }
          : item,
  ),
  selectionStack: [],
  logs: [],
  matchFinished: false,
} as never);

useGameStore.getState().finishDeployment();
const after = useGameStore.getState();
if (after.deployingPlayer !== 'player1') {
  throw new Error(
    `Очередь не передана Игроку 1: ${after.deployingPlayer ?? 'null'}`,
  );
}

console.log('OK: расстановка передаётся сопернику при пустой очереди');
