/**
 * Бот должен направлять Веру за критический успех в домен, карты которого
 * реально лежат у него в руке, а не просто брать первый доступный цвет.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import type { GodCardInput } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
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

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['otraaks'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: '',
};

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;

useGameStore.setState(state => ({
  ...state,
  units: state.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
      : { ...unit, deployed: true, reserve: false },
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [lightning, lightning], player2: [] },
  faithByDomain: {
    player1: { torgvar: 1, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 1, player2: 0 },
  pendingFaithChoices: [
    {
      id: 'faith-test',
      player: 'player1',
      unitId: p1.id,
      unitName: p1.name,
      amount: 1,
      fromDomain: 'torgvar',
      domains: ['torgvar', 'otraaks'],
    },
  ],
  selectionStack: [],
  godStack: [],
  godReactionWindow: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  matchFinished: false,
}));

const state = useGameStore.getState();
const prompt = promptFor(state);
if (
  prompt?.kind !== 'selection' ||
  prompt.payload?.purpose !== 'faithChoice'
) {
  throw new Error(`Ожидался выбор домена Веры, получено ${prompt?.kind}`);
}
const commands = legalCommandsFor(state, prompt.player);
const policy = createHeuristicPolicy(7);
const decision = policy({
  state,
  observation: observationFor(state, prompt.player),
  prompt,
  commands,
});
if (
  !decision ||
  decision.command.type !== 'promptOption' ||
  decision.command.optionId !== 'otraaks'
) {
  throw new Error(
    `Бот выбрал не Отраакс, а ${decision?.command.type === 'promptOption' ? decision.command.optionId : 'ничего'}`,
  );
}
if (!applyAgentCommand(decision.command)) {
  throw new Error('Команда выбора домена не применилась');
}
const after = useGameStore.getState();
if (
  after.faithByDomain.player1.otraaks !== 1 ||
  after.faithByDomain.player1.torgvar !== 0
) {
  throw new Error(
    `Вера направлена не в Отраакс: ${JSON.stringify(after.faithByDomain.player1)}`,
  );
}
// «Печать Истовой Веры»: тот же принцип — домен под карты в руке.
useGameStore.setState(current => ({
  ...current,
  pendingFaithChoices: [],
  pendingSealFaith: {
    unitId: p1.id,
    player: 'player1',
    unitName: p1.name,
  },
  faithByDomain: {
    ...current.faithByDomain,
    player1: { torgvar: 0, otraaks: 1, rouna: 0, noktiis: 0 },
  },
}));
const sealState = useGameStore.getState();
const sealPrompt = promptFor(sealState);
if (sealPrompt?.kind !== 'sealFaith') {
  throw new Error(`Ожидался выбор домена Печати, получено ${sealPrompt?.kind}`);
}
const sealCommands = legalCommandsFor(sealState, sealPrompt.player);
const sealPolicy = createHeuristicPolicy(9);
const sealDecision = sealPolicy({
  state: sealState,
  observation: observationFor(sealState, sealPrompt.player),
  prompt: sealPrompt,
  commands: sealCommands,
});
if (
  !sealDecision ||
  sealDecision.command.type !== 'promptOption' ||
  sealDecision.command.optionId !== 'otraaks'
) {
  throw new Error('Печать Истовой Веры направила маркер не в домен своих карт');
}
applyAgentCommand(sealDecision.command);
if (useGameStore.getState().faithByDomain.player1.otraaks !== 2) {
  throw new Error('Печать Истовой Веры не добавила маркер Отраакса');
}
console.log('agent-faith-choice-smoke: ok');
