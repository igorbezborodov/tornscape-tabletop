import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { AgentRunner } from '../src/agent/runner';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const heal: ActionTile = {
  id: 'bot-heal',
  name: 'ИСЦЕЛЕНИЕ',
  kind: 'special',
  timeCost: 1,
  range: 2,
  pool: { attack: 3, mastery: 0, agility: 0 },
  description: 'Лечение +1 за каждый успех',
};
const unit = (id: string, name: string, tiles: ActionTile[]): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'bot-special',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: tiles,
  points: 30,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-healer', 'Целитель', [heal]), unit('p1-patient', 'Раненый', [])],
  [unit('p2-enemy', 'Враг', [])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const healer = base.units.find(item => item.name === 'Целитель')!;
const patient = base.units.find(item => item.name === 'Раненый')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const spots = [base.grid[0]!, base.grid[1]!, base.grid[2]!];

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: item.id === patient.id ? 2 : item.hp,
    position:
      item.id === healer.id
        ? spots[0]
        : item.id === patient.id
          ? spots[1]
          : spots[2],
    activated: false,
  })),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
});

store.getState().beginActivation(healer.id);
const activeBoard = store.getState();
const picksSpecial = (name: string, enemyKeyword: string, allyPanic = false) => {
  const tile = { ...heal, name, id: 'ability-test', range: 8, description: '' };
  const board = { ...activeBoard, units: activeBoard.units.map(u =>
    u.id === healer.id ? { ...u, attackTiles: [tile] } :
    u.id === enemy.id ? { ...u, keywords: [enemyKeyword] } :
    allyPanic ? { ...u, stateMarkers: ['panic' as const] } : u) };
  const decision = createHeuristicPolicy(7, undefined, 'normal', 'balanced')({
    state: board, observation: observationFor(board, 'player1'),
    prompt: { id: 'special', kind: 'actionSelect', player: 'player1', title: '', options: [], required: true },
    commands: [{ type: 'selectAction', actionId: tile.id }, { type: 'finishActivation' }],
  });
  return decision?.command.type === 'selectAction';
};
if (picksSpecial('ВОЛНА СВЕТА', 'Машина') || !picksSpecial('ВОЛНА СВЕТА', 'Живой')) {
  throw new Error('Волна света должна учитывать ключевое слово Живой');
}
if (!picksSpecial('МЕССА РАЗРУШЕНИЯ', 'Машина', true)) {
  throw new Error('Месса не учла очищение союзника от паники');
}
if (picksSpecial('РЕМОНТ МАШИН', 'Живой')) throw new Error('Бот ремонтирует обычную пехоту');
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 7 },
    player2: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 8 },
  },
  maxSteps: 100,
});

const originalRandom = Math.random;
Math.random = () => 0; // лечение: успехи на кубиках
let choseHeal = false;
for (let step = 0; step < 20; step += 1) {
  const state = store.getState();
  if (state.activation?.usage.actionIds.includes(heal.id)) {
    choseHeal = true;
    break;
  }
  if (!runner.step()) break;
}
Math.random = originalRandom;

const final = store.getState();
const healed = final.units.find(item => item.id === patient.id)!;
if (!choseHeal && !final.logs.some(entry => /Исцеление|ИСЦЕЛЕНИЕ/i.test(entry.text))) {
  throw new Error('Бот не выбрал особое «Исцеление»');
}
if (healed.hp <= 2) {
  throw new Error(`Бот не вылечил цель: ${healed.hp}/10`);
}
if (!final.activation?.usage.actionIds.includes(heal.id)) {
  throw new Error('Особое «Исцеление» не отмечено использованным');
}

console.log('OK: бот применяет особое действие и выбирает его цель');
