import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { footprintAt, footprintHexKeys } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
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

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;

const deploy = (blockerHex: { q: number; r: number } | null) => {
  store.setState({
    ...base,
    setupStage: 'deployment',
    phase: 'startOfTurn',
    currentPlayer: 'player2',
    deployingPlayer: 'player2',
    activeUnitId: null,
    activation: null,
    units: base.units.map(unit =>
      unit.id === p2.id
        ? {
            ...unit,
            size: 'largeInfantry',
            orientation: 0,
            deployed: false,
            reserve: false,
            position: base.grid[0]!,
          }
        : unit.id === p1.id
          ? {
              ...unit,
              deployed: Boolean(blockerHex),
              reserve: false,
              position: blockerHex ?? unit.position,
            }
          : { ...unit, deployed: false, reserve: false },
    ),
    deploymentZones: [
      {
        id: 'east' as const,
        player: 'player2' as const,
        hexsons: [...base.hexsonCenters].map(key => {
          const [q, r] = key.split(',').map(Number);
          return { q, r };
        }),
      },
      {
        id: 'west' as const,
        player: 'player1' as const,
        hexsons: [],
      },
    ],
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    ethereal: emptyEtherealState(),
    pendingTakeItem: null,
    pendingSurface: null,
    godStack: [],
    godPriority: null,
    pendingGodCard: null,
    matchFinished: false,
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'deployment') {
    throw new Error('не открылось окно расстановки');
  }
  return legalCommandsFor(store.getState(), prompt.player).filter(
    command => command.type === 'deployUnit',
  );
};

// Ищем легальную расстановку Крупной Пехоты с поворотом, при которой
// след под текущей ориентацией 0 перекрыл бы препятствие, а повёрнутый — нет.
const emptyCommands = deploy(null);
let checked = 0;
for (const command of emptyCommands) {
  if (command.type !== 'deployUnit' || !command.orientation) continue;
  const candidate = {
    ...p2,
    size: 'largeInfantry' as const,
    orientation: 0,
  };
  const turned = footprintAt(
    candidate,
    command.hex,
    base.hexsonCenters,
    command.orientation,
  );
  const straight = footprintAt(
    candidate,
    command.hex,
    base.hexsonCenters,
    0,
  );
  const straightKeys = footprintHexKeys(straight);
  const turnedKeys = footprintHexKeys(turned);
  const blockerHex = straight.hexes.find(
    hex => !turnedKeys.has(hexKey(hex)) && hexKey(hex) !== hexKey(command.hex),
  );
  if (!blockerHex) continue;
  if (!base.grid.some(hex => hexKey(hex) === hexKey(blockerHex))) continue;
  if (!straightKeys.has(hexKey(blockerHex))) continue;

  const commands = deploy(blockerHex);
  const same = commands.find(
    item =>
      item.type === 'deployUnit' &&
      item.unitId === command.unitId &&
      item.hex.q === command.hex.q &&
      item.hex.r === command.hex.r &&
      item.orientation === command.orientation,
  );
  if (!same) continue;
  if (!applyAgentCommand(same)) {
    throw new Error('повёрнутая Крупная Пехота не выставилась: проверка пересечения использует старую ориентацию');
  }
  const deployed = store.getState().units.find(unit => unit.id === p2.id)!;
  if (!deployed.deployed || deployed.orientation !== command.orientation) {
    throw new Error('повёрнутая Крупная Пехота выставлена с неверной ориентацией');
  }
  checked += 1;
  break;
}

if (checked === 0) {
  throw new Error('не найден случай с пересечением только при старой ориентации');
}
console.log('OK: пересечение при расстановке учитывает повёрнутый след');
