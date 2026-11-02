/**
 * Урон вне Атаки открывает окно: для Атаки ландшафта видны Кубики Атаки и
 * Защиты, для фиксированного урона — только сумма. В окне можно пожертвовать
 * «Печать Запретного Имени» или отказаться.
 */
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  abilities: RosterUnitInput['abilities'] = [],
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
  abilities,
  equipment: [],
  ...extra,
});

const prepare = (hazard: 'flame' | 'none', artifact?: 'eternalHungerDagger') => {
  useGameStore.getState().startGameWithRosters(
    [
      unit('window-amulet', [{ name: 'АМУЛЕТ ЗАПРЕТНОГО ИМЕНИ' }], {
        defensePool: { defense: 1, agility: 0 },
        ...(artifact ? { scenarioArtifact: artifact } : {}),
      }),
      unit('window-seal', [{ name: 'ПЕЧАТЬ ЗАПРЕТНОГО ИМЕНИ' }]),
    ],
    [unit('window-enemy')],
    { scenario: 'meetingEngagement', hazard },
  );
  const base = useGameStore.getState();
  const amulet = base.units.find(entry => entry.name === 'window-amulet')!;
  const seal = base.units.find(entry => entry.name === 'window-seal')!;
  const enemy = base.units.find(entry => entry.name === 'window-enemy')!;
  const flame = [...base.terrain.entries()].find(
    ([, terrain]) => terrain.type === 'flame',
  )?.[0];
  if (hazard === 'flame' && !flame) throw new Error('Нет Пламенной Земли');
  const [q, r] = (flame ?? '0,0').split(',').map(Number);
  useGameStore.setState({
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(entry => {
      if (entry.name === 'window-amulet') {
        return {
          ...entry,
          deployed: true,
          reserve: false,
          position: hazard === 'flame' ? { q, r } : { q: 0, r: 0 },
          hp: 10,
          maxHp: 10,
          ...(artifact ? { scenarioArtifact: artifact } : {}),
          stateMarkers: [],
          statuses: [],
        };
      }
      if (entry.name === 'window-seal') {
        return {
          ...entry,
          deployed: true,
          reserve: false,
          position: hazard === 'flame' ? { q: q + 1, r } : { q: 1, r: 0 },
          hp: 10,
          maxHp: 10,
        };
      }
      return {
        ...entry,
        deployed: true,
        reserve: false,
        position: { q: q - 2, r: r + 2 },
        hp: 10,
        maxHp: 10,
      };
    }),
    selectionStack: [],
    logs: [],
    pendingExternalDamage: null,
    matchFinished: false,
  });
  return { amulet, seal, enemy };
};

// Атака опасного ландшафта: окно с кубиками Атаки и Защиты.
{
  const { amulet, seal } = prepare('flame');
  const random = Math.random;
  Math.random = () => 0.4;
  try {
    useGameStore.getState().beginActivation(amulet.id);
  } finally {
    Math.random = random;
  }
  const pending = useGameStore.getState().pendingExternalDamage;
  if (!pending) throw new Error('Атака ландшафта не открыла окно');
  if (pending.kind !== 'attack') {
    throw new Error(`Неверный тип окна: ${pending.kind}`);
  }
  if (pending.attackDice.length === 0) {
    throw new Error('В окне нет Кубиков Атаки');
  }
  if (pending.defenseDice.length === 0) {
    throw new Error('В окне нет Кубиков Защиты');
  }
  const before = useGameStore
    .getState()
    .units.find(entry => entry.name === 'window-amulet')!.hp;
  if (before <= 0) {
    throw new Error('Цель погибла до разрешения окна');
  }
  const prompt = promptFor(useGameStore.getState());
  if (!prompt || prompt.kind !== 'externalDamage') {
    throw new Error('Нет окна выбора для урона вне Атаки');
  }
  if (
    !legalCommandsFor(useGameStore.getState(), 'player1').some(
      command =>
        command.type === 'promptOption' &&
        command.optionId === `applySeal:${seal.id}`,
    )
  ) {
    throw new Error('В окне урона нет варианта пожертвовать Печать');
  }
  const autoDamage = useGameStore
    .getState()
    .pendingExternalDamageQueue.reduce((sum, window) => sum + window.amount, 0);
  useGameStore.getState().resolveExternalDamage(seal.id);
  const after = useGameStore.getState();
  if (!after.units.find(entry => entry.name === 'window-seal')?.dead) {
    throw new Error('Печать не пожертвована из окна урона');
  }
  // Печать была последней: все следующие окна закрываются автоматически,
  // а их урон применяется без новых окон.
  if (after.pendingExternalDamage) {
    throw new Error('После последней Печати осталось открытое окно урона');
  }
  if (after.pendingExternalDamageQueue.length > 0) {
    throw new Error('Очередь окон урона не очистилась после последней Печати');
  }
  if (after.units.find(entry => entry.name === 'window-amulet')!.hp !== before - autoDamage) {
    throw new Error('Применён не весь урон автоматически закрытых окон');
  }
}

// Фиксированный урон: окно без кубиков, но с выбором Печати.
{
  const { amulet, seal } = prepare('none', 'eternalHungerDagger');
  const random = Math.random;
  Math.random = () => 0.4;
  try {
    useGameStore.getState().beginActivation(amulet.id);
  } finally {
    Math.random = random;
  }
  const pending = useGameStore.getState().pendingExternalDamage;
  if (!pending) throw new Error('Фиксованный урон не открыл окно');
  if (pending.kind !== 'fixed' || pending.attackDice.length > 0) {
    throw new Error('Для фиксированного урона показаны кубики');
  }
  useGameStore.getState().resolveExternalDamage(seal.id);
  const after = useGameStore.getState();
  if (!after.units.find(entry => entry.name === 'window-seal')?.dead) {
    throw new Error('Фиксованный урон не пожертвовал Печать');
  }
  if (after.units.find(entry => entry.name === 'window-amulet')!.hp !== 10) {
    throw new Error('Фиксованный урон не был проигнорирован Печатью');
  }
}

// Урон от Маркера Состояния: только Кубики Атаки, без Кубиков Защиты.
{
  const { amulet, seal } = prepare('none');
  useGameStore.setState(state => ({
    units: state.units.map(entry =>
      entry.name === 'window-amulet'
        ? { ...entry, stateMarkers: ['burning'] }
        : entry,
    ),
  }));
  const random = Math.random;
  Math.random = () => 0.4;
  try {
    useGameStore.getState().beginActivation(amulet.id);
  } finally {
    Math.random = random;
  }
  const pending = useGameStore.getState().pendingExternalDamage;
  if (!pending) throw new Error('Горение не открыло окно урона');
  if (pending.attackDice.length !== 2) {
    throw new Error('Для Горения ожидались 2 Кубика Атаки');
  }
  if (pending.defenseDice.length > 0) {
    throw new Error('Для урона от состояния брошены Кубики Защиты');
  }
  const before = useGameStore
    .getState()
    .units.find(entry => entry.name === 'window-amulet')!.hp;
  useGameStore.getState().resolveExternalDamage(seal.id);
  const after = useGameStore.getState();
  if (after.pendingExternalDamage) {
    throw new Error('Окно урона от состояния не закрылось');
  }
  if (after.units.find(entry => entry.name === 'window-amulet')!.hp !== before) {
    throw new Error('Урон от состояния не был проигнорирован Печатью');
  }
}

console.log('external-damage-window-smoke: ok');
