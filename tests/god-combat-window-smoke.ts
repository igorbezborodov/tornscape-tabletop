import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import type { ActionTile, GodCardInput } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
    health: 10, defenseDice: 0, moveStep: 3, size: 'infantry',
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
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const tile: ActionTile = {
  id: 'combat-test', name: 'Тестовая атака', kind: 'meleeAttack', timeCost: 1,
  range: 1, damage: 1, damageType: 'physical', pool: { attack: 1, agility: 0, mastery: 0 },
};
const card: GodCardInput = {
  slug: 'will_of_light', name: 'Воля Света', faithCost: 0, domains: [], tags: [],
  rarity: 'common', limit: 3,
  conditionText: 'Перед совершением броска кубиков Защиты.',
  effectText: '',
};
store.setState(current => ({
  ...current,
  units: [
    { ...p1, position: { q: 9, r: 0 }, deployed: true, reserve: false, hp: 10, maxHp: 10, attackTiles: [tile], timeMarkers: 2, activated: false, stateMarkers: [], statuses: [] },
    { ...p2, position: { q: 9, r: 1 }, deployed: true, reserve: false, hp: 10, maxHp: 10, defensePool: { defense: 0, agility: 0 }, attackTiles: [], activated: false, stateMarkers: [], statuses: [] },
  ],
  terrain: new Map(), whirlwinds: [], poisonClouds: [], smokeCharges: [], scenarioMarkers: [],
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: p1.id,
  activation: {
    unitId: p1.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], selectedTargetId: null,
    hazardsTriggered: [], counterOptions: [], pendingCounters: [],
  },
  selectionStack: [], pendingAttack: null, pendingAttackStage: null,
  godHand: { player1: [], player2: [card] },
  faithByDomain: { player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 }, player2: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 } },
  faithMarkers: { player1: 0, player2: 4 },
  godReactionWindow: null, godReactionSkipKey: null, godPriority: null,
  logs: [], matchFinished: false, ethereal: { ...current.ethereal, deck: [], unreturned: [] },
}));
store.getState().selectAction(tile.id);
store.getState().confirmAttack(p2.id, { skipReactions: true });
for (let i = 0; i < 8; i += 1) {
  const stage = store.getState().pendingAttackStage;
  console.log('stage', stage?.phase, 'window', store.getState().godReactionWindow?.timing);
  if (!stage) break;
  if (stage.phase === 'attackerReroll') break;
  store.getState().continueAttack();
}
console.log('before defend continue', store.getState().pendingAttackStage?.phase);
store.getState().continueAttack();
const state = store.getState();
console.log('after continue window', state.godReactionWindow, 'stage', state.pendingAttackStage?.phase);
if (state.godReactionWindow?.timing !== 'combat') {
  throw new Error('Не открылось боевое окно Карт Богов');
}
const combatPrompt = promptFor(state);
if (combatPrompt?.kind !== 'godCard' || combatPrompt.player !== 'player2') {
  throw new Error('Боевое окно не перекрыло окно шага атаки');
}
store.getState().passGodReactionWindow();
console.log('after pass stage', store.getState().pendingAttackStage?.phase, 'window', store.getState().godReactionWindow);
