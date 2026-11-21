/**
 * «Случайные Эфирнации» Харгала: колода из пяти карт, открытие в начале
 * Хода, действия карты и возврат в колоду в конце Хода.
 */
import { ethermationActionTiles, ETHERMATION_CARDS } from '../src/lib/ethermations';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

const store = useGameStore;
const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

const melee: ActionTile = {
  id: 'test-melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const unit = (
  id: string,
  name: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'broomgar_horde',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 10,
  ...extra,
});

const khargal = unit('khargal', 'Харгал', {
  size: 'largeInfantry',
  maxHp: 13,
  keywords: ['Живой', 'Хограм', 'Брумгар', 'Проводник Эфира'],
  abilities: [
    {
      name: 'СЛУЧАЙНЫЕ ЭФИРНАЦИИ',
      text: 'Ярость, Прикосновение Хаоса, Великий Пир, Разжигание Голода, Эфирный Топот.',
    },
  ],
  points: 30,
});
const allyA = unit('ally-a', 'Брумгар А', {
  keywords: ['Брумгар'],
  attackTiles: [melee],
});
const allyB = unit('ally-b', 'Брумгар Б', {
  keywords: ['Брумгар'],
  attackTiles: [melee],
});
const allyC = unit('ally-c', 'Брумгар В', {
  keywords: ['Брумгар'],
  attackTiles: [melee],
});
const boar = unit('boar', 'Вепрь Разгула', {
  maxHp: 3,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 0, agility: 2 },
  keywords: ['Эфирный', 'Зверь'],
  abilities: [
    {
      name: 'СОВМЕСТНАЯ АКТИВАЦИЯ',
      text: 'Миниатюры Харгала и Вепря Разгула активируются вместе.',
    },
  ],
  points: 0,
});
const enemy = unit('enemy', 'Враг', { maxHp: 10 });

store.getState().startGameWithRosters(
  [khargal, allyA, allyB, allyC, boar],
  [enemy],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const khargalUnit = base.units.find(item => item.name === 'Харгал')!;
const allyAUnit = base.units.find(item => item.name === 'Брумгар А')!;
const allyBUnit = base.units.find(item => item.name === 'Брумгар Б')!;
const allyCUnit = base.units.find(item => item.name === 'Брумгар В')!;
const boarUnit = base.units.find(item => item.name === 'Вепрь Разгула')!;
const enemyUnit = base.units.find(item => item.name === 'Враг')!;

expect(
  khargalUnit.ethermationDeck?.length === 5 && !khargalUnit.ethermationCard,
  'Колода Эфирнаций не перемешана при старте',
);

const center = base.grid.find(
  hex =>
    !base.terrain.get(hexKey(hex)) &&
    hexNeighbors(hex).filter(cell => !base.terrain.get(hexKey(cell))).length >= 5,
)!;
const neighbors = hexNeighbors(center);
const enemyHex = base.grid
  .filter(hex => !base.terrain.get(hexKey(hex)) && hexDistance(hex, center) === 3)
  .at(0)!;
const withPositions = (): Unit[] =>
  base.units.map(item => {
    const position =
      item.id === khargalUnit.id
        ? center
        : item.id === allyAUnit.id
          ? neighbors[0]!
          : item.id === allyBUnit.id
            ? neighbors[1]!
            : item.id === allyCUnit.id
              ? neighbors[2]!
              : item.id === boarUnit.id
                ? neighbors[3]!
                : enemyHex;
    return {
      ...item,
      position,
      deployed: true,
      reserve: false,
      dead: false,
      hp: item.maxHp,
      activated: false,
      reactivations: 0,
      timeMarkers: 2,
      stateMarkers: [],
      statuses: [],
      temporaryActionTiles: [],
      onPlatform: false,
      coActivationGroupId: undefined,
    };
  });

const setTurn = (cardSlug?: keyof typeof ETHERMATION_CARDS): void => {
  const tiles = cardSlug ? ethermationActionTiles(cardSlug) : [];
  const units = withPositions().map(item =>
    item.id === khargalUnit.id
      ? {
          ...item,
          ethermationCard: cardSlug,
          temporaryActionTiles: tiles,
        }
      : item,
  );
  store.setState({
    ...base,
    units,
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    turn: 2,
    currentPlayer: 'player1',
    activeUnitId: khargalUnit.id,
    activation: {
      unitId: khargalUnit.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
      startPosition: center,
    },
    faithByDomain: {
      player1: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 20, player2: 0 },
    pendingAbilityChoice: null,
    pendingReactivation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
  });
};

const targetFor = (card: keyof typeof ETHERMATION_CARDS, tier: number) =>
  ethermationActionTiles(card).find(tile => tile.ethermation?.tier === tier)!;

expect(
  targetFor('chaos', 1).timeCost === 1 &&
    targetFor('chaos', 1).faithCost === undefined &&
    targetFor('chaos', 2).timeCost === 2 &&
    targetFor('chaos', 2).faithCost === undefined &&
    targetFor('chaos', 3).timeCost === 2 &&
    targetFor('chaos', 3).faithCost?.amount === 2,
  'Уровни Эфирнации должны стоить 1 ОД / 2 ОД / 2 ОД + 2 кристалла',
);
expect(
  targetFor('fury', 2).timeCost === 2 &&
    targetFor('fury', 2).faithCost?.amount === 1 &&
    targetFor('fury', 3).timeCost === 2 &&
    targetFor('fury', 3).faithCost?.amount === 2,
  'У Ярости неверные стоимости уровней',
);

// Фаза I: открытие карты в начале Хода.
setTurn();
store.setState({
  phase: 'startOfTurn',
  turn: 2,
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: store.getState().units.map(item =>
    item.id === khargalUnit.id
      ? { ...item, ethermationDeck: [...(khargalDeckForTest())], ethermationCard: undefined, temporaryActionTiles: [] }
      : item,
  ),
});
function khargalDeckForTest() {
  return ['fury', 'chaos', 'ether_stomp', 'hunger_kindling', 'great_feast'] as const;
}
store.getState().advancePhase();
let state = store.getState();
let khargalNow = state.units.find(item => item.id === khargalUnit.id)!;
expect(
  Boolean(khargalNow.ethermationCard) &&
    (khargalNow.ethermationDeck?.length ?? 0) === 4,
  'Эфирнация не открыта в начале Хода',
);
expect(
  (khargalNow.temporaryActionTiles ?? []).filter(tile => tile.ethermation).length === 3,
  'Действия открытой Эфирнации не добавлены',
);

// Фаза VI: карта возвращается в колоду.
store.setState({ phase: 'endOfTurn' });
store.getState().advancePhase();
khargalNow = store.getState().units.find(item => item.id === khargalUnit.id)!;
expect(
  !khargalNow.ethermationCard &&
    (khargalNow.ethermationDeck?.length ?? 0) === 5,
  'Карта Эфирнации не вернулась в колоду',
);
expect(
  !(khargalNow.temporaryActionTiles ?? []).some(tile => tile.ethermation),
  'Действия Эфирнации остались после конца Хода',
);

// Ярость I: совместная активация.
setTurn('fury');
store.getState().selectAction(targetFor('fury', 1).id);
store.getState().resolveAbilityChoice(allyAUnit.id);
state = store.getState();
const furyA = state.units.find(item => item.id === allyAUnit.id)!;
const furyKhargal = state.units.find(item => item.id === khargalUnit.id)!;
expect(
  furyA.coActivationGroupId === furyKhargal.coActivationGroupId &&
    Boolean(furyA.coActivationGroupId),
  'Ярость не связала Харгала и союзника',
);
store.getState().finishActivation();
state = store.getState();
expect(
  state.currentPlayer === 'player1' &&
    Boolean(state.pendingActivationGroupId) &&
    !state.units.find(item => item.id === allyAUnit.id)?.activated,
  'После Активации Харгала очередь перешла сопернику вместо союзника',
);
store.getState().beginActivation(allyAUnit.id);
state = store.getState();
expect(
  state.activation?.unitId === allyAUnit.id,
  'Союзник не смог активироваться в рамках Совместной Активации',
);

// Ярость II/III: рывок и бонус к Атаке Ближнего Боя.
setTurn('fury');
store.getState().selectAction(targetFor('fury', 3).id);
store.getState().resolveAbilityChoice(allyAUnit.id);
state = store.getState();
const furyBuffed = state.units.find(item => item.id === allyAUnit.id)!;
expect(
  (furyBuffed.temporaryActionTiles ?? []).some(
    tile => tile.id === `ether:fury-rush:${allyAUnit.id}`,
  ),
  'Ярость III не выдала рывок',
);
expect(furyBuffed.meleeAttackBonus === 1, 'Ярость III не дала +1 кубик Атаки');

// Хаос: враг получает хотя бы один Маркер Состояния.
setTurn('chaos');
store.getState().selectAction(targetFor('chaos', 3).id);
store.getState().resolveAbilityChoice(enemyUnit.id);
state = store.getState();
const chaosEnemy = state.units.find(item => item.id === enemyUnit.id)!;
expect(
  chaosEnemy.stateMarkers.length >= 1,
  `Хаос не наложил Маркеры: ${chaosEnemy.stateMarkers.join(', ')}`,
);

// Эфирный Топот: реактивация Вепря.
setTurn('ether_stomp');
state = store.getState();
store.setState({
  units: state.units.map(item =>
    item.id === boarUnit.id ? { ...item, activated: true } : item,
  ),
});
store.getState().selectAction(targetFor('ether_stomp', 3).id);
store.getState().resolveAbilityChoice(boarUnit.id);
state = store.getState();
expect(
  state.pendingReactivation?.unitId === boarUnit.id,
  'Эфирный Топот не поставил Вепря в очередь реактивации',
);
expect(
  !state.units.find(item => item.id === boarUnit.id)?.activated,
  'Вепрь не снят с активированного состояния',
);

// Разжигание Голода: статус и выбор Гекса перемещения.
setTurn('hunger_kindling');
store.getState().selectAction(targetFor('hunger_kindling', 3).id);
store.getState().resolveAbilityChoice(allyAUnit.id);
state = store.getState();
const hungry = state.units.find(item => item.id === allyAUnit.id)!;
expect(hungry.statuses.includes('hunger'), 'Разжигание Голода не дало Голод');
expect(
  state.pendingAbilityChoice?.payload?.stage === 'etherHungerDestination',
  'Разжигание Голода не открыло выбор Гекса',
);
const destination = state.pendingAbilityChoice!.options[0]!.id;
store.getState().resolveAbilityChoice(destination);
state = store.getState();
const movedHungry = state.units.find(item => item.id === allyAUnit.id)!;
expect(
  hexKey(movedHungry.position) === destination,
  'Разжигание Голода не переместило союзника',
);

// Великий Пир: до трёх союзников получают Разгул и теряют маркеры.
setTurn('great_feast');
state = store.getState();
store.setState({
  units: state.units.map(item =>
    item.id === allyAUnit.id
      ? { ...item, stateMarkers: ['bleeding' as const] }
      : item,
  ),
});
store.getState().selectAction(targetFor('great_feast', 3).id);
store.getState().resolveAbilityChoice(allyAUnit.id);
state = store.getState();
expect(
  state.pendingAbilityChoice?.payload?.stage === 'etherFeastNext',
  'Великий Пир не предложил второго союзника',
);
store.getState().resolveAbilityChoice(allyBUnit.id);
state = store.getState();
expect(
  state.pendingAbilityChoice?.payload?.stage === 'etherFeastNext',
  'Великий Пир не предложил третьего союзника',
);
store.getState().resolveAbilityChoice(allyCUnit.id);
state = store.getState();
for (const id of [allyAUnit.id, allyBUnit.id, allyCUnit.id]) {
  expect(
    state.units.find(item => item.id === id)?.statuses.includes('rampage'),
    `Великий Пир не дал Разгул миниатюре ${id}`,
  );
}
expect(
  !state.units.find(item => item.id === allyAUnit.id)?.stateMarkers.includes('bleeding'),
  'Великий Пир не снял Маркер',
);


console.log('ethermations-smoke: ok');
