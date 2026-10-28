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
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Боец ${tag}-${index}`, points: 100,
      limit: 2, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
      cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-${index}`,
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
const allies = base.units.filter(unit => unit.player === 'player1');
const enemy = base.units.find(unit => unit.player === 'player2')!;
if (allies.length < 2) throw new Error('Нужны две союзные миниатюры');
const [activeAlly, controller] = allies;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 3) throw new Error('Не найдены равнинные гексы');
const [activeHex, controllerHex, enemyHex] = plainHexes;
const mastersWord = {
  slug: 'masters_word',
  name: 'Слово Хозяина',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В конце Активации Союзной Миниатюры.',
  effectText:
    'Реактивируйте Пехотного или Крупного Пехотного союзника с Правилом Оптический Контролёр с 1 Маркером Времени по окончании текущей активации.',
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: activeAlly.id,
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    position:
      unit.id === activeAlly.id
        ? activeHex
        : unit.id === controller.id
          ? controllerHex
          : unit.id === enemy.id
            ? enemyHex
            : unit.position,
    size: unit.id === controller.id ? 'infantry' : unit.size,
    abilities:
      unit.id === controller.id
        ? [{ name: 'Оптический Контролёр', text: 'Реактивация по Карте Богов.' }]
        : unit.abilities,
  })),
  activation: {
    unitId: activeAlly.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: activeHex,
  },
  godHand: { player1: [mastersWord], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
  },
  faithMarkers: { player1: 5, player2: 5 },
  pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
  selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('masters_word');
if (!store.getState().pendingGodCard) throw new Error('Слово Хозяина не подготовлено');
store.getState().playGodCard(controller.id);
let state = store.getState();
const targetAfterPlay = state.units.find(unit => unit.id === controller.id)!;
console.log('after masters word', state.pendingEtherealReactivation, targetAfterPlay.timeMarkers);
if (state.pendingEtherealReactivation !== controller.id) {
  throw new Error('Слово Хозяина не отложило реактивацию союзника');
}
if (targetAfterPlay.timeMarkers !== 0) {
  throw new Error('Слово Хозяина сразу изменило Маркеры Времени цели');
}
store.getState().finishActivation();
state = store.getState();
const reactivated = state.units.find(unit => unit.id === controller.id)!;
console.log(
  'reactivated controller',
  state.activation?.unitId,
  reactivated.timeMarkers,
  state.phase,
  state.currentPlayer,
);
if (!state.activation || state.activation.unitId !== controller.id) {
  throw new Error('Слово Хозяина не реактивировало союзника после Активации');
}
if (reactivated.timeMarkers !== 1) {
  throw new Error('Реактивация Слова Хозяина началась не с 1 Маркера Времени');
}
if (state.currentPlayer !== 'player1') {
  throw new Error('Слово Хозяина передало очередь неверному игроку');
}
console.log('OK masters word');
