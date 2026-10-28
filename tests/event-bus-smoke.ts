import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { sortGameEvents, type GameEvent } from '../src/lib/eventBus';
import { useGameStore } from '../src/store/gameStore';

const events: GameEvent[] = [
  { type: 'turnEnd', turn: 1 },
  { type: 'unitKilled', turn: 1 },
  { type: 'activationStart', turn: 1 },
  { type: 'damageDealt', turn: 1 },
  { type: 'attackRoll', turn: 1 },
  { type: 'moveEnd', turn: 1 },
];
const sorted = sortGameEvents(events).map(event => event.type);
console.log('event order', sorted.join(' -> '));
if (sorted[0] !== 'unitKilled' || sorted[1] !== 'damageDealt') {
  throw new Error('Приоритеты событий заданы неверно');
}

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-0`,
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const state = useGameStore.getState();
const source = state.units.find(unit => unit.player === 'player1')!;
useGameStore.setState({
  units: state.units.map(unit =>
    unit.id === source.id ? { ...unit, statuses: [] } : unit,
  ),
  cardEffects: [
    {
      id: 'test-vargat',
      cardSlug: 'vargat_gift',
      cardName: 'Дар Варгата',
      player: source.player,
      trigger: 'unitKilled',
      duration: 'activation',
      targetUnitId: source.id,
      data: { source: 'vargat_gift' },
    },
  ],
  gameEventQueue: [],
});
useGameStore.getState().dispatchGameEvent({
  type: 'unitKilled',
  turn: 1,
  unitId: source.id,
  player: source.player,
});
const after = useGameStore.getState();
const updated = after.units.find(unit => unit.id === source.id)!;
console.log(
  'unit killed effect',
  updated.pendingRampageAtActivationEnd,
  after.gameEventQueue.length,
);
if (!updated.pendingRampageAtActivationEnd) {
  throw new Error('Событие unitKilled не применило зарегистрированный эффект');
}
if (updated.statuses.includes('rampage')) {
  throw new Error('Разгул Дара Варгата выдан до конца Активации');
}
if (after.gameEventQueue.length !== 0) {
  throw new Error('Очередь событий не очищена');
}

// Отложенные «Семена Смерти» разрешаются через activationEnd.
const deadTarget = after.units.find(unit => unit.player === 'player2')!;
useGameStore.setState({
  units: after.units.map(unit =>
    unit.id === deadTarget.id
      ? {
          ...unit,
          hp: 0,
          dead: true,
          position: { q: 0, r: 0 },
        }
      : unit,
  ),
  terrain: new Map(),
  cardEffects: [
    {
      id: 'test-seeds',
      cardSlug: 'seeds_of_death',
      cardName: 'Семена Смерти',
      player: 'player1',
      trigger: 'activationEnd',
      duration: 'activation',
      data: { source: 'seeds_of_death', targetUnitId: deadTarget.id },
    },
  ],
  gameEventQueue: [],
});
useGameStore.getState().dispatchGameEvent({
  type: 'activationEnd',
  turn: 1,
  unitId: source.id,
  player: source.player,
});
const summoned = useGameStore
  .getState()
  .units.find(unit => unit.summoned?.kind === 'alraune');
console.log('seeds event', summoned?.name);
if (!summoned) {
  throw new Error('activationEnd не разрешил отложенные Семена Смерти');
}

console.log('OK event bus');
