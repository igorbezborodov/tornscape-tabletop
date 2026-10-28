import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexNeighbors, hexKey } from '../src/lib/hex';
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
const actorBase = base.units.find(unit => unit.player === 'player1')!;
const bearerBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const bearerHex = hexNeighbors(center)[0]!;
const faithAction: ActionTile = {
  id: 'test-faith-action',
  name: 'Открыть Врата',
  kind: 'summon',
  timeCost: 2,
  range: 0,
  faithCost: { domain: 'otraaks', amount: 1 },
  summon: { kind: 'marauder', name: 'Мародер', limit: 1 },
};
const actor: Unit = {
  ...actorBase,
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
  keywords: [],
  abilities: [],
  faithDomains: ['otraaks'],
  attackTiles: [faithAction],
  equipment: [],
};
const bearer: Unit = {
  ...bearerBase,
  position: bearerHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 15,
  maxHp: 15,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  attackTiles: [],
  equipment: [
    {
      slug: 'seal_of_the_eradication_of_heresy',
      name: 'Печать Искоренения Ереси',
      points: 5,
      discarded: false,
    },
  ],
};
store.setState({
  units: base.units.map(unit => {
    if (unit.id === actor.id) return actor;
    if (unit.id === bearer.id) return bearer;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: actor.id,
  activation: {
    unitId: actor.id,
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
    player1: { torgvar: 0, otraaks: 2, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 2, player2: 0 },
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

store.getState().selectAction(faithAction.id);
let state = store.getState();
console.log(
  'pending',
  state.pendingFaithAction?.actionName,
  state.activation?.selectedActionId,
  state.activation?.reachable.length,
  state.logs.slice(0, 4).map(entry => entry.text),
);
if (!state.pendingFaithAction) throw new Error('Окно Печати не открылось');
store.getState().resolveFaithActionCancellation(bearer.id);
state = store.getState();
const bearerAfter = state.units.find(unit => unit.id === bearer.id)!;
const actorAfter = state.units.find(unit => unit.id === actor.id)!;
const seal = bearerAfter.equipment?.find(
  item => item.slug === 'seal_of_the_eradication_of_heresy',
);
console.log(
  'cancelled',
  seal?.discarded,
  actorAfter.timeMarkers,
  state.faithByDomain.player1.otraaks,
  state.logs[0]?.text,
);
if (!seal?.discarded) {
  throw new Error('Печать не сброшена после отмены действия');
}

console.log('OK seal cancellation');
