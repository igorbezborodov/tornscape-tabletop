import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexNeighbors, hexKey } from '../src/lib/hex';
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

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const playerOne = base.units.filter(unit => unit.player === 'player1');
const [first, second, third] = playerOne;
if (!first || !second || !third) throw new Error('Нужно три миниатюры Игрока 1');
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const spots = [center, ...hexNeighbors(center).slice(0, 2)];

const cleanUnit = (unit: Unit, position: typeof center): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  orientation: 0,
  deployed: true,
  reserve: false,
  activated: false,
  reactivations: 0,
  hp: 15,
  maxHp: 15,
  timeMarkers: 0,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  faithDomains: [],
  attackTiles: [],
  equipment: [],
  equipmentBonuses: undefined,
  scenarioArtifact: undefined,
  pendingDeathSave: undefined,
  dead: false,
});

store.setState({
  units: base.units.map(unit => {
    const index = playerOne.findIndex(item => item.id === unit.id);
    if (index >= 0) return cleanUnit(unit, spots[index]!);
    return {
      ...unit,
      deployed: false,
      reserve: false,
      hp: 1,
      stateMarkers: [],
      statuses: [],
      keywords: [],
      abilities: [],
      equipment: [],
    };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  ethereal: emptyEtherealState(),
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
  matchFinished: false,
});

store.getState().beginActivation(first.id);
let state = store.getState();
console.log('first activation', state.activation?.unitId, state.units.find(u => u.id === first.id)?.timeMarkers);
if (state.activation?.unitId !== first.id) throw new Error('Первая Активация не началась');

store.getState().beginActivation(second.id);
state = store.getState();
const firstAfterSwitch = state.units.find(unit => unit.id === first.id)!;
const secondActive = state.units.find(unit => unit.id === second.id)!;
const startLogs = state.logs.filter(entry => entry.text.includes('начинает Активацию'));
console.log(
  'switch to second',
  state.activation?.unitId,
  firstAfterSwitch.timeMarkers,
  secondActive.timeMarkers,
  startLogs.map(entry => entry.text),
);
if (state.activation?.unitId !== second.id) throw new Error('Не удалось переключиться на вторую миниатюру');
if (firstAfterSwitch.timeMarkers !== 0) throw new Error('Маркеры Времени первой миниатюры не откатились');
if (secondActive.timeMarkers !== 2) throw new Error('Вторая миниатюра не получила Маркеры Времени');
if (startLogs.length !== 1 || !startLogs[0]!.text.includes(second.name)) {
  throw new Error('В журнале остался запуск отменённой Активации');
}

// Ещё одно переключение до Действий: снимок должен обновиться.
store.getState().beginActivation(third.id);
state = store.getState();
console.log('switch to third', state.activation?.unitId);
if (state.activation?.unitId !== third.id) throw new Error('Не удалось переключиться на третью миниатюру');
if (state.units.find(unit => unit.id === second.id)?.timeMarkers !== 0) {
  throw new Error('Маркеры Времени второй миниатюры не откатились');
}

// После первого Действия смена запрещена.
const active = state.activation!;
store.setState({
  activation: {
    ...active,
    usage: { ...active.usage, actionIds: ['step'], timeSpent: 1 },
  },
});
store.getState().beginActivation(first.id);
state = store.getState();
console.log('blocked after action', state.activation?.unitId, state.logs[0]?.text);
if (state.activation?.unitId !== third.id) throw new Error('Смена после Действия должна быть запрещена');
if (!state.logs.some(entry => entry.text.includes('Сменить миниатюру можно только'))) {
  throw new Error('Нет сообщения о запрете смены после Действия');
}

// Групповая Активация: пока никто из группы не действовал, можно
// переключиться на миниатюру вне группы.
store.setState(current => ({
  units: current.units.map(unit => {
    if (unit.id === first.id || unit.id === second.id) {
      return {
        ...unit,
        activated: false,
        reactivations: 0,
        coActivationGroupId: 'test-co-group',
        timeMarkers: 0,
      };
    }
    if (unit.id === third.id) {
      return {
        ...unit,
        activated: false,
        reactivations: 0,
        coActivationGroupId: undefined,
      };
    }
    return unit;
  }),
  activation: null,
  activeUnitId: null,
  pendingActivationGroupId: null,
}));
store.getState().beginActivation(first.id);
state = store.getState();
if (state.pendingActivationGroupId !== 'test-co-group') {
  throw new Error('Совместная Активация не создала общую группу');
}
store.getState().beginActivation(third.id);
state = store.getState();
if (state.activation?.unitId !== third.id) {
  throw new Error('Не удалось выйти из общей группы до первого Действия');
}
if (state.pendingActivationGroupId !== null) {
  throw new Error('После выхода из группы её блокировка должна сниматься');
}

console.log('OK activation switch');
