/**
 * Бот и снаряжение:
 *  - расходники выбираются по ситуации, а не по фиксированному порядку;
 *  - защитные карты применяются под угрозой, а не только при низком HP;
 *  - «Зелье Чистоты» снимает самый опасный Маркер.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { recommendedConsumable } from '../src/agent/equipment';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

const base = {
  id: 'equipment-unit',
  hp: 10,
  maxHp: 10,
  stateMarkers: [] as string[],
  statuses: [] as string[],
  equipment: [] as Array<{ slug: string; discarded?: boolean }>,
};

// Раненый: лечение важнее мобилизации.
if (
  recommendedConsumable(
    {
      ...base,
      hp: 5,
      equipment: [
        { slug: 'healing_potion' },
        { slug: 'call_of_the_roots' },
      ],
    },
    { needsMovement: true },
  ) !== 'healing_potion'
) {
  throw new Error('Раненый бот не выбрал лечение');
}

// Целый: мобилизационная карта применяется, если нужно сокращать дистанцию.
if (
  recommendedConsumable(
    {
      ...base,
      equipment: [
        { slug: 'healing_potion' },
        { slug: 'call_of_the_roots' },
      ],
    },
    { needsMovement: true },
  ) !== 'call_of_the_roots'
) {
  throw new Error('Бот не использовал мобилизацию, когда она нужна');
}

// Без необходимости в движении мобилизацию не тратим.
if (
  recommendedConsumable(
    { ...base, equipment: [{ slug: 'call_of_the_roots' }] },
    {},
  ) !== null
) {
  throw new Error('Бот потратил мобилизацию без необходимости');
}

// Укреплённые Пластины полезны под угрозой Бронебойности даже при полном HP.
if (
  recommendedConsumable(
    { ...base, equipment: [{ slug: 'reinforced_plates' }] },
    { threatened: true, armorPiercingIncoming: true },
  ) !== 'reinforced_plates'
) {
  throw new Error('Бот не применил Укреплённые Пластины под Бронебойность');
}

// «Печать Сотника» без союзника рядом не тратится.
if (
  recommendedConsumable(
    { ...base, equipment: [{ slug: 'garkrand_seal' }] },
    { threatened: true, allyWithin1: false },
  ) !== null
) {
  throw new Error('Печать Сотника применена без союзника для переноса урона');
}
if (
  recommendedConsumable(
    { ...base, equipment: [{ slug: 'garkrand_seal' }] },
    { threatened: true, allyWithin1: true },
  ) !== 'garkrand_seal'
) {
  throw new Error('Печать Сотника не применена при союзнике рядом');
}

// «Печать Истовой Веры» нужна только при нехватке Веры.
if (
  recommendedConsumable(
    {
      ...base,
      timeMarkers: 2,
      equipment: [{ slug: 'seal_faith' }],
    },
    { wantsFaith: true },
  ) !== 'seal_faith'
) {
  throw new Error('Бот не использовал Печать Истовой Веры при нехватке Веры');
}
if (
  recommendedConsumable(
    {
      ...base,
      timeMarkers: 2,
      equipment: [{ slug: 'seal_faith' }],
    },
    { wantsFaith: false },
  ) !== null
) {
  throw new Error('Бот потратил Печать Истовой Веры без нужды');
}

// «Зелье Чистоты» выбирает Горение, а не Замедление.
const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('potion-unit')],
  [unit('enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const game = store.getState();
const potionUnit = game.units.find(entry => entry.name === 'potion-unit')!;
store.setState({
  ...game,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: potionUnit.id,
  activation: {
    unitId: potionUnit.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: potionUnit.position,
    startOrientation: 0,
    whirlwindHits: [],
    whirlwindStabilized: [],
  },
  units: game.units.map(entry =>
    entry.id === potionUnit.id
      ? { ...entry, stateMarkers: ['burning', 'slowed'], deployed: true }
      : entry,
  ),
  pendingPotion: {
    unitId: potionUnit.id,
    player: 'player1',
    unitName: potionUnit.name,
    slug: 'potion_of_purity',
    name: 'Зелье Чистоты',
    markers: ['burning', 'slowed'],
  },
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
const prompt = promptFor(store.getState());
if (!prompt || prompt.kind !== 'potion') {
  throw new Error('Не открылось окно Зелья Чистоты');
}
const commands = legalCommandsFor(store.getState(), 'player1');
const policy = createHeuristicPolicy(1, undefined, 'normal', 'balanced');
const decision = policy({
  state: store.getState(),
  observation: { player: 'player1' } as never,
  prompt,
  commands,
});
if (
  !decision ||
  decision.command.type !== 'promptOption' ||
  decision.command.optionId !== 'marker:burning'
) {
  throw new Error(
    `Зелье Чистоты сняло не самый опасный Маркер: ${JSON.stringify(decision?.command ?? null)}`,
  );
}

// «Ядовитые Стрелы»: носитель идёт туда, где накрывает больше стрелков.
{
  const ranged: ActionTile = {
    id: 'ranged',
    name: 'ВЫСТРЕЛ',
    kind: 'rangedAttack',
    timeCost: 1,
    range: 4,
    damage: 2,
    pool: { attack: 2, agility: 0, mastery: 0 },
  };
  const step: ActionTile = {
    id: 'step',
    name: 'ШАГ',
    kind: 'step',
    timeCost: 1,
    range: 3,
    pool: { attack: 0, agility: 0, mastery: 0 },
  };
  useGameStore.getState().startGameWithRosters(
    [
      unit('bearer'),
      unit('shooter-1'),
      unit('shooter-2'),
    ],
    [unit('aura-enemy')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const state = useGameStore.getState();
  const center = state.grid.find(hex => state.hexsonCenters.has(hexKey(hex)))!;
  const around = hexNeighbors(center);
  const nearHex = around[0]!;
  const farHex = around[3]!;
  const shooter2Hex = hexNeighbors(nearHex).find(
    hex =>
      hexKey(hex) !== hexKey(center) &&
      hexKey(hex) !== hexKey(nearHex) &&
      hexKey(hex) !== hexKey(farHex),
  )!;
  const bearer = state.units.find(entry => entry.name === 'bearer')!;
  const shooter1 = state.units.find(entry => entry.name === 'shooter-1')!;
  const shooter2 = state.units.find(entry => entry.name === 'shooter-2')!;
  const enemy = state.units.find(entry => entry.name === 'aura-enemy')!;
  const moverHex = state.grid.find(
    hex =>
      ![center, nearHex, farHex, shooter2Hex].some(
        item => hexKey(item) === hexKey(hex),
      ),
  )!;
  const units = state.units.map(entry => {
    if (entry.id === bearer.id) {
      return {
        ...entry,
        position: moverHex,
        deployed: true,
        equipment: [{ slug: 'poison_arrows', discarded: false }],
        attackTiles: [step],
      };
    }
    if (entry.id === shooter1.id) {
      return {
        ...entry,
        position: nearHex,
        deployed: true,
        attackTiles: [ranged],
      };
    }
    if (entry.id === shooter2.id) {
      return {
        ...entry,
        position: shooter2Hex,
        deployed: true,
        attackTiles: [ranged],
      };
    }
    if (entry.id === enemy.id) {
      return { ...entry, position: center, deployed: true };
    }
    return { ...entry, deployed: false };
  });
  useGameStore.setState({
    ...state,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: bearer.id,
    activation: {
      unitId: bearer.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: step.id,
      reachable: [nearHex, farHex],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
      startPosition: moverHex,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    units,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const prompt = promptFor(useGameStore.getState());
  if (!prompt || prompt.kind !== 'movement') {
    throw new Error('Не открылось окно движения носителя Ядовитых Стрел');
  }
  const commands = [
    { type: 'move' as const, to: nearHex, path: [moverHex, nearHex] },
    { type: 'move' as const, to: farHex, path: [moverHex, farHex] },
    { type: 'finishActivation' as const },
  ];
  const policy = createHeuristicPolicy(3, undefined, 'normal', 'balanced');
  const decision = policy({
    state: useGameStore.getState(),
    observation: { player: 'player1' } as never,
    prompt,
    commands,
  });
  if (
    !decision ||
    decision.command.type !== 'move' ||
    hexKey(decision.command.to) !== hexKey(nearHex)
  ) {
    throw new Error(
      `Носитель Ядовитых Стрел не пошёл к стрелкам: ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

console.log('OK: ситуативное использование снаряжения');
