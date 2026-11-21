import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  activeActions,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-fighter`, slug: `${tag}-fighter`, name: `Брумгар ${tag}`,
    points: 100, limit: 1, weight: 0, uniqKey: null, imageUrl: null,
    cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
    optionId: `o-${tag}`, health: 8, defenseDice: 2, moveStep: 3, moveRun: 6,
    size: 'infantry', keywords: ['Брумгар', 'Живой'],
    abilities: [
      { name: 'ГЕНЕРАТОР МОЛНИЙ', text: 'Может быть выбран целью способностей с Генератором Молний.' },
    ],
  });
  selection.units.push({
    unitId: `${tag}-soup`, slug: 'boiler_soup', name: 'Котел с Супом',
    points: 3, limit: 1, weight: 1, uniqKey: null, imageUrl: null,
    cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
    optionId: `o-${tag}-soup`, health: 2, defenseDice: 1, moveStep: null,
    moveRun: null, size: 'infantry', keywords: ['Предмет', 'Брумгар'],
    abilities: [
      { name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' },
      { name: 'ПИЩА БРУМГАРОВ - КОТЕЛ С СУПОМ', text: 'Даёт действие.' },
    ],
  });
  selection.units.push({
    unitId: `${tag}-condenser`, slug: 'condesator_of_lightning',
    name: 'Конденсатор Молний', points: 3, limit: 1, weight: 2, uniqKey: null,
    imageUrl: null, cardImageUrl: null, cardBackImageUrl: null,
    requires: [], quantity: 1, optionId: `o-${tag}-condenser`,
    health: 3, defenseDice: 2, moveStep: null, moveRun: null,
    size: 'infantry', keywords: ['Предмет', 'Ангельн'],
    abilities: [
      { name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' },
      { name: 'УДАР МОЛНИИ', text: 'Даёт действие связанному союзнику.' },
    ],
  });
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
const active = base.units.find(unit => unit.player === 'player1' && !unit.isItem)!;
const soup = base.units.find(unit => unit.isItem && /Суп/i.test(unit.name))!;
const condenser = base.units.find(unit => unit.isItem && /Конденсатор/i.test(unit.name))!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const activeHex = plainHexes[0];
const soupHex = hexNeighbors(activeHex).find(hex =>
  plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const condenserHex = hexNeighbors(activeHex).find(
  hex =>
    hexKey(hex) !== hexKey(soupHex) &&
    plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const enemyHex = hexNeighbors(activeHex).find(
  hex =>
    hexKey(hex) !== hexKey(soupHex) &&
    hexKey(hex) !== hexKey(condenserHex) &&
    plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
if (!soupHex || !condenserHex || !enemyHex) throw new Error('Не найдены гексы');
const lightningTile: ActionTile = {
  id: 'lightning-test',
  name: 'УДАР МОЛНИИ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 3, mastery: 0, agility: 0 },
  chain: 'small',
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: null, activation: null,
  units: base.units.map(unit => ({
    ...unit,
    deployed: unit.id !== enemy.id,
    reserve: false,
    activated: false,
    timeMarkers: 0,
    hp: unit.id === active.id ? 5 : unit.hp,
    maxHp: unit.id === active.id ? 10 : unit.maxHp,
    position:
      unit.id === active.id
        ? activeHex
        : unit.id === soup.id
          ? soupHex
          : unit.id === condenser.id
            ? condenserHex
            : enemyHex,
    statuses: [],
    stateMarkers: unit.id === active.id ? ['slowed' as const] : [],
    boundToUnitId: unit.id === condenser.id ? active.id : null,
    attackTiles:
      unit.id === condenser.id ? [lightningTile] : unit.attackTiles,
  })),
  pendingGodCard: null, pendingTakeItem: null, pendingRampageCancel: null,
  selectionStack: [], logs: [], matchFinished: false,
});
store.getState().beginActivation(active.id);
let state = store.getState();
const actions = activeActions(state);
console.log('item actions', actions.map(tile => tile.name));
const soupAction = actions.find(tile => tile.kind === 'itemAction');
const lightningAction = actions.find(tile => tile.name === 'УДАР МОЛНИИ');
if (!soupAction) throw new Error('Опустошить котёл не выдано Брумгару');
if (!lightningAction) throw new Error('Удар молнии не выдан связанному союзнику');
const random = Math.random;
Math.random = () => 0.1;
try {
  store.getState().selectAction(soupAction.id);
} finally {
  Math.random = random;
}
state = store.getState();
let activeAfter = state.units.find(unit => unit.id === active.id)!;
const soupAfter = state.units.find(unit => unit.id === soup.id)!;
console.log(
  'after soup',
  activeAfter.statuses,
  activeAfter.stateMarkers,
  activeAfter.hp,
  activeAfter.timeMarkers,
  soupAfter.deployed,
);
if (!activeAfter.statuses.includes('rampage')) {
  throw new Error('Опустошить котёл не дало Разгул');
}
if (activeAfter.stateMarkers.length > 0) {
  throw new Error('Руна котла не сняла Маркеры Состояний');
}
if (activeAfter.hp !== 9) {
  throw new Error(`Котёл восстановил неверное число Жизней: ${activeAfter.hp}`);
}
if (soupAfter.deployed) {
  throw new Error('Котёл остался на поле после действия');
}
if (activeAfter.timeMarkers !== 1) {
  throw new Error('Опустошить котёл не списало Маркер Времени');
}
if (
  activeActions(state).some(tile => tile.id === soupAction.id)
) {
  throw new Error('Использованный котёл остался в списке Действий');
}
console.log('OK item actions');
