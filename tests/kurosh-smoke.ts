import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 3; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Брумгар ${tag}-${index}`,
      points: 100, limit: 3, weight: 0, uniqKey: null, imageUrl: null,
      cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
      optionId: `o-${tag}-${index}`, health: 10, defenseDice: 1, moveStep: 3,
      moveRun: 6, size: 'infantry', keywords: ['Брумгар', 'Живой'],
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
if (allies.length < 3) throw new Error('Нужны три Брумгара');
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const [h0, h1, h2, h3] = plainHexes;
const enemyHex = plainHexes.find(
  hex =>
    hexKey(hex) !== hexKey(h0) &&
    hexKey(hex) !== hexKey(h1) &&
    hexKey(hex) !== hexKey(h2) &&
    hexDistance(hex, h0) > 1,
)!;
const food: ActionTile = {
  id: 'kurosh-food', name: 'ЗАПАС ЕДЫ - УРОВЕНЬ 2', kind: 'itemAction',
  timeCost: 1, range: 3, description: 'Дать до двух статусов Разгул.',
};
const levy: ActionTile = {
  id: 'kurosh-levy', name: 'НАСЫТИТЬ ОРДУ', kind: 'itemAction',
  timeCost: 1, range: 0, description: 'Дать Разгул всем Брумгарам.',
  faithCost: { domain: 'otraaks', amount: 3 },
};
const mappedFood = cardActionToTile({
  id: 'food', source: 'back', row: 3, sortOrder: 6, name: 'ЗАПАС ЕДЫ - УРОВЕНЬ 2',
  kind: 'action', timeCost: 1, costGems: 1, range: 3, damage: null, damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 }, properties: [], text: 'Дать до двух статусов Разгул себе и/или Союзникам с ключевым словом Брумгар.',
});
const mappedLevy = cardActionToTile({
  id: 'levy', source: 'back', row: 4, sortOrder: 7, name: 'НАСЫТИТЬ ОРДУ',
  kind: 'action', timeCost: 1, costGems: 1, range: null, damage: null, damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 }, properties: ['Стоимость Веры: 3'], text: 'Дать статус Разгул себе и всем союзникам с ключевым словом Брумгар в пределах дистанции 3 Гексов.',
});
if (mappedFood.kind !== 'itemAction' || mappedLevy.kind !== 'itemAction') {
  throw new Error('Действия Куроша не распознаны как особые действия');
}
if (mappedLevy.faithCost?.amount !== 3) {
  throw new Error('Насытить Орду не получило стоимость Веры');
}
const setStateFor = (tile: ActionTile) =>
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: allies[0].id,
    activation: {
      unitId: allies[0].id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
      selectedTargetId: null, counterOptions: [], pendingCounters: [],
      startPosition: h0,
    },
    units: base.units.map(unit => ({
      ...unit,
      deployed: true,
      reserve: false,
      activated: false,
      hp: 10,
      maxHp: 10,
      timeMarkers: unit.id === allies[0].id ? 2 : unit.timeMarkers,
      statuses: [],
      stateMarkers: [],
      position:
        unit.id === allies[0].id
          ? h0
          : unit.id === allies[1].id
            ? h1
            : unit.id === allies[2].id
              ? h2
              : enemyHex,
      temporaryActionTiles: unit.id === allies[0].id ? [tile] : [],
    })),
    faithByDomain: {
      player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
      player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    },
    faithMarkers: { player1: 5, player2: 5 },
    pendingGodCard: null, pendingTakeItem: null, pendingRampageCancel: null,
    pendingBellyEmptying: null, selectionStack: [], logs: [], matchFinished: false,
  });

setStateFor(food);
store.getState().selectAction(food.id);
let state = store.getState();
let self = state.units.find(unit => unit.id === allies[0].id)!;
let firstAlly = state.units.find(unit => unit.id === allies[1].id)!;
console.log('after food', self.statuses, firstAlly.statuses, self.timeMarkers);
if (!self.statuses.includes('rampage') || !firstAlly.statuses.includes('rampage')) {
  throw new Error('Запас Еды не дал Разгул себе и союзнику');
}
if (self.timeMarkers !== 1) throw new Error('Запас Еды не списал Маркер Времени');

setStateFor(levy);
store.getState().selectAction(levy.id);
state = store.getState();
self = state.units.find(unit => unit.id === allies[0].id)!;
firstAlly = state.units.find(unit => unit.id === allies[1].id)!;
const secondAlly = state.units.find(unit => unit.id === allies[2].id)!;
console.log(
  'after levy',
  self.statuses,
  firstAlly.statuses,
  secondAlly.statuses,
  state.faithByDomain.player1.otraaks,
);
if (
  !self.statuses.includes('rampage') ||
  !firstAlly.statuses.includes('rampage') ||
  !secondAlly.statuses.includes('rampage')
) {
  throw new Error('Насытить Орду не дало Разгул всем Брумгарам');
}
if (state.faithByDomain.player1.otraaks !== 2) {
  throw new Error('Насытить Орду не оплатило 3 Веры Разрушения');
}
console.log('OK kurosh actions');
