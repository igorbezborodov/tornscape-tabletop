/**
 * Очередь опциональных окон: если одно окно уже открыто, следующее
 * (например, «Подрыв Мины») не теряется, а показывается после него.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { AbilityChoice } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(200);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `${tag}-0`,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const unit = store.getState().units[0];
if (!unit) throw new Error('Нет миниатюр для теста очереди окон');

const choice = (title: string): AbilityChoice => ({
  id: 'mineExplosion',
  unitId: unit.id,
  player: unit.player,
  title,
  description: 'Тестовое опциональное окно.',
  options: [{ id: 'decline', label: 'Закрыть' }],
});

const first = choice('Первое окно');
const second = choice('Второе окно');
store.setState({
  pendingAbilityChoice: first,
  pendingAbilityChoiceQueue: [second],
});
store.getState().resolveAbilityChoice('decline');
const afterFirst = store.getState();
if (afterFirst.pendingAbilityChoice?.title !== 'Второе окно') {
  throw new Error(
    `Второе окно не показано: ${afterFirst.pendingAbilityChoice?.title ?? 'нет'}`,
  );
}
if ((afterFirst.pendingAbilityChoiceQueue ?? []).length !== 0) {
  throw new Error('Очередь окон не очистилась после показа второго окна');
}
store.getState().resolveAbilityChoice('decline');
const afterSecond = store.getState();
if (afterSecond.pendingAbilityChoice !== null) {
  throw new Error('Второе окно не закрылось');
}
if ((afterSecond.pendingAbilityChoiceQueue ?? []).length !== 0) {
  throw new Error('Очередь окон не пуста после закрытия');
}

console.log('ability-choice-queue-smoke: ok');
