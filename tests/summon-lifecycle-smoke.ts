import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
  type RosterUnitAction,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const action = (
  id: string,
  property: string,
  summon: string,
): RosterUnitAction => ({
  id,
  source: 'back',
  row: 1,
  sortOrder: 0,
  name: 'ОТКРЫТЬ «ВРАТА»',
  kind: 'action',
  timeCost: 2,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [property],
  text: `Призвать ${summon}. Расположите в пределах одного гексона от Монаха. Вы можете активировать ее в этом ходу по общим правилам. Лимит: 1`,
});

const marauderTile = cardActionToTile(action('gate:marauder', 'Стоимость: 1 красный ромб', 'Мародера'));
const succubusTile = cardActionToTile(action('gate:succubus', 'Стоимость: 3 красных ромба', 'Суккуба'));
console.log('summon tiles', marauderTile.kind, marauderTile.summon, marauderTile.faithCost);
if (
  marauderTile.kind !== 'summon' ||
  marauderTile.summon?.kind !== 'marauder' ||
  marauderTile.summon.limit !== 1 ||
  marauderTile.faithCost?.domain !== 'otraaks' ||
  marauderTile.faithCost.amount !== 1
) {
  throw new Error('Плитка «Открыть Врата» (Мародер) разобрана неверно');
}
if (
  succubusTile.summon?.kind !== 'succubus' ||
  succubusTile.faithCost?.amount !== 3
) {
  throw new Error('Плитка «Открыть Врата» (Суккуб) разобрана неверно');
}

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const monkBase = base.units.find(unit => unit.player === 'player1')!;
const foe = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const monk: Unit = {
  ...monkBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 15,
  maxHp: 15,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: ['Живой', 'Человек'],
  abilities: [{ name: 'ЖИВЫЕ «ВРАТА»', text: '' }],
  faithDomains: ['otraaks'],
  attackTiles: [marauderTile, succubusTile],
  equipment: [],
};

store.setState({
  units: base.units.map(unit => {
    if (unit.id === monk.id) return monk;
    if (unit.id === foe.id) {
      return {
        ...unit,
        position: center,
        deployed: false,
        reserve: false,
        hp: 15,
        stateMarkers: [],
        statuses: [],
      };
    }
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: monk.id,
  activation: {
    unitId: monk.id,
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
  ethereal: emptyEtherealState(),
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 3, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 3, player2: 0 },
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  pendingFaithAction: null,
  pendingSurface: null,
  pendingFaithChoices: [],
  pendingGodCard: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

store.getState().selectAction(marauderTile.id);
let state = store.getState();
const summoned = state.units.find(unit => unit.summoned?.kind === 'marauder');
console.log(
  'summoned',
  summoned?.name,
  summoned?.summoned,
  summoned?.activated,
  state.faithByDomain.player1.otraaks,
  state.units.find(unit => unit.id === monk.id)?.timeMarkers,
);
if (!summoned) throw new Error('Мародер не призван');
if (summoned.summoned?.sourceUnitId !== monk.id) {
  throw new Error('У призыва не записан источник');
}
if (summoned.summoned?.dependsOnSource !== true) {
  throw new Error('Живые Врата не связаны с источником');
}
if (summoned.activated !== false) {
  throw new Error('Призыв Живых Врат должен быть доступен для активации в этот ход');
}
if (state.faithByDomain.player1.otraaks !== 2) {
  throw new Error('Стоимость Веры за Врата не списана');
}
if (state.units.find(unit => unit.id === monk.id)?.timeMarkers !== 0) {
  throw new Error('Маркеры Времени за Врата не списаны');
}

// Источник не может активироваться, пока призыв жив.
store.setState({
  activation: null,
  activeUnitId: null,
  phase: 'activation',
  currentPlayer: 'player1',
});
store.getState().beginActivation(monk.id);
state = store.getState();
console.log('source lock', state.logs[0]?.text);
if (state.activation?.unitId === monk.id) {
  throw new Error('Монах активировался при живом призыве');
}
if (!state.logs.some(entry => entry.text.includes('не может активироваться'))) {
  throw new Error('Нет сообщения о запрете активации источника');
}

// Если источник погиб, призыв уничтожается при следующей активации.
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === monk.id ? { ...unit, hp: 0, dead: true } : unit,
  ),
  activation: null,
  activeUnitId: null,
  phase: 'activation',
  currentPlayer: 'player1',
  selectionStack: [],
  logs: [],
});
store.getState().beginActivation(summoned.id);
state = store.getState();
const destroyed = state.units.find(unit => unit.id === summoned.id)!;
console.log('source death', destroyed.hp, destroyed.dead, state.logs[0]?.text);
if (!destroyed.dead) {
  throw new Error('Призыв не уничтожен после гибели источника');
}
if (!state.logs.some(entry => entry.text.includes('источник'))) {
  throw new Error('Нет сообщения об уничтожении призыва без источника');
}

// Содержание призыва: без 1 красной Веры в начале Активации он погибает.
state = store.getState();
const revivedMonk = state.units.find(unit => unit.id === monk.id)!;
store.setState({
  units: state.units.map(unit =>
    unit.id === monk.id
      ? {
          ...revivedMonk,
          hp: 15,
          dead: false,
          timeMarkers: 2,
          activated: false,
        }
      : unit,
  ),
  activation: {
    unitId: monk.id,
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
  activeUnitId: monk.id,
  phase: 'activation',
  currentPlayer: 'player1',
  faithByDomain: {
    ...state.faithByDomain,
    player1: { ...state.faithByDomain.player1, otraaks: 1 },
  },
  faithMarkers: { ...state.faithMarkers, player1: 1 },
  selectionStack: [],
  logs: [],
});
store.getState().selectAction(marauderTile.id);
state = store.getState();
const secondSummon = state.units.filter(
  unit => unit.summoned?.kind === 'marauder' && !unit.dead,
).at(-1);
if (!secondSummon) throw new Error('Повторный призыв не создан');
store.setState({
  activation: null,
  activeUnitId: secondSummon.id,
  phase: 'activation',
  currentPlayer: 'player1',
  faithByDomain: {
    ...state.faithByDomain,
    player1: { ...state.faithByDomain.player1, otraaks: 0 },
  },
  faithMarkers: { ...state.faithMarkers, player1: 0 },
  selectionStack: [],
  logs: [],
});
store.getState().beginActivation(secondSummon.id);
state = store.getState();
const starved = state.units.find(unit => unit.id === secondSummon.id)!;
console.log('upkeep', starved.dead, state.logs[0]?.text);
if (!starved.dead) {
  throw new Error('Призыв не погиб без оплаты содержания');
}
if (!state.logs.some(entry => entry.text.includes('не оплатила'))) {
  throw new Error('Нет сообщения о неоплаченном содержании призыва');
}

console.log('OK summon lifecycle');
