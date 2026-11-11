/**
 * Погибшая активная миниатюра не должна зацикливать окно «Конец
 * Активации»: после «Пропустить окно» Активация обязана завершиться.
 */
import { useAgentConfigStore } from '../src/agent/configStore';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});
const extinction: GodCardInput = {
  slug: 'extinction',
  name: 'Угасание',
  faithCost: 3,
  domains: ['noktiis'],
  tags: [],
  conditionText: 'В конце Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает 1 Урон.',
};

useGameStore.getState().startGameWithRosters(
  [unit('blue', 'player1')],
  [unit('red-dead', 'player2'), unit('red-alive', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const blue = base.units.find(item => item.player === 'player1')!;
const dead = base.units.find(item => item.name === 'red-dead')!;
const alive = base.units.find(item => item.name === 'red-alive')!;

useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: dead.id,
  units: base.units.map(item =>
    item.id === dead.id
      ? {
          ...item,
          deployed: false,
          reserve: false,
          airborne: true,
          airborneOrigin: { q: 3, r: 3 },
          hp: 0,
          dead: true,
          activated: false,
          timeMarkers: 0,
        }
      : item.id === alive.id
        ? { ...item, deployed: true, hp: 5, dead: false }
        : { ...item, deployed: true, hp: 5, dead: false },
  ),
  activation: {
    unitId: dead.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
  godHand: { player1: [extinction], player2: [] },
  faithByDomain: {
    ...base.faithByDomain,
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 5 },
  },
  godReactionWindow: {
    player: 'player1',
    timing: 'activationEnd',
    title: 'Конец Активации: можно разыграть Карту Бога',
    key: `end:${base.turn}:${dead.id}:0`,
  },
  godPriority: 'player1',
  godStack: [],
  pendingGodCard: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
} as never);
useAgentConfigStore.setState(current => ({
  ...current,
  controllers: { player1: { kind: 'human' }, player2: { kind: 'bot' } },
}));

useGameStore.getState().passGodReactionWindow();
const after = useGameStore.getState();
if (after.godReactionWindow) {
  throw new Error('Окно «Конец Активации» открылось повторно');
}
if (after.activation) {
  throw new Error('Активация не завершилась после пропуска окна');
}
if (after.currentPlayer !== 'player1') {
  throw new Error(`Ход не передан Игроку 1: ${after.currentPlayer}`);
}

console.log('OK: окно конца Активации у погибшей миниатюры закрывается');
