/**
 * «Боевое Безумие»: обязанность атаковать фиксируется в начале Активации.
 * Враг, подошедший позже, не должен блокировать завершение Активации;
 * если враг был в начале, бот обязан выбрать Атаку Ближнего Боя и не
 * зацикливаться на «Завершить Активацию».
 */
import { AgentRunner } from '../src/agent/runner';
import { legalCommandsFor } from '../src/agent/legal';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'madness-melee',
  name: 'УДАР СЕКИРОЙ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [
    unit('madness-rider', {
      attackTiles: [melee],
      abilities: [{ name: 'БОЕВОЕ БЕЗУМИЕ', text: '' }],
    }),
    unit('madness-ally'),
  ],
  [unit('madness-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const place = (rider: { q: number; r: number }, enemy: { q: number; r: number }) =>
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(entry =>
      entry.name === 'madness-rider'
        ? { ...entry, deployed: true, position: rider, hp: 10, maxHp: 10 }
        : entry.name === 'madness-enemy'
          ? { ...entry, deployed: true, position: enemy, hp: 10, maxHp: 10 }
          : { ...entry, deployed: false, position: { q: 9, r: 9 } },
    ),
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });

const riderId = base.units.find(entry => entry.name === 'madness-rider')!.id;
const enemyId = base.units.find(entry => entry.name === 'madness-enemy')!.id;

// Враг был в дистанции Атаки Ближнего Боя в начале Активации.
place({ q: 0, r: 0 }, { q: 1, r: 0 });
useGameStore.getState().beginActivation(riderId);
const started = useGameStore.getState();
if (started.activation?.battleMadnessAtStart !== true) {
  throw new Error('«Боевое Безумие» не зафиксировало обязанность на старте');
}
useGameStore.getState().finishActivation();
if (!useGameStore.getState().activation) {
  throw new Error('Активация завершилась без обязательной Атаки Ближнего Боя');
}
const legal = legalCommandsFor(useGameStore.getState(), 'player1').filter(
  command => command.type === 'selectAction',
);
if (!legal.some(command => command.type === 'selectAction' && command.actionId === melee.id)) {
  throw new Error('Бот не видит обязательную Атаку Ближнего Боя');
}
if (
  legal.some(
    command => command.type === 'selectAction' && command.actionId === 'step',
  )
) {
  throw new Error('При «Боевом Безумии» боту предложен Шаг вместо Атаки');
}
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'normal', profile: 'balanced', seed: 1 },
    player2: { kind: 'human' },
  },
  intervalMs: 0,
});
const decision = runner.step();
if (
  !decision ||
  decision.command.type !== 'selectAction' ||
  decision.command.actionId !== melee.id
) {
  throw new Error(
    `Бот не выбрал обязательную Атаку, а вернул ${JSON.stringify(decision?.command ?? null)}`,
  );
}

// В начале Активации враг был далеко — обязанности нет. Если он подойдёт
// позже, завершение Активации не должно блокироваться.
place({ q: 0, r: 0 }, { q: 3, r: 0 });
useGameStore.getState().beginActivation(riderId);
if (useGameStore.getState().activation?.battleMadnessAtStart !== false) {
  throw new Error('«Боевое Безумие» сработало без врага в дистанции');
}
useGameStore.setState(current => ({
  units: current.units.map(entry =>
    entry.id === enemyId ? { ...entry, position: { q: 1, r: 0 } } : entry,
  ),
}));
useGameStore.getState().finishActivation();
if (useGameStore.getState().activation) {
  throw new Error(
    'Враг, подошедший после начала Активации, заблокировал её завершение',
  );
}

console.log('OK: Боевое Безумие');
