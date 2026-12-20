import assert from 'node:assert/strict';
import { chainLightningScore } from '../src/agent/chainLightning';
import { commandsForPrompt } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import { SIMPLE_GOD_CARD_EFFECTS } from '../src/lib/godCardEffects';
import { useGameStore, type GameState } from '../src/store/gameStore';
import type { RosterUnitInput, Unit } from '../src/types/game';

const roster = (id: string): RosterUnitInput => ({
  id, slug: id, name: id, factionSlug: 'test', size: 'infantry',
  maxHp: 10, movement: 3, defensePool: { defense: 0, agility: 0 },
  attackTiles: [], points: 15,
});
useGameStore.getState().startGameWithRosters([roster('a')], [roster('b')]);
const base = useGameStore.getState();
const make = (id: string, n: number, patch: Partial<Unit> = {}): Unit => ({
  ...base.units.find(u => u.player === 'player2')!, id, name: id, isLeader: false,
  position: { q: 3 * n, r: -n }, deployed: true, reserve: false, ...patch,
});
const first = make('first', 0);
const second = make('second', 1);
const leader = make('leader', 2, { hp: 1, points: 100, isLeader: true });
const op = SIMPLE_GOD_CARD_EFFECTS.chain_lightning[0]!;
if (op.op !== 'godAttack') throw Error('Нет атаки карты');
const state: GameState = {
  ...base, units: [first, second, leader], phase: 'activation', setupStage: 'complete',
  hexsonCenters: new Set(['0,0', '3,-1', '6,-2']), scenarioMarkers: [],
  pendingGodAttack: {
    player: 'player1', cardSlug: 'chain_lightning', cardName: 'Цепная Молния',
    action: { ...op.action, id: 'chain_lightning-attack' }, targetId: first.id,
  },
  pendingAbilityChoice: {
    id: 'chainTarget', player: 'player1', unitId: 'a', title: 'Атака по Цепи', description: '',
    options: [first, leader].map(u => ({ id: u.id, label: u.name })), payload: { godChainStep: 2 },
  },
};
const choose = (board: GameState, seed: number) => {
  const prompt = promptFor(board)!;
  assert.equal(prompt.kind, 'abilityChoice');
  return createHeuristicPolicy(seed, undefined, 'hard', 'balanced')({
    state: board, prompt, commands: commandsForPrompt(board, prompt),
    observation: observationFor(board, prompt.player),
  })?.command;
};
for (const seed of [1, 2, 5, 23]) {
  assert.deepEqual(choose(state, seed), { type: 'promptOption', optionId: leader.id });
  for (const patch of [{ player: 'player1' as const }, { damageImmunities: ['electric' as const] }]) {
    assert.deepEqual(choose({ ...state, units: [first, second, { ...leader, ...patch }] }, seed),
      { type: 'promptOption', optionId: first.id });
  }
}
const score = (units: Unit[]) => chainLightningScore({ ...state, units }, 'player1', first.id, 0);
const alone = score([first]);
assert.ok(score([first, second, leader]) > alone);
assert.ok(score([first, { ...second, player: 'player1', isLeader: true, hp: 1 }]) < alone);
assert.equal(score([{ ...first, damageImmunities: ['electric'] }, second, leader]), 0);
assert.equal(first.hp, 10);
console.log('OK: выбор звена, иммунитет, добивание и риск попадания по союзнику');
