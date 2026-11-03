/**
 * Некро-Алхимик и Гомункул:
 *  - «Помощник» разрешает Лечение Не-Жизни от Гомункула;
 *  - бот выбирает более раненого/ценного Зомби;
 *  - Гомункул идёт в позицию, откуда можно лечить или поднимать павших.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { specialActionTargets } from '../src/lib/specialActions';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  RosterUnitInput,
  StateMarker,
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
  ...extra,
});

const healTile: ActionTile = {
  id: 'heal-undead',
  name: 'ЛЕЧЕНИЕ НЕ-ЖИЗНИ',
  kind: 'action',
  timeCost: 1,
  range: 1,
  damage: null,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const setup = () => {
  store.getState().startGameWithRosters(
    [
      unit('alchemist', {
        abilities: [
          { name: 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ', text: '' },
        ],
        attackTiles: [healTile],
      }),
      unit('homunculus', {
        abilities: [{ name: 'ПОМОЩНИК', text: '' }],
      }),
      unit('zombie-1', {
        keywords: ['Живой', 'Зомби'],
        maxHp: 10,
      }),
      unit('zombie-2', {
        keywords: ['Живой', 'Зомби'],
        maxHp: 10,
      }),
    ],
    [unit('enemy')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  return store.getState();
};

const centerOf = (state: ReturnType<typeof setup>) =>
  state.grid.find(hex => state.hexsonCenters.has(hexKey(hex)))!;

// 1. Движок: Лечение Не-Жизни меряется от связанного Гомункула.
{
  const base = setup();
  const center = centerOf(base);
  const around = hexNeighbors(center);
  const alchemist = base.units.find(item => item.name === 'alchemist')!;
  const homunculus = base.units.find(item => item.name === 'homunculus')!;
  const zombie1 = base.units.find(item => item.name === 'zombie-1')!;
  const zombie2 = base.units.find(item => item.name === 'zombie-2')!;
  const far = around.find(
    hex => hexKey(hex) !== hexKey(center),
  )!;
  const units: Unit[] = base.units.map(item => {
    if (item.id === alchemist.id) {
      return {
        ...item,
        position: center,
        deployed: true,
        linkGroupId: 'necro-group',
        linkRole: 'leader',
        attackTiles: [healTile],
      };
    }
    if (item.id === homunculus.id) {
      return {
        ...item,
        position: { q: center.q + 2, r: center.r },
        deployed: true,
        linkGroupId: 'necro-group',
        linkRole: 'member',
        abilities: [{ name: 'ПОМОЩНИК', text: '' }],
      };
    }
    if (item.id === zombie1.id) {
      return {
        ...item,
        position: { q: center.q + 3, r: center.r },
        deployed: true,
        hp: 5,
        maxHp: 10,
        keywords: ['Живой', 'Зомби'],
      };
    }
    if (item.id === zombie2.id) {
      return {
        ...item,
        position: far,
        deployed: true,
        keywords: ['Живой', 'Зомби'],
      };
    }
    return { ...item, deployed: false };
  });
  const state = {
    ...base,
    units,
    hexsonCenters: new Set([hexKey(center)]),
  };
  const targets = specialActionTargets(
    state,
    units.find(item => item.id === alchemist.id)!,
    healTile,
  );
  if (!targets.some(item => item.id === zombie1.id)) {
    throw new Error('Гомункул не расширил радиус Лечения Не-Жизни');
  }
  if (targets.some(item => item.id === zombie2.id)) {
    throw new Error('Цель вне радиуса Гомункула попала в лечение');
  }
}

// 2. Бот выбирает более раненого Зомби.
{
  const base = setup();
  const center = centerOf(base);
  const alchemist = base.units.find(item => item.name === 'alchemist')!;
  const homunculus = base.units.find(item => item.name === 'homunculus')!;
  const zombie1 = base.units.find(item => item.name === 'zombie-1')!;
  const zombie2 = base.units.find(item => item.name === 'zombie-2')!;
  const units = base.units.map(item => {
    if (item.id === alchemist.id) {
      return {
        ...item,
        position: center,
        deployed: true,
        linkGroupId: 'necro-group',
        linkRole: 'leader',
        attackTiles: [healTile],
      };
    }
    if (item.id === homunculus.id) {
      return {
        ...item,
        position: center,
        deployed: true,
        linkGroupId: 'necro-group',
        linkRole: 'member',
      };
    }
    if (item.id === zombie1.id) {
      return {
        ...item,
        position: center,
        deployed: true,
        hp: 2,
        maxHp: 10,
        keywords: ['Живой', 'Зомби'],
      };
    }
    if (item.id === zombie2.id) {
      return {
        ...item,
        position: center,
        deployed: true,
        hp: 8,
        maxHp: 10,
        keywords: ['Живой', 'Зомби'],
      };
    }
    return { ...item, deployed: false };
  });
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: alchemist.id,
    activation: {
      unitId: alchemist.id,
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
      startPosition: center,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    units,
    pendingAbilityChoice: {
      id: 'specialAction',
      unitId: alchemist.id,
      player: 'player1',
      title: healTile.name,
      description: 'Выберите Союзника для лечения.',
      options: [
        { id: zombie1.id, label: zombie1.name },
        { id: zombie2.id, label: zombie2.name },
      ],
      payload: { actionId: healTile.id, category: 'heal' },
    },
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'abilityChoice') {
    throw new Error('Не открылось окно выбора цели лечения');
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
    decision.command.optionId !== zombie1.id
  ) {
    throw new Error(
      `Бот выбрал не самого раненого Зомби: ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

// 3. Гомункул идёт туда, откуда можно лечить Зомби.
{
  const base = setup();
  const center = centerOf(base);
  const around = hexNeighbors(center);
  const nearHex = around[0]!;
  const farHex = around[3]!;
  const homunculus = base.units.find(item => item.name === 'homunculus')!;
  const alchemist = base.units.find(item => item.name === 'alchemist')!;
  const zombie = base.units.find(item => item.name === 'zombie-1')!;
  const enemy = base.units.find(item => item.name === 'enemy')!;
  const moverHex = base.grid.find(
    hex =>
      ![center, nearHex, farHex].some(item => hexKey(item) === hexKey(hex)),
  )!;
  const stepTile: ActionTile = {
    id: 'homunculus-step',
    name: 'ШАГ',
    kind: 'step',
    timeCost: 1,
    range: 3,
    pool: { attack: 0, agility: 0, mastery: 0 },
  };
  const units = base.units.map(item => {
    if (item.id === homunculus.id) {
      return {
        ...item,
        position: moverHex,
        deployed: true,
        attackTiles: [stepTile],
        linkGroupId: 'necro-group',
        linkRole: 'member',
        abilities: [{ name: 'ПОМОЩНИК', text: '' }],
      };
    }
    if (item.id === alchemist.id) {
      return {
        ...item,
        position: farHex,
        deployed: true,
        linkGroupId: 'necro-group',
        linkRole: 'leader',
        attackTiles: [healTile],
      };
    }
    if (item.id === zombie.id) {
      return {
        ...item,
        position: nearHex,
        deployed: true,
        hp: 4,
        maxHp: 10,
        keywords: ['Живой', 'Зомби'],
      };
    }
    if (item.id === enemy.id) {
      return { ...item, position: center, deployed: true };
    }
    return { ...item, deployed: false };
  });
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: homunculus.id,
    activation: {
      unitId: homunculus.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: stepTile.id,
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
    pendingAbilityChoice: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const prompt = promptFor(store.getState());
  if (!prompt || prompt.kind !== 'movement') {
    throw new Error('Не открылось окно движения Гомункула');
  }
  const commands = [
    {
      type: 'move' as const,
      to: nearHex,
      path: [moverHex, nearHex],
    },
    {
      type: 'move' as const,
      to: farHex,
      path: [moverHex, farHex],
    },
    { type: 'finishActivation' as const },
  ];
  const policy = createHeuristicPolicy(2, undefined, 'normal', 'balanced');
  const decision = policy({
    state: store.getState(),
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
      `Гомункул не пошёл к раненому Зомби: ${JSON.stringify(decision?.command ?? null)}`,
    );
  }
}

console.log('OK: Некро-Алхимик, Гомункул и лечение');
