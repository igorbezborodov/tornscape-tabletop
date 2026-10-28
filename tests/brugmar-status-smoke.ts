import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 3; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Брумгар ${tag}-${index}`, points: 100,
      limit: 3, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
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
if (allies.length < 3) throw new Error('Нужны три союзные миниатюры');
const [unitRampage, unitHungry, unitPlain] = allies;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 3) throw new Error('Не найдены равнинные гексы');
const [hexA, hexB, hexC] = plainHexes;
const lютыйГолод = { name: 'ЛЮТЫЙ ГОЛОД', text: '' };

// Фаза I: Разгул сначала пропускает выдачу Голода, затем снимается.
store.setState({
  setupStage: 'complete', phase: 'startOfTurn', turn: 2,
  currentPlayer: 'player1', activeUnitId: null, activation: null,
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    position:
      unit.id === unitRampage.id
        ? hexA
        : unit.id === unitHungry.id
          ? hexB
          : unit.id === unitPlain.id
            ? hexC
            : unit.position,
    statuses:
      unit.id === unitRampage.id
        ? ['rampage' as const]
        : unit.id === unitPlain.id
          ? ['rampage' as const]
          : [],
    abilities:
      unit.id === unitRampage.id || unit.id === unitHungry.id
        ? [lютыйГолод]
        : unit.abilities,
  })),
  pendingGodCard: null, selectionStack: [], logs: [], matchFinished: false,
});
store.getState().advancePhase();
let state = store.getState();
const afterPhase = (id: string) => state.units.find(unit => unit.id === id)!;
const rampageAfter = afterPhase(unitRampage.id);
const hungryAfter = afterPhase(unitHungry.id);
const plainAfter = afterPhase(unitPlain.id);
console.log(
  'phase I statuses',
  rampageAfter.statuses,
  hungryAfter.statuses,
  plainAfter.statuses,
);
if (rampageAfter.statuses.includes('rampage') || rampageAfter.statuses.includes('hunger')) {
  throw new Error('Миниатюра, начавшая Ход в Разгуле, не должна получать Голод');
}
if (!hungryAfter.statuses.includes('hunger')) {
  throw new Error('Лютый Голод не выдал Голод в начале Хода');
}
if (plainAfter.statuses.includes('rampage')) {
  throw new Error('Разгул не снят в начале Хода');
}

const feast = {
  slug: 'feast',
  name: 'Пир',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Союзник [Брумгар], не имеющий статуса Разгул, получает статус Разгул и может переместить один Маркер Состояния с себя на Союзника в пределах 3 Гексов.',
};
const targetHex = hexA;
const recipientHex = hexNeighbors(targetHex).find(hex =>
  plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
store.setState({
  setupStage: 'complete', phase: 'activation', turn: 2,
  currentPlayer: 'player1', activeUnitId: unitRampage.id,
  activation: {
    unitId: unitRampage.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: targetHex,
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: unit.id === unitRampage.id ? 5 : 10,
    maxHp: 10,
    position:
      unit.id === unitRampage.id
        ? targetHex
        : unit.id === unitHungry.id
          ? recipientHex
          : unit.position,
    keywords:
      unit.id === unitRampage.id
        ? [...new Set([...(unit.keywords ?? []), 'Брумгар'])]
        : unit.keywords,
    statuses: unit.id === unitRampage.id ? ['hunger' as const] : [],
    stateMarkers: unit.id === unitRampage.id ? ['bleeding' as const] : [],
  })),
  godHand: { player1: [feast], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
    player2: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
  },
  faithMarkers: { player1: 10, player2: 10 },
  pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
  selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('feast');
if (!store.getState().pendingGodCard) throw new Error('Пир не подготовлен');
store.getState().playGodCard(unitRampage.id);
state = store.getState();
const feasted = state.units.find(unit => unit.id === unitRampage.id)!;
console.log('after feast', feasted.statuses, feasted.hp, state.pendingFeast);
if (!feasted.statuses.includes('rampage') || feasted.statuses.includes('hunger')) {
  throw new Error('Пир не заменил Голод на Разгул');
}
if (feasted.hp !== 7) {
  throw new Error(`Пир не восстановил 2 Жизни: ${feasted.hp}`);
}
if (
  !state.pendingFeast ||
  !state.pendingFeast.markers.includes('bleeding') ||
  !state.pendingFeast.allies.some(ally => ally.id === unitHungry.id)
) {
  throw new Error('Пир не открыл выбор Маркера и союзника');
}
store
  .getState()
  .resolveFeastTransfer('bleeding', unitHungry.id);
state = store.getState();
const sourceAfter = state.units.find(unit => unit.id === unitRampage.id)!;
const recipient = state.units.find(unit => unit.id === unitHungry.id)!;
console.log('after feast transfer', recipient.stateMarkers);
if (state.pendingFeast) {
  throw new Error('Перенос Маркера по Пиру не завершился');
}
if (
  sourceAfter.stateMarkers.includes('bleeding') ||
  !recipient.stateMarkers.includes('bleeding')
) {
  throw new Error('Пир не перенёс Маркер Состояния');
}

// «Запас Пищи» также должен идти через общий обработчик статуса.
const foodSupplies = {
  slug: 'food_supplies',
  name: 'Запас Пищи',
  points: 0,
};
store.setState({
  ...store.getState(),
  units: store.getState().units.map(unit =>
    unit.id === unitRampage.id
      ? {
          ...unit,
          hp: 5,
          maxHp: 10,
          statuses: ['hunger' as const],
          equipment: [foodSupplies],
        }
      : unit,
  ),
});
store.getState().discardEquipment(unitRampage.id, 'food_supplies');
state = store.getState();
const fed = state.units.find(unit => unit.id === unitRampage.id)!;
console.log('after food supplies', fed.statuses, fed.hp);
if (!fed.statuses.includes('rampage') || fed.statuses.includes('hunger')) {
  throw new Error('Запас Пищи не заменил Голод на Разгул');
}
if (fed.hp !== 7) {
  throw new Error(`Запас Пищи не восстановил 2 Жизни: ${fed.hp}`);
}
console.log('OK brugmar statuses');
