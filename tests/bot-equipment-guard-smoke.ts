import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';

const selection = (tag: string): RosterSelection => {
  const value = createEmptySelection(300);
  value.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  value.heroName = `Лидер ${tag}`;
  return value;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(selection('p1')),
  expandUnitsForBattle(selection('p2')),
  { scenario: 'meetingEngagement' },
);
const p2 = store.getState().units.find(unit => unit.player === 'player2')!;
store.setState(current => ({
  ...current,
  units: current.units.map(unit =>
    unit.id === p2.id
      ? {
          ...unit,
          deployed: true,
          reserve: false,
          equipment: [
            { slug: 'food_supplies', name: 'Продовольственные Запасы', discarded: false, source: 'roster' } as never,
          ],
        }
      : unit,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: p2.id,
  logs: [],
}));
useAgentConfigStore.setState(current => ({
  ...current,
  controllers: {
    ...current.controllers,
    player2: { kind: 'bot', difficulty: 'normal', profile: 'balanced', seed: 1 },
  },
}));
store.getState().discardEquipment(p2.id, 'food_supplies');
let unit = store.getState().units.find(item => item.id === p2.id)!;
if (unit.equipment?.[0]?.discarded) {
  throw new Error('Игрок сбросил снаряжение миниатюры бота');
}
store.getState().discardEquipment(p2.id, 'food_supplies', { allowBot: true });
unit = store.getState().units.find(item => item.id === p2.id)!;
if (!unit.equipment?.[0]?.discarded) {
  throw new Error('Бот не смог использовать своё снаряжение');
}
console.log('OK: снаряжение бота защищено от ручного сброса');
