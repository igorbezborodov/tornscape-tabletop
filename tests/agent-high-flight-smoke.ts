/**
 * «Высокий Полёт»: бот может сознательно отправить миниатюру в Резерв,
 * выставить её из Резерва в пределах 3 Гексонов от Зоны и остаться в небе
 * на Ход 1–2, но не позже конца 3-го Хода.
 */
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { reservePlacementAnchors } from '../src/store/gameStore';
import { hexKey, hexsonDistance, hexsonOf } from '../src/lib/hex';
import type { RosterUnitInput } from '../src/types/game';

const highFlight = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 2,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 1 },
  attackTiles: [
    {
      id: 'test-shot',
      name: 'ВЫСТРЕЛ',
      kind: 'rangedAttack',
      timeCost: 1,
      range: 5,
      damage: 2,
      pool: { attack: 2, mastery: 0, agility: 0 },
    },
  ],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [{ name: 'ВЫСОКИЙ ПОЛЕТ' }],
  equipment: [],
});

const enemy = (id: string): RosterUnitInput => ({
  ...highFlight(id),
  abilities: [],
  attackTiles: [],
  size: 'infantry',
});

useGameStore.getState().startGameWithRosters(
  [highFlight('high-flight')],
  [enemy('enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const unit = base.units.find(entry => entry.name === 'high-flight')!;
const foe = base.units.find(entry => entry.name === 'enemy')!;

// Шаг расстановки: добровольный Резерв доступен боту.
useGameStore.setState({
  ...base,
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  units: base.units.map(entry =>
    entry.id === unit.id
      ? { ...entry, deployed: false, reserve: false, hp: 2 }
      : entry.id === foe.id
        ? { ...entry, deployed: false, reserve: false, hp: 5 }
        : entry,
  ),
});
const deploymentPrompt = promptFor(useGameStore.getState());
if (!deploymentPrompt || deploymentPrompt.kind !== 'deployment') {
  throw new Error('Не открылось окно расстановки');
}
const deploymentCommands = legalCommandsFor(useGameStore.getState(), 'player1');
if (
  !deploymentCommands.some(
    command =>
      command.type === 'deployToReserve' && command.unitId === unit.id,
  )
) {
  throw new Error('Бот не получил добровольный Резерв для «Высокого Полёта»');
}

// Активация из Резерва: площадки в пределах 3 Гексонов и пропуск Хода.
const centerKeys = [...base.hexsonCenters];
const zones = [
  {
    id: 'west' as const,
    player: 'player1' as const,
    label: 'Западная зона',
    hexsons: centerKeys.slice(0, 3).map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    }),
  },
  {
    id: 'east' as const,
    player: 'player2' as const,
    label: 'Восточная зона',
    hexsons: centerKeys.slice(-3).map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    }),
  },
];
useGameStore.setState({
  ...useGameStore.getState(),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  deploymentZones: zones,
  units: useGameStore.getState().units.map(entry =>
    entry.id === unit.id
      ? {
          ...entry,
          deployed: false,
          reserve: true,
          activated: false,
          hp: 2,
          maxHp: 2,
        }
      : entry,
  ),
});
const zone = zones[0];
const activationPrompt = promptFor(useGameStore.getState());
if (!activationPrompt || activationPrompt.kind !== 'activationSelect') {
  throw new Error('Не открылось окно выбора Активации');
}
const activationCommands = legalCommandsFor(
  useGameStore.getState(),
  'player1',
);
const reservePlacements = activationCommands.filter(
  command =>
    command.type === 'activateFromReserve' && command.unitId === unit.id,
);
if (reservePlacements.length === 0) {
  throw new Error('Бот не получил площадки для выставления из Резерва');
}
const outsideZone = reservePlacements.some(command => {
  const center = hexsonOf(command.hex, base.hexsonCenters);
  return !zone.hexsons.some(
    zoneCenter => hexKey(zoneCenter) === hexKey(center),
  );
});
if (!outsideZone) {
  throw new Error('«Высокий Полёт» не расширил площадки за пределы Зоны');
}
const skipCommand = activationCommands.find(
  command =>
    command.type === 'skipReserveDeployment' && command.unitId === unit.id,
);
if (!skipCommand) {
  throw new Error('Бот не получил возможность остаться в небе');
}

// Пропуск Хода оставляет миниатюру в Резерве, но помечает её активированной.
useAgentConfigStore.getState().setBot('player1', true, 1);
if (!applyAgentCommand(skipCommand)) {
  throw new Error('Команда «остаться в небе» не применилась');
}
const afterSkip = useGameStore
  .getState()
  .units.find(entry => entry.id === unit.id)!;
if (!afterSkip.reserve || !afterSkip.activated || afterSkip.deployed) {
  throw new Error('После пропуска Активации миниатюра должна остаться в Резерве');
}

// Все площадки, которые бот рассматривает, действительно не дальше 3 Гексонов.
const anchors = reservePlacementAnchors(
  useGameStore.getState(),
  afterSkip,
);
if (
  anchors.some(anchor => {
    const center = hexsonOf(anchor, base.hexsonCenters);
    return !zone.hexsons.some(
      zoneCenter => hexsonDistance(zoneCenter, center) <= 3,
    );
  })
) {
  throw new Error('Площадка «Высокого Полёта» дальше 3 Гексонов от Зоны');
}

console.log('OK: «Высокий Полёт» доступен боту на расстановке и Активации');
