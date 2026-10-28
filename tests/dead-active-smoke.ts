import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string) => {
  const selection = createEmptySelection(200);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${tag}-${index}`,
      points: 50,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store
  .getState()
  .startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
store.setState({
  units: base.units.map(unit =>
    unit.id === active.id
      ? {
          ...unit,
          deployed: true,
          reserve: false,
          hp: 0,
          dead: true,
          activated: false,
        }
      : { ...unit, deployed: true, reserve: false },
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: {
    unitId: active.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
  pendingStep11: null,
  matchFinished: false,
});
store.getState().finishActivation();
const after = store.getState();
if (after.activation || after.currentPlayer !== 'player2') {
  throw new Error('Активация погибшей миниатюры не передала ход');
}
console.log('OK: Активация погибшей миниатюры завершается и передаёт ход');
