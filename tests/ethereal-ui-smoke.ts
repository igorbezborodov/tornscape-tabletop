import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors, hexsonNeighbors, hexsonOf } from '../src/lib/hex';
import { makeEtherealDraw } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
const initialOrientations = new Set(
  base.whirlwinds.map(whirlwind => whirlwind.orientation ?? 2),
);
console.log('initial orientations', [...initialOrientations]);
if (initialOrientations.size < 2) {
  throw new Error('Стартовые направления Вихрей не различаются');
}

const researcherBase = base.units.find(unit => unit.player === 'player1')!;
const allyBase = base.units.filter(unit => unit.player === 'player1')[1]!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const allyHex = hexNeighbors(center)[0]!;
const centerHexson = hexsonOf(center, base.hexsonCenters);
const secondHexson = hexsonNeighbors(centerHexson)[0]!;
const whirlwinds = [
  {
    id: 'test-ww-a',
    position: centerHexson,
    etherCrystals: 3,
    allegiance: null as const,
    domain: null,
    orientation: 0,
  },
  {
    id: 'test-ww-b',
    position: secondHexson,
    etherCrystals: 5,
    allegiance: null as const,
    domain: null,
    orientation: 3,
  },
];
const investigate: ActionTile = {
  id: 'test-investigate',
  name: 'Исследовать',
  kind: 'investigate',
  timeCost: 1,
  range: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const researcher: Unit = {
  ...researcherBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 15,
  maxHp: 15,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  faithDomains: [],
  attackTiles: [investigate],
  equipment: [],
};
const ally: Unit = {
  ...allyBase,
  position: allyHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 14,
  maxHp: 15,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: ['Живой'],
  abilities: [],
  attackTiles: [],
  equipment: [],
};

store.setState({
  units: base.units.map(unit =>
    unit.id === researcher.id
      ? researcher
      : unit.id === ally.id
        ? ally
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  whirlwinds,
  terrain: new Map(),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: researcher.id,
  activation: {
    unitId: researcher.id,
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
  },
  pendingActionRoll: null,
  ethereal: {
    deck: [],
    unreturned: [],
    draws: [],
    context: null,
    resolving: false,
  },
  matchFinished: false,
});

store.getState().selectAction(investigate.id);
let state = store.getState();
let request = [...state.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'investigateWhirlwind');
console.log('whirlwind choices', request?.options.map(option => option.label));
if (!request || request.options.length < 2) {
  throw new Error('Нет выбора между Вихрями');
}
const chosenId = request.options[0]!.id;
store.getState().chooseInvestigateWhirlwind(chosenId);
state = store.getState();
console.log(
  'chosen',
  chosenId,
  state.selectionStack.length,
  state.pendingActionRoll?.actionId,
);
if (!state.pendingActionRoll) {
  throw new Error('После выбора Вихря не начался бросок Исследования');
}
store.setState({
  pendingActionRoll: {
    ...state.pendingActionRoll,
    dice: [{ id: 'fixed-success', type: 'attack', face: 'success' }],
  },
});
store.getState().continueActionRoll();
state = store.getState();
const researched = state.whirlwinds.find(item => item.id === chosenId)!;
const untouched = state.whirlwinds.find(item => item.id !== chosenId)!;
console.log('whirlwind ether after research', researched.etherCrystals, untouched.etherCrystals);
if (researched.etherCrystals >= 3 || untouched.etherCrystals !== 5) {
  throw new Error('Исследование ушло не в выбранный Вихрь');
}

// Жаровня: журнал должен показывать фактическое «было → стало».
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === ally.id
      ? {
          ...unit,
          hp: 13,
          maxHp: 15,
          keywords: ['Живой'],
          stateMarkers: [],
          statuses: [],
        }
      : unit.id === researcher.id
        ? { ...unit, hp: 15, maxHp: 15, stateMarkers: [], statuses: [] }
        : unit,
  ),
  ethereal: {
    deck: [],
    unreturned: [],
    draws: [makeEtherealDraw('brazier', 'positive')],
    context: {
      unitId: researcher.id,
      player: 'player1',
      whirlwindId: chosenId,
      whirlwindPosition: centerHexson,
      source: 'researchSuccess',
    },
    resolving: false,
  },
  selectionStack: [],
  pendingActionRoll: null,
  matchFinished: false,
});
store.getState().resolveNextEthereal();
state = store.getState();
const healed = state.units.find(unit => unit.id === ally.id)!;
const healLog = state.logs.find(entry => entry.text.includes('восстанавливает'));
console.log('brazier', healed.hp, healLog?.text);
if (healed.hp !== 14) throw new Error('Жаровня не восстановила Жизнь');
if (!healLog?.text.includes('13 → 14/15')) {
  throw new Error('Журнал Жаровни показывает неверные Жизни');
}

// Губительный Туман: перемещение тоже выбирается на поле, а не списком координат.
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === researcher.id
      ? { ...unit, position: center, deployed: true, reserve: false }
      : unit.id === ally.id
        ? { ...unit, position: allyHex, deployed: true, reserve: false }
        : { ...unit, deployed: false, reserve: false },
  ),
  terrain: new Map(),
  ethereal: {
    deck: [],
    unreturned: [],
    draws: [makeEtherealDraw('destructive_fog', 'positive')],
    context: {
      unitId: researcher.id,
      player: 'player1',
      whirlwindId: chosenId,
      whirlwindPosition: centerHexson,
      source: 'researchSuccess',
    },
    resolving: true,
  },
  selectionStack: [],
  pendingActionRoll: null,
  matchFinished: false,
});
store.getState().resolveNextEthereal();
state = store.getState();
request = [...state.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
if (!request) throw new Error('Туман не предложил перемещение союзников');
store.getState().chooseEtherealOption('all');
state = store.getState();
request = [...state.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
const fogHexOption = request?.options.find(option => /^-?\d+,-?\d+$/.test(option.id));
console.log(
  'fog direction',
  request?.kind,
  request?.options.map(option => option.label),
);
if (request?.kind !== 'hex') {
  throw new Error('Перемещение Тумана не использует подсветку поля');
}
if (!request.options.some(option => option.id === 'skip')) {
  throw new Error('Туман не даёт оставить миниатюру на месте');
}
if (fogHexOption) {
  store.getState().chooseEtherealOption(fogHexOption.id);
  state = store.getState();
  console.log(
    'fog moved log',
    state.logs.find(entry => entry.text.includes('перемещается на 1 Гекс'))?.text,
  );
  if (!state.logs.some(entry => entry.text.includes('перемещается на 1 Гекс'))) {
    throw new Error('Перемещение по подсвеченному Гексу не сработало');
  }
}

console.log('OK ethereal ui');
