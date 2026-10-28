import { checkActionLegality } from '../src/lib/actions';
import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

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
useGameStore
  .getState()
  .startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
const unit = useGameStore.getState().units.find(item => item.player === 'player1')!;
const first: ActionTile = {
  id: 'step-a',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 2,
};
const second: ActionTile = {
  id: 'step-b',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 2,
};
const result = checkActionLegality(unit, second, {
  actionIds: [first.id],
  attackUsed: false,
  timeSpent: 1,
});
if (result.allowed) {
  throw new Error('Похожее действие «Шаг» разрешено повторно');
}
console.log('OK: повтор однотипного действия заблокирован');
