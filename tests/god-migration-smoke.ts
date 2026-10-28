import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Боец ${tag}-${index}`,
      points: 100, limit: 2, weight: 0, uniqKey: null, imageUrl: null,
      cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
      optionId: `o-${tag}-${index}`, health: 8, defenseDice: 1, moveStep: 3,
      moveRun: 6, size: 'infantry', keywords: ['Живой'],
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const ally = base.units.filter(unit => unit.player === 'player1')[1]!;
const plain = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const [h0, h1] = plain;
if (!h0 || !h1) throw new Error('Не найдены гексы');
const card = (slug: string, name: string) => ({
  slug, name, faithCost: 0, domains: [], tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    slug === 'wave_of_fear'
      ? 'Все Миниатюры проходят Тест на Панику.'
      : slug === 'arist_hammer'
        ? 'До конца активации Союзная Миниатюра получает действие «Молот Ариста».'
        : '',
});
const setup = (slug: string, name: string) =>
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: active.id,
    units: base.units.map(unit => ({
      ...unit,
      deployed: true,
      reserve: false,
      activated: false,
      position:
        unit.id === active.id ? h0 : unit.id === ally.id ? h1 : unit.position,
      hp: 8,
      maxHp: 8,
      stateMarkers: [],
      statuses: [],
      temporaryActionTiles: [],
    })),
    activation: {
      unitId: active.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
      selectedTargetId: null, counterOptions: [], pendingCounters: [],
      startPosition: h0,
    },
    godHand: { player1: [card(slug, name)], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: {
      player1: slug === 'recover'
        ? [card('healing', 'Исцеление')]
        : [],
      player2: [],
    },
    faithByDomain: {
      player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
      player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    },
    faithMarkers: { player1: 5, player2: 5 },
    pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
    selectionStack: [], logs: [], matchFinished: false,
  });

setup('recover', 'Восстановить');
store.getState().prepareGodCard('recover');
store.getState().playGodCard();
let state = store.getState();
if (!state.godHand.player1.some(item => item.name === 'Исцеление')) {
  throw new Error('Восстановить не вернуло карту из сброса');
}
if (state.godDiscard.player1.some(item => item.name === 'Исцеление')) {
  throw new Error('Восстановить не убрало карту из сброса');
}

setup('arist_hammer', 'Молот Ариста');
store.getState().prepareGodCard('arist_hammer');
store.getState().playGodCard(ally.id);
state = store.getState();
const upgraded = state.units.find(unit => unit.id === ally.id)!;
if (!upgraded.temporaryActionTiles?.some(tile => tile.name === 'Молот Ариста')) {
  throw new Error('Молот Ариста не выдал действие');
}

setup('wave_of_fear', 'Волна Страха');
store.getState().prepareGodCard('wave_of_fear');
store.getState().playGodCard();
state = store.getState();
if (!state.logs.some(entry => entry.text.includes('Тест на Панику'))) {
  throw new Error('Волна Страха не провела Тесты на Панику');
}
console.log('OK god card migration');
