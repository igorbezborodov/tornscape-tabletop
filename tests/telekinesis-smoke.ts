import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput, ScenarioMarker } from '../src/types/game';

const telekinesis: ActionTile = {
  id: 'test-telekinesis',
  name: 'ТЕЛЕКИНЕЗ',
  kind: 'special',
  timeCost: 1,
  range: 1,
  pool: { attack: 0, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'tele-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [telekinesis],
  points: 30,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-tele', 'Телекинетик')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const caster = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const marker: ScenarioMarker = {
  id: 'test-marker',
  kind: 'portable',
  position: base.grid[1]!,
  owner: null,
  carrierUnitId: null,
  revealed: true,
};
const commonMarker: ScenarioMarker = {
  id: 'test-common-marker',
  kind: 'common',
  position: base.grid[3]!,
  owner: null,
  carrierUnitId: null,
  revealed: true,
};

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item =>
    item.id === caster.id
      ? { ...item, position: base.grid[0]!, deployed: true, reserve: false }
      : { ...item, position: base.grid[2]!, deployed: true, reserve: false },
  ),
  scenarioMarkers: [marker, commonMarker],
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
});

store.getState().beginActivation(caster.id);
store.getState().selectAction(telekinesis.id);
let state = store.getState();
if (state.pendingAbilityChoice?.id !== 'specialAction') {
  throw new Error('Телекинез не открыл выбор Маркера');
}
if (!state.pendingAbilityChoice.options.some(option => option.id === `take:${marker.id}`)) {
  throw new Error('Переносимый Маркер не попал в варианты Телекинеза');
}
if (!state.pendingAbilityChoice.options.some(option => option.id === `take:${commonMarker.id}`)) {
  throw new Error('Общий Маркер Сценария не попал в варианты Телекинеза');
}
store.getState().resolveAbilityChoice(`take:${marker.id}`);
state = store.getState();
const carried = state.scenarioMarkers.find(item => item.id === marker.id);
if (carried?.carrierUnitId !== caster.id) {
  throw new Error('Телекинез не взял Маркер');
}
if (state.units.find(item => item.id === enemy.id)?.hp !== enemy.hp) {
  throw new Error('Телекинез затронул врага');
}

console.log('OK: Телекинез берёт Маркер с поля');

// Тот же навык, но с маркером на руках. Проверяем команды движка,
// выбор бота и фактическую смену носителя.
const partner = { ...caster, id: 'relay', deployed: true, reserve: false, position: { q: 5, r: 0 } };
store.setState({
  ...base, scenario: 'cursedArtifact', setupStage: 'complete', phase: 'activation',
  currentPlayer: 'player1', activeUnitId: null, activation: null, terrain: new Map(),
  deploymentZones: [{ id: 'east', player: 'player2', hexsons: [{ q: 12, r: 0 }] }],
  units: [{ ...caster, deployed: true, reserve: false, position: { q: 4, r: 0 } }, partner,
    { ...enemy, deployed: true, reserve: false, position: { q: 16, r: 0 } }],
  scenarioMarkers: [{ ...marker, position: { q: 4, r: 0 }, carrierUnitId: caster.id }],
  selectionStack: [],
});
store.getState().beginActivation(caster.id);
store.getState().selectAction(telekinesis.id);
state = store.getState();
const prompt = promptFor(state);
if (prompt?.kind !== 'abilityChoice') throw new Error('Нет выбора передачи');
const commands = legalCommandsFor(state, prompt.player);
const decision = createHeuristicPolicy(42, undefined, 'hard')({
  state, observation: observationFor(state, prompt.player), prompt, commands,
});
if (decision?.command.type !== 'promptOption' || decision.command.optionId !== 'give:relay')
  throw new Error('Бот не передал артефакт союзнику ближе к цели ' + JSON.stringify(decision));
state.resolveAbilityChoice(decision.command.optionId);
if (store.getState().scenarioMarkers[0]?.carrierUnitId !== partner.id)
  throw new Error('После передачи не сменился носитель');
