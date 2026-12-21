import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { makeSelectionRequest } from '../src/lib/selection';
import { useGameStore } from '../src/store/gameStore';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import type { GodCardInput, PlayerId } from '../src/types/game';

const store = useGameStore;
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

const card = (slug: string, name: string): GodCardInput => ({
  slug,
  name,
  faithCost: 1,
  domains: ['torgvar'],
  tags: [],
  effectText: 'Восстановите Жизни Союзнику [Живой].',
});

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const emptyFaith = { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 };
const noPending = {
  pendingInitiativeChoice: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  pendingAbilityChoice: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  pendingWhirlwindDomain: null,
  pendingFaithAction: null,
  pendingSealFaith: null,
  pendingPotion: null,
  pendingLifeConduit: null,
  pendingDeathConduit: null,
  pendingForetell: null,
  pendingSpoilage: null,
  pendingFeast: null,
  pendingTakeItem: null,
  pendingRampageCancel: null,
  pendingBellyEmptying: null,
  pendingSurface: null,
  pendingFaithChoices: [],
  selectionStack: [],
  ethereal: emptyEtherealState(),
  godStack: [],
  godPriority: null,
  pendingGodCard: null,
  activation: null,
  activeUnitId: null,
  matchFinished: false,
  currentPlayer: 'player1' as PlayerId,
  phase: 'activation' as const,
  setupStage: 'complete' as const,
  units: base.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, deployed: true, reserve: false, position: base.grid[0]!, hp: 5 }
      : unit.id === p2.id
        ? {
            ...unit,
            deployed: true,
            reserve: false,
            position: base.grid[base.grid.length - 1]!,
            hp: 10,
          }
        : unit,
  ),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  faithByDomain: {
    player1: { ...emptyFaith, torgvar: 5 },
    player2: { ...emptyFaith },
  },
  faithMarkers: { player1: 5, player2: 0 },
  godHand: { player1: [card('healing', 'Исцеление')], player2: [] },
};

const prepare = (overrides: Record<string, unknown>) => {
  store.setState({ ...base, ...noPending, ...overrides } as never);
  return store.getState();
};

const check = (
  label: string,
  overrides: Record<string, unknown>,
  kind: string,
) => {
  const state = prepare(overrides);
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== kind) {
    throw new Error(
      `${label}: ожидалось окно ${kind}, получено ${prompt?.kind ?? 'null'}`,
    );
  }
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) {
    throw new Error(`${label}: нет легальных команд для окна`);
  }
  return { state, prompt, commands };
};

check('инициатива', {
  pendingInitiativeChoice: {
    player: 'player1',
    opponent: 'player2',
    dice: [{ id: 'd1', type: 'attack', face: 'success' }],
    opponentDice: [{ id: 'd2', type: 'attack', face: 'blank' }],
    selected: [0, 1, 2],
  },
}, 'initiativeChoice');

check('этап атаки', {
  pendingAttackStage: {
    attackerId: p1.id,
    targetId: p2.id,
    phase: 'comparison',
    attackDice: [],
    defenseDice: [],
    steps: [],
    ctx: { kind: 'melee' },
    staged: {
      attackCrystalUsed: false,
      defenseCrystalUsed: false,
    },
  },
}, 'attackStage');

check('шаг 11', {
  pendingStep11: {
    attackerId: p1.id,
    targetId: p2.id,
    kind: 'melee',
    damageType: 'physical',
    attackSuccesses: 1,
    dyingIds: [],
  },
}, 'step11');

check('бросок действия', {
  pendingActionRoll: {
    unitId: p1.id,
    actionId: 'step',
    dice: [{ id: 'd1', type: 'attack', face: 'success' }],
  },
}, 'actionRoll');

check('выбор способности', {
  pendingAbilityChoice: {
    id: 'breath',
    unitId: p1.id,
    player: 'player1',
    title: 'Способность',
    description: 'Выбор',
    options: [{ id: 'yes', label: 'Да' }],
  },
}, 'abilityChoice');

check('офицер', {
  pendingOfficerActivation: {
    unitId: p1.id,
    player: 'player1',
    unitName: 'Офицер',
    keywords: [],
    candidates: [{ id: p2.id, name: 'Союзник' }],
    selectedIds: [],
  },
}, 'officer');

check('связанный М.У.Л.', {
  pendingMulLink: {
    unitId: p1.id,
    player: 'player1',
    unitName: 'М.У.Л.',
    candidates: [{ id: p2.id, name: 'Персонаж' }],
  },
}, 'mulLink');

check('домен Вихря', {
  pendingWhirlwindDomain: {
    unitId: p1.id,
    unitName: 'Боец',
    domains: ['torgvar'],
  },
}, 'whirlwindDomain');

check('Печать', {
  pendingFaithAction: {
    unitId: p1.id,
    actionId: 'step',
    player: 'player1',
    unitName: 'Боец',
    actionName: 'Шаг',
    timeCost: 1,
    faithCost: {},
    bearerIds: [p2.id],
  },
}, 'faithAction');

check('Печать Истовой Веры', {
  pendingSealFaith: {
    unitId: p1.id,
    player: 'player1',
    unitName: 'Боец',
  },
}, 'sealFaith');

check('зелье', {
  pendingPotion: {
    unitId: p1.id,
    player: 'player1',
    unitName: 'Боец',
    slug: 'healing_potion',
    name: 'Зелье',
    markers: [],
  },
}, 'potion');

check('Проводник Жизни', {
  pendingLifeConduit: {
    unitId: p1.id,
    player: 'player1',
    unitName: 'Боец',
    kind: 'gain',
    amountMax: 2,
  },
}, 'lifeConduit');

check('Проводник Смерти', {
  pendingDeathConduit: {
    sourceUnitId: p1.id,
    player: 'player1',
    sourceName: 'Боец',
    level: 1,
    candidateIds: [p2.id],
  },
}, 'deathConduit');

check('Предсказать', {
  pendingForetell: {
    player: 'player1',
    godCard: null,
    etherealCard: null,
  },
}, 'foretell');

check('Порча', {
  pendingSpoilage: {
    player: 'player1',
    opponent: 'player2',
    cards: [card('healing', 'Исцеление')],
  },
}, 'spoilage');

check('Пир', {
  pendingFeast: {
    player: 'player1',
    sourceUnitId: p1.id,
    sourceName: 'Боец',
    markers: ['poisoned'],
    allies: [{ id: p2.id, name: 'Союзник' }],
  },
}, 'feast');

check('Взять предмет', {
  pendingTakeItem: {
    player: 'player1',
    unitId: p1.id,
    actionId: 'takeItem',
    candidates: [
      {
        id: 'candidate',
        targetId: 'marker',
        kind: 'marker',
        hex: base.grid[0]!,
        label: 'Маркер',
      },
    ],
    selectedId: null,
  },
}, 'takeItem');

check('Разгул', {
  pendingRampageCancel: [
    {
      id: 'r1',
      unitId: p1.id,
      unitName: 'Боец',
      marker: 'poisoned',
    },
  ],
}, 'rampageCancel');

check('Опустошение Брюха', {
  pendingBellyEmptying: {
    player: 'player1',
    unitId: p1.id,
    unitName: 'Боец',
    options: [base.grid[0]!],
    remainingIds: [],
  },
}, 'bellyEmptying');

check('Выйти на поверхность', {
  pendingSurface: {
    unitId: p1.id,
    actionId: 'surface',
    options: [base.grid[0]!],
  },
}, 'surface');

check('выбор Веры', {
  pendingFaithChoices: [
    {
      id: 'f1',
      player: 'player1',
      unitId: p1.id,
      unitName: 'Боец',
      amount: 1,
      fromDomain: 'torgvar',
      domains: ['torgvar', 'otraaks'],
    },
  ],
}, 'selection');

check('общее окно выбора', {
  selectionStack: [
    makeSelectionRequest({
      kind: 'option',
      title: 'Выбор',
      options: [{ id: 'a', label: 'A' }],
      payload: { purpose: 'test', player: 'player1' },
    }),
  ],
}, 'selection');

check('Эфирные явления', {
  ethereal: {
    ...emptyEtherealState(),
    context: {
      unitId: p1.id,
      player: 'player1',
      whirlwindId: 'w1',
      whirlwindPosition: base.grid[0]!,
      source: 'vortexHit',
      activeUnitId: p1.id,
      startPosition: base.grid[0]!,
      startOrientation: 0,
    },
    draws: [],
  },
}, 'ethereal');

check('окно Карт Богов', {
  godStack: [
    {
      id: 'g1',
      card: card('healing', 'Исцеление'),
      player: 'player1',
    },
  ],
  godPriority: 'player1',
}, 'godCard');

// Смертельное спасение хранится на миниатюре.
check('спасение от смерти', {
  units: noPending.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, pendingDeathSave: { ability: 'zombie', roll: [] } }
      : unit,
  ),
}, 'deathSave');

// Фазы без pending-окон.
for (const [phase, kind] of [
  ['startOfTurn', 'startOfTurn'],
  ['drawGodCard', 'drawGodCard'],
  ['initiative', 'initiativeRoll'],
  ['whirlwindMovement', 'whirlwindMovement'],
  ['endOfTurn', 'endOfTurn'],
] as const) {
  const state = prepare({ phase });
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== kind) {
    throw new Error(`Фаза ${phase}: получено ${prompt?.kind ?? 'null'}`);
  }
  if (legalCommandsFor(state, prompt.player).length === 0) {
    throw new Error(`Фаза ${phase}: нет команд`);
  }
}

check('выход с фланга', {
  phase: 'endOfTurn',
  units: noPending.units.map(unit =>
    unit.id === p1.id ? { ...unit, deployed: false, flankReady: true } : unit,
  ),
}, 'flankEntry');

check('выход из Засады', {
  phase: 'endOfTurn',
  terrain: new Map([['7,0', {type: 'ruins', coverBonus: 0}]]),
  units: noPending.units.map(unit =>
    unit.id === p1.id ? { ...unit, deployed: false, ambushReady: true } : unit,
  ),
}, 'ambushEntry');

check('уже выставленный боец не открывает повторный выход', {
  phase: 'endOfTurn',
  units: noPending.units.map(unit =>
    unit.id === p1.id ? { ...unit, ambushReady: true, flankReady: true } : unit,
  ),
}, 'endOfTurn');

check('Призрачные Врата', {
  phase: 'endOfTurn',
  pendingGhostGate: {
    unitIds: [p1.id],
    firstPlayer: 'player1',
    nextPlayer: 'player1',
  },
}, 'ghostGate');

// Целевая Карта Бога: подготовка → выбор цели → применение.
const godState = prepare({
  godStack: [
    {
      id: 'g1',
      card: card('healing', 'Исцеление'),
      player: 'player1',
    },
  ],
  godPriority: 'player1',
});
const godPrompt = promptFor(godState);
if (!godPrompt || godPrompt.kind !== 'godCard') {
  throw new Error('Не открылось окно Карт Богов');
}
const prepareCommand = legalCommandsFor(godState, godPrompt.player).find(
  command =>
    command.type === 'promptOption' && command.optionId === 'card:healing',
);
if (!prepareCommand) throw new Error('Нет команды подготовки «Исцеления»');
if (!applyAgentCommand(prepareCommand)) {
  throw new Error('Не удалось подготовить «Исцеление»');
}
const prepared = useGameStore.getState();
if (!prepared.pendingGodCard) {
  throw new Error('Подготовка Карты Бога не создала pendingGodCard');
}
// Убираем демонстрационную очередь: карта уже подготовлена и ждёт цель.
useGameStore.setState({
  ...prepared,
  godStack: [],
  godPriority: 'player1',
  resolvingGodCardPlayer: 'player1',
});
const targetPrompt = promptFor(useGameStore.getState());
if (!targetPrompt || targetPrompt.kind !== 'godCard') {
  throw new Error('После подготовки не открылся выбор цели');
}
const targetCommand = legalCommandsFor(
  useGameStore.getState(),
  targetPrompt.player,
).find(
  command =>
    command.type === 'promptOption' && command.optionId.startsWith('target:'),
);
if (!targetCommand) throw new Error('Нет команды выбора цели Карты Бога');
if (!applyAgentCommand(targetCommand)) {
  throw new Error('Не удалось применить целевую Карту Бога');
}
const resolved = useGameStore.getState();
if (resolved.pendingGodCard) {
  throw new Error('Целевая Карта Бога не разрешилась');
}
if (
  !resolved.battleJournal.events.some(
    event =>
      event.type === 'god_card' &&
      event.data?.stage === 'resolved' &&
      event.data?.slug === 'healing',
  )
) {
  throw new Error('Применение Карты Бога не попало в журнал');
}

// Целевая карта: отмена и запрет при нехватке Веры.
const cancelState = prepare({
  pendingGodCard: card('healing', 'Исцеление'),
  resolvingGodCardPlayer: 'player1',
  godPriority: 'player1',
});
const cancelPrompt = promptFor(cancelState);
const cancelCommand =
  cancelPrompt &&
  legalCommandsFor(cancelState, cancelPrompt.player).find(
    command =>
      command.type === 'promptOption' &&
      command.optionId === 'cancelGodCard',
  );
if (!cancelCommand || !applyAgentCommand(cancelCommand)) {
  throw new Error('Нет команды отмены целевой Карты Бога');
}
if (useGameStore.getState().pendingGodCard) {
  throw new Error('Отмена Карты Бога не очистила pendingGodCard');
}

const expensiveCard = { ...card('healing', 'Исцеление'), faithCost: 3 };
const poorState = prepare({
  godStack: [
    {
      id: 'g-poor',
      card: expensiveCard,
      player: 'player1',
    },
  ],
  godHand: { player1: [expensiveCard], player2: [] },
  godPriority: 'player1',
  faithByDomain: {
    player1: { ...emptyFaith },
    player2: { ...emptyFaith },
  },
  faithMarkers: { player1: 0, player2: 0 },
});
const poorPrompt = promptFor(poorState);
if (!poorPrompt) throw new Error('Не открылось окно Карт Богов без Веры');
const poorCommands = legalCommandsFor(poorState, poorPrompt.player);
if (
  poorCommands.some(
    command =>
      command.type === 'promptOption' &&
      command.optionId === 'card:healing',
  )
) {
  throw new Error('Бот пытается играть карту без достаточной Веры');
}
if (
  !poorCommands.some(
    command =>
      command.type === 'promptOption' && command.optionId === 'pass',
  )
) {
  throw new Error('Без Веры нет даже команды передачи приоритета');
}

console.log('OK: hardening — все pending-окна и целевые Карты Богов');
