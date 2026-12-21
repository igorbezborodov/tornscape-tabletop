import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { applyAgentCommand } from '../src/agent/legal';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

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
const active = base.units.find(unit => unit.player === 'player1')!;
const target = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 2) throw new Error('Не найдены равнинные гексы');
const disease = {
  slug: 'disease',
  name: 'Болезнь',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Цель получает Маркеры Состояний «Отравление», «Оглушение» и «Замедление».',
};
const lightning = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Цель получает Маркер «Оглушение» и 1 урон.',
};
const prepareState = (card: typeof disease) =>
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: active.id,
    activation: {
      unitId: active.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
      selectedTargetId: null, counterOptions: [], pendingCounters: [],
      startPosition: plainHexes[0],
    },
    units: base.units.map(unit => ({
      ...unit,
      deployed: true,
      reserve: false,
      hp: unit.id === target.id ? 10 : 8,
      maxHp: unit.id === target.id ? 10 : 8,
      position: unit.id === target.id ? plainHexes[1] : plainHexes[0],
      statuses: unit.id === target.id ? ['rampage' as const] : [],
      stateMarkers: [],
    })),
    godHand: { player1: [card], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
      player2: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
    },
    faithMarkers: { player1: 10, player2: 10 },
    pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
    pendingRampageCancel: null,
    selectionStack: [], logs: [], matchFinished: false,
  });

prepareState(disease);
store.getState().prepareGodCard('disease');
if (!store.getState().pendingGodCard) throw new Error('Болезнь не подготовлена');
store.getState().playGodCard(target.id);
let state = store.getState();
let targetAfter = state.units.find(unit => unit.id === target.id)!;
console.log(
  'after disease',
  targetAfter.stateMarkers,
  targetAfter.statuses,
  state.pendingRampageCancel?.map(entry => entry.marker),
);
if (targetAfter.stateMarkers.length !== 3) {
  throw new Error('Болезнь не наложила три Маркера');
}
if (!state.pendingRampageCancel || state.pendingRampageCancel.length !== 3) {
  throw new Error('Разгул не предложил отменить полученные Маркеры');
}
const firstEntry = state.pendingRampageCancel[0]!;
// ID лидеров и спутников содержат двоеточия внутри идентификатора.
const id0 = 'rampage-p2-hero:hronk:' + firstEntry.id;
store.setState({ pendingRampageCancel: state.pendingRampageCancel!.map(
  e => e.id === firstEntry.id ? { ...e, id: id0 } : e,
) });
if (!applyAgentCommand({ type: 'promptOption', optionId: 'cancel:' + id0 })) {
  throw new Error('Команда Разгула отклонена');
}
state = store.getState();
targetAfter = state.units.find(unit => unit.id === target.id)!;
console.log(
  'after cancel',
  targetAfter.stateMarkers,
  targetAfter.statuses,
  state.pendingRampageCancel,
);
if (targetAfter.statuses.includes('rampage')) {
  throw new Error('Отмена Маркера не сняла Разгул');
}
if (targetAfter.stateMarkers.includes(firstEntry.marker)) {
  throw new Error('Выбранный Маркер не был отменён');
}
if (targetAfter.stateMarkers.length !== 2) {
  throw new Error('Отмена одного Маркера затронула остальные');
}
if (state.pendingRampageCancel) {
  throw new Error('Окно Разгула осталось после потери статуса');
}

prepareState(lightning);
store.getState().prepareGodCard('lightning');
store.getState().playGodCard(target.id);
for (let guard = 0; guard < 24 && store.getState().pendingAttackStage; guard += 1) {
  store.getState().continueAttack(true);
}
state = store.getState();
targetAfter = state.units.find(unit => unit.id === target.id)!;
const keepEntry = state.pendingRampageCancel?.[0];
if (!keepEntry) throw new Error('Разгул не предложил отменить Молнию');
// ID лидеров и спутников содержат двоеточия внутри идентификатора.
const id1 = 'rampage-p2-hero:hronk:' + keepEntry.id;
store.setState({ pendingRampageCancel: state.pendingRampageCancel!.map(
  e => e.id === keepEntry.id ? { ...e, id: id1 } : e,
) });
if (!applyAgentCommand({ type: 'promptOption', optionId: 'keep:' + id1 })) {
  throw new Error('Команда Разгула отклонена');
}
state = store.getState();
targetAfter = state.units.find(unit => unit.id === target.id)!;
console.log('after keep', targetAfter.stateMarkers, targetAfter.statuses);
if (!targetAfter.statuses.includes('rampage')) {
  throw new Error('Отказ от отмены снял Разгул');
}
if (!targetAfter.stateMarkers.includes('stunned')) {
  throw new Error('Отказ от отмены убрал Маркер');
}
if (state.pendingRampageCancel) {
  throw new Error('Окно Разгула не закрылось после решения');
}
console.log('OK rampage cancel');
