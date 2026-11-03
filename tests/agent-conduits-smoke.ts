/**
 * Бот и Проводники:
 *  - «Проводник Жизни» выбирает wounded-союзника и полезное количество;
 *  - «Проводник Смерти» выбирает добиваемую цель;
 *  - при движении предпочитает встать в цепочку Проводников.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  RosterUnitInput,
  Unit,
} from '../src/types/game';

const store = useGameStore;

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 12,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

const lifeAbility = (level: number) => ({
  name: `ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ ${level}`,
  text: '',
});
const deathAbility = (level: number) => ({
  name: `ПРОВОДНИК СМЕРТИ - УРОВЕНЬ ${level}`,
  text: '',
});

const baseSetup = () => {
  store.getState().startGameWithRosters(
    [unit('source'), unit('ally-wounded'), unit('ally-full')],
    [unit('enemy-kill'), unit('enemy-tank')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  return store.getState();
};

const centerOf = (base: ReturnType<typeof baseSetup>) =>
  base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;

const neighborsOf = (
  base: ReturnType<typeof baseSetup>,
  hex: { q: number; r: number },
) =>
  hexNeighbors(hex).filter(item =>
    base.grid.some(cell => hexKey(cell) === hexKey(item)),
  );

const makeActive = (
  base: ReturnType<typeof baseSetup>,
  unit: Unit,
  extra: Partial<ReturnType<typeof store.getState>['activation'] & object> = {},
) => ({
  ...base,
  setupStage: 'complete' as const,
  phase: 'activation' as const,
  currentPlayer: 'player1' as const,
  activeUnitId: unit.id,
  activation: {
    unitId: unit.id,
    owner: 'player1' as const,
    controller: 'player1' as const,
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: unit.position,
    startOrientation: 0,
    whirlwindHits: [],
    whirlwindStabilized: [],
    ...extra,
  },
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

// 1. Проводник Жизни: выбор раненого союзника и передача 2 Жизней.
{
  const base = baseSetup();
  const center = centerOf(base);
  const near = neighborsOf(base, center);
  const source = base.units.find(entry => entry.name === 'source')!;
  const wounded = base.units.find(entry => entry.name === 'ally-wounded')!;
  const full = base.units.find(entry => entry.name === 'ally-full')!;
  const units = base.units.map(entry => {
    if (entry.id === source.id) {
      return {
        ...entry,
        position: center,
        deployed: true,
        hp: 8,
        maxHp: 12,
        abilities: [lifeAbility(1)],
      };
    }
    if (entry.id === wounded.id) {
      return {
        ...entry,
        position: near[0]!,
        deployed: true,
        hp: 5,
        maxHp: 12,
        abilities: [lifeAbility(0)],
      };
    }
    if (entry.id === full.id) {
      return {
        ...entry,
        position: near[1]!,
        deployed: true,
        hp: 11,
        maxHp: 12,
        abilities: [lifeAbility(0)],
      };
    }
    return { ...entry, deployed: false };
  });
  store.setState({
    ...makeActive(base, units.find(entry => entry.id === source.id)!),
    units,
    pendingLifeConduit: {
      unitId: source.id,
      player: 'player1',
      unitName: source.name,
      kind: 'gain',
      amountMax: 2,
    },
    pendingLifeConduitQueue: [],
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'lifeConduit') {
    throw new Error('Не открылось окно Проводника Жизни');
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
    decision.command.optionId !== `${wounded.id}:2`
  ) {
    throw new Error(
      `Ожидалась передача 2 Жизней раненому союзнику, получено ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

// 2. Проводник Смерти: добивание раненого врага.
{
  const base = baseSetup();
  const center = centerOf(base);
  const near = neighborsOf(base, center);
  const source = base.units.find(entry => entry.name === 'source')!;
  const kill = base.units.find(entry => entry.name === 'enemy-kill')!;
  const tank = base.units.find(entry => entry.name === 'enemy-tank')!;
  const units = base.units.map(entry => {
    if (entry.id === source.id) {
      return {
        ...entry,
        position: center,
        deployed: true,
        hp: 10,
        maxHp: 12,
        abilities: [deathAbility(2)],
      };
    }
    if (entry.id === kill.id) {
      return {
        ...entry,
        position: near[0]!,
        deployed: true,
        hp: 2,
        maxHp: 12,
        points: 60,
      };
    }
    if (entry.id === tank.id) {
      return {
        ...entry,
        position: near[1]!,
        deployed: true,
        hp: 12,
        maxHp: 12,
        points: 60,
      };
    }
    return { ...entry, deployed: false };
  });
  store.setState({
    ...makeActive(base, units.find(entry => entry.id === source.id)!),
    units,
    pendingDeathConduit: {
      sourceUnitId: source.id,
      player: 'player1',
      sourceName: source.name,
      level: 2,
      candidateIds: [kill.id, tank.id],
    },
    pendingDeathConduitQueue: [],
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'deathConduit') {
    throw new Error('Не открылось окно Проводника Смерти');
  }
  const commands = legalCommandsFor(store.getState(), 'player1');
  const policy = createHeuristicPolicy(2, undefined, 'normal', 'balanced');
  const decision = policy({
    state: store.getState(),
    observation: { player: 'player1' } as never,
    prompt,
    commands,
  });
  if (
    !decision ||
    decision.command.type !== 'promptOption' ||
    decision.command.optionId !== kill.id
  ) {
    throw new Error(
      `Ожидалась добиваемая цель, получено ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

// 3. Движение: две равнозначные позиции, одна из них — рядом со звеном цепи.
{
  const base = baseSetup();
  const center = centerOf(base);
  const around = neighborsOf(base, center);
  const nearDestination = around[0]!;
  const farDestination = around[3]!;
  const allyHex = neighborsOf(base, nearDestination).find(
    hex =>
      hexKey(hex) !== hexKey(center) &&
      hexKey(hex) !== hexKey(nearDestination) &&
      hexKey(hex) !== hexKey(farDestination) &&
      hexNeighbors(farDestination).every(
        neighbor => hexKey(neighbor) !== hexKey(hex),
      ),
  )!;
  const mover = base.units.find(entry => entry.name === 'source')!;
  const link = base.units.find(entry => entry.name === 'ally-wounded')!;
  const enemy = base.units.find(entry => entry.name === 'enemy-kill')!;
  const farMoverHex = base.grid.find(
    hex =>
      ![center, nearDestination, farDestination, allyHex].some(
        item => hexKey(item) === hexKey(hex),
      ),
  )!;
  const stepTile: ActionTile = {
    id: 'conduit-step',
    name: 'ШАГ',
    kind: 'step',
    timeCost: 1,
    range: 3,
    pool: { attack: 0, agility: 0, mastery: 0 },
  };
  const units = base.units.map(entry => {
    if (entry.id === mover.id) {
      return {
        ...entry,
        position: farMoverHex,
        deployed: true,
        attackTiles: [stepTile],
        abilities: [deathAbility(1)],
      };
    }
    if (entry.id === link.id) {
      return {
        ...entry,
        position: allyHex,
        deployed: true,
        hp: 10,
        maxHp: 12,
        abilities: [deathAbility(0)],
      };
    }
    if (entry.id === enemy.id) {
      return {
        ...entry,
        position: center,
        deployed: true,
        hp: 12,
        maxHp: 12,
      };
    }
    return { ...entry, deployed: false };
  });
  store.setState({
    ...makeActive(base, units.find(entry => entry.id === mover.id)!, {
      selectedActionId: stepTile.id,
      reachable: [nearDestination, farDestination],
    }),
    units,
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'movement') {
    throw new Error('Не открылось окно движения для проверки цепи');
  }
  // Обе позиции на равном расстоянии от врага; отличает их только цепь.
  const commands = [
    {
      type: 'move' as const,
      to: nearDestination,
      path: [farMoverHex, nearDestination],
    },
    {
      type: 'move' as const,
      to: farDestination,
      path: [farMoverHex, farDestination],
    },
    { type: 'finishActivation' as const },
  ];
  const policy = createHeuristicPolicy(3, undefined, 'normal', 'balanced');
  const decision = policy({
    state: store.getState(),
    observation: { player: 'player1' } as never,
    prompt,
    commands,
  });
  if (
    !decision ||
    decision.command.type !== 'move' ||
    hexKey(decision.command.to) !== hexKey(nearDestination)
  ) {
    throw new Error(
      `Ожидалось движение в звено цепи ${hexKey(nearDestination)}, получено ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

console.log('OK: бот использует цепочки Проводников');
