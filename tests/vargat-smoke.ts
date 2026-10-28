import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { attackForecastFor, useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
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
const ally = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 2) throw new Error('Не найдены равнинные гексы');
const activeHex = plainHexes[0];
const enemyHex = hexNeighbors(activeHex).find(
  hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)) &&
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (!enemyHex) throw new Error('Не найден соседний гекс для цели');
const vargat = {
  slug: 'vargat_gift',
  name: 'Дар Варгата',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации Союзной Миниатюры.',
  effectText:
    'Союзник, имеющий статус Голод, получает +1 красный кубик +1 чёрный кубик +1 зелёный кубик к Действию: Атака Ближнего Боя до конца Активации. Получает +1 Гекс к дистанции Шага до конца Активации, если является Пехотной или Крупной миниатюрой. Если в течение этой Активации миниатюра убивает противника, то она получает статус Разгул в конце Активации.',
};
const strike: ActionTile = {
  id: 'vargat-test-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: ally.id,
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    size: unit.id === ally.id ? 'infantry' : unit.size,
    statuses: unit.id === ally.id ? ['hunger' as const] : unit.statuses,
    attackTiles: unit.id === ally.id ? [strike] : unit.attackTiles,
    hp: unit.id === ally.id ? 5 : unit.hp,
    maxHp: unit.id === ally.id ? 10 : unit.maxHp,
    movement: unit.id === ally.id ? 3 : unit.movement,
    runMovement: unit.id === ally.id ? 5 : unit.runMovement,
    movementBonus: 0,
    position:
      unit.id === ally.id
        ? activeHex
        : unit.id === enemy.id
          ? enemyHex
          : unit.position,
  })),
  activation: {
    unitId: ally.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: activeHex,
  },
  godHand: { player1: [vargat], player2: [] },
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
store.getState().prepareGodCard('vargat_gift');
if (!store.getState().pendingGodCard) throw new Error('Дар Варгата не подготовлен');
store.getState().playGodCard(ally.id);
let state = store.getState();
let gifted = state.units.find(unit => unit.id === ally.id)!;
console.log(
  'after vargat',
  gifted.meleeAttackBonusUntilActivation,
  gifted.meleeMasteryBonusUntilActivation,
  gifted.meleeAgilityBonusUntilActivation,
  gifted.movement,
  gifted.movementBonus,
);
if (
  (gifted.meleeAttackBonusUntilActivation ?? 0) !== 1 ||
  (gifted.meleeMasteryBonusUntilActivation ?? 0) !== 1 ||
  (gifted.meleeAgilityBonusUntilActivation ?? 0) !== 1
) {
  throw new Error('Дар Варгата не дал кубики Атаки, Мастерства и Ловкости');
}
if (gifted.movement !== 4 || gifted.movementBonus !== 1) {
  throw new Error('Дар Варгата не дал +1 Гекс к Шагу');
}
if (gifted.statuses.includes('rampage')) {
  throw new Error('Дар Варгата выдал Разгул до конца Активации');
}
const currentActivation = state.activation!;
store.setState({
  activation: {
    ...currentActivation,
    selectedActionId: strike.id,
    selectedTargetId: enemy.id,
  },
});
const forecast = attackForecastFor(store.getState());
if (!forecast) throw new Error('Не удалось рассчитать прогноз атаки');
console.log('forecast pool', forecast.attack);
if (forecast.attack.mastery !== 1 || forecast.attack.agility !== 1) {
  throw new Error('Дар Варгата не добавил Мастерство и Ловкость в пул атаки');
}
store.getState().dispatchGameEvent({
  type: 'unitKilled',
  turn: state.turn,
  unitId: ally.id,
  player: 'player1',
});
state = store.getState();
gifted = state.units.find(unit => unit.id === ally.id)!;
if (!gifted.pendingRampageAtActivationEnd) {
  throw new Error('Дар Варгата не отложил Разгул до конца Активации');
}
if (gifted.statuses.includes('rampage')) {
  throw new Error('Дар Варгата выдал Разгул сразу после убийства');
}
store.getState().finishActivation();
state = store.getState();
gifted = state.units.find(unit => unit.id === ally.id)!;
console.log('after activation', gifted.statuses, gifted.hp, gifted.movement, gifted.movementBonus);
if (!gifted.statuses.includes('rampage')) {
  throw new Error('Дар Варгата не выдал Разгул в конце Активации');
}
if (gifted.statuses.includes('hunger')) {
  throw new Error('Разгул не снял Голод');
}
if (gifted.hp !== 7) {
  throw new Error(`Разгул не восстановил 2 Жизни: ${gifted.hp}`);
}
if (gifted.pendingRampageAtActivationEnd) {
  throw new Error('Отложенный Разгул не очищен');
}
if (gifted.movement !== 3 || gifted.movementBonus !== 0) {
  throw new Error('Бонус Шага Дара Варгата не снят');
}
if (
  (gifted.meleeAttackBonusUntilActivation ?? 0) !== 0 ||
  (gifted.meleeMasteryBonusUntilActivation ?? 0) !== 0 ||
  (gifted.meleeAgilityBonusUntilActivation ?? 0) !== 0
) {
  throw new Error('Кубики Дара Варгата не сняты');
}
console.log('OK vargat gift');
