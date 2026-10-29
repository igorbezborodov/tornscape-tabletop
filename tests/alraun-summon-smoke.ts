import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { actionsFor } from '../src/lib/actions';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const alraunAction = cardActionToTile({
  id: 'brammn-call',
  name: 'ПРИЗЫВ АЛЬРАУНА',
  kind: 'action',
  timeCost: 1,
  range: 1,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: ['Стоимость Веры: 1'],
  text: 'Призвать Миниатюру Альраун, Семя Аэнта Лимит: 2',
} as never);
const aentAction = cardActionToTile({
  id: 'aent-call',
  name: 'ПРИЗЫВ',
  kind: 'action',
  timeCost: 1,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [],
  text: 'Призвать Миниатюру Альраун, Семя Аэнта',
} as never);

if (
  alraunAction.kind !== 'summon' ||
  alraunAction.summon?.kind !== 'alraune' ||
  alraunAction.summon.limit !== 2 ||
  alraunAction.faithCost?.domain !== 'rouna' ||
  alraunAction.faithCost.amount !== 1
) {
  throw new Error('ПРИЗЫВ АЛЬРАУНА не распознан как призыв Альрауна');
}
if (
  aentAction.kind !== 'summon' ||
  aentAction.summon?.kind !== 'alraune' ||
  aentAction.summon.limit !== 2 ||
  aentAction.faithCost
) {
  throw new Error('ПРИЗЫВ Великого Аэнта не распознан');
}
if (alraunAction.summon.dependsOnSource !== false) {
  throw new Error('Альраун ошибочно зависит от источника');
}

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const actor = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const grid = new Set(base.grid.map(hexKey));
const center = base.grid.find(
  hex => hexNeighbors(hex).every(next => grid.has(hexKey(next))),
)!;
const caster: Unit = {
  ...actor,
  position: center,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  attackTiles: [alraunAction],
  abilities: [],
  keywords: [],
  equipment: [],
};
store.setState({
  ...base,
  units: [caster, { ...enemy, deployed: false, reserve: false }],
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  ethereal: emptyEtherealState(),
  selectionStack: [],
  reachable: [],
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 1, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 1, player2: 0 },
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(caster.id);
store.getState().selectAction(alraunAction.id);
const state = store.getState();
const summoned = state.units.find(unit => unit.summoned?.kind === 'alraune');
if (!summoned) throw new Error('Альраун не призван');
if (hexDistance(summoned.position, center) > 1) {
  throw new Error('Альраун выставлен не в смежном Гексе');
}
if (summoned.summoned?.dependsOnSource !== false || summoned.summoned?.upkeepAmount) {
  throw new Error('У Альрауна ошибочное содержание или зависимость');
}
if ((state.faithByDomain.player1.rouna ?? 0) !== 0) {
  throw new Error('Стоимость Веры за призыв не списана');
}
if (state.logs.some(entry => entry.text.includes('Открыть Врата'))) {
  throw new Error('Призыв Альрауна залогирован как Живые Врата');
}
const alraunTiles = actionsFor(summoned);
if (
  alraunTiles.some(tile => tile.kind === 'investigate') ||
  alraunTiles.some(tile => tile.kind === 'takeItem')
) {
  throw new Error('У Альрауна появились действия, которых нет на карте');
}

console.log('OK Alraun summons from card actions');
