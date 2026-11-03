import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { footprintAt } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';
import { fitsInZone, zoneHexKeys } from '../src/lib/setup';
import { useGameStore } from '../src/store/gameStore';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import type { MiniSize } from '../src/types/game';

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
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const p1Zone = zones.find(zone => zone.player === 'player1')!;
const p1ZoneKeys = zoneHexKeys(p1Zone);
const coverHex = base.grid.find(hex => p1ZoneKeys.has(hexKey(hex)))!;
if (!coverHex) throw new Error('В зоне расстановки нет Гекса для Руин');

for (const size of ['big', 'huge'] as MiniSize[]) {
  store.setState({
    ...base,
    setupStage: 'deployment',
    phase: 'startOfTurn',
    currentPlayer: 'player1',
    deployingPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(unit =>
      unit.id === p1.id
        ? {
            ...unit,
            size,
            orientation: 0,
            deployed: false,
            reserve: false,
            position: base.grid[0]!,
          }
        : { ...unit, deployed: false, reserve: false },
    ),
    deploymentZones: zones,
    terrain: new Map([
      [hexKey(coverHex), { type: 'ruins' as const, coverBonus: 0 }],
    ]),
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
  const state = store.getState();
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== 'deployment') {
    throw new Error(`${size}: не открылось окно расстановки`);
  }
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) {
    throw new Error(`${size}: нет команд расстановки`);
  }
  const unit = state.units.find(item => item.id === p1.id)!;
  const deployCommands = commands.filter(
    command => command.type === 'deployUnit',
  );
  const reserve = commands.find(
    command => command.type === 'deployToReserve',
  );
  if (deployCommands.length === 0 && !reserve) {
    throw new Error(`${size}: нет ни места выставления, ни Резерва`);
  }
  if (size === 'big' && deployCommands.length === 0) {
    throw new Error('big: нет ни одного места выставления');
  }
  for (const command of deployCommands) {
    if (command.type !== 'deployUnit') continue;
    if (!fitsInZone(p1Zone, command.hex, size, command.orientation)) {
      throw new Error(`${size}: команда выставляет Миниатюру за пределы зоны`);
    }
    const footprint = footprintAt(
      unit,
      command.hex,
      state.hexsonCenters,
      command.orientation,
    );
    if (
      size !== 'huge' &&
      footprint.hexes.some(hex => hexKey(hex) === hexKey(coverHex))
    ) {
      throw new Error(
        `${size}: команда предлагает Объёмный Ландшафт, который движок отклонит`,
      );
    }
  }
  const deploy = deployCommands[0];
  if (deploy && !applyAgentCommand(deploy)) {
    throw new Error(`${size}: команда расстановки не применилась`);
  }
  if (!deploy && reserve && !applyAgentCommand(reserve)) {
    throw new Error(`${size}: команда отправки в Резерв не применилась`);
  }
  const after = store.getState().units.find(unit => unit.id === p1.id)!;
  if (!after.deployed && !after.reserve) {
    throw new Error(`${size}: миниатюра не выставлена и не в Резерве`);
  }
}

// Огромная миниатюра должна помещаться в зону всеми тремя Гексонами:
// частичная расстановка (1 Гексон в зоне, 2 за её пределами) запрещена.
const hugePartial = p1Zone.hexsons.find(center => {
  const footprint = footprintAt(
    { ...p1, size: 'huge' },
    center,
    base.hexsonCenters,
    0,
  );
  return footprint.hexes.some(hex => !p1ZoneKeys.has(hexKey(hex)));
});
if (hugePartial && fitsInZone(p1Zone, hugePartial, 'huge', 0)) {
  throw new Error('Огромная миниатюра выставлена за пределы зоны частично');
}

// Синтетическая проверка: один Гексон в зоне, два за её пределами.
const partialZone = {
  id: 'west' as const,
  player: 'player1' as const,
  hexsons: [{ q: 0, r: 0 }],
};
if (fitsInZone(partialZone, { q: 0, r: 0 }, 'huge', 0)) {
  throw new Error('Огромная миниатюра может частично выйти за линию расстановки');
}
const fullZone = {
  ...partialZone,
  hexsons: [{ q: 0, r: 0 }, { q: 1, r: 2 }, { q: 3, r: -1 }],
};
if (!fitsInZone(fullZone, { q: 0, r: 0 }, 'huge', 0)) {
  throw new Error('Полностью помещающаяся Огромная миниатюра отклонена');
}

console.log('OK: расстановка Больших и Огромных миниатюр');
