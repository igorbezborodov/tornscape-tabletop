/**
 * Вторичные цели Атаки по Площади: перед уроном открывается окно Карт
 * Богов («Плоть в Свет»), а смерти проходят через окно Шага 11
 * («Неупокоение»), не завершая Активацию повторно.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
});

const fleshIntoLight: GodCardInput = {
  slug: 'flesh_into_light',
  name: 'Плоть в Свет',
  faithCost: 5,
  domains: ['creation'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'Перед получением Урона Союзной Миниатюрой.',
  effectText: 'Иммунитет к физическому урону.',
  imageUrl: null,
};
const restlessness: GodCardInput = {
  slug: 'restlessness',
  name: 'Неупокоение',
  faithCost: 2,
  domains: ['death'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'В момент смерти Союзной Пехотной Миниатюры.',
  effectText: 'Трансформация в Возвратившегося.',
  imageUrl: null,
};
/** Вторая карта смерти у другого игрока: приоритет должен остаться у владельца цели. */
const vengeance: GodCardInput = {
  slug: 'vengeance_of_thorns',
  name: 'Месть Шипов',
  faithCost: { life: 2, death: 2 },
  domains: ['death', 'life'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText:
    'В конце Шага 11 «Нанесение Урона» от Атаки Ближнего Боя.',
  effectText: 'Атака по убийце перед гибелью.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-target', 'player2'), unit('p2-other', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const target = base.units.find(item => item.name === 'p2-target')!;

useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === target.id
      ? { ...item, deployed: true, reserve: false, hp: 1, maxHp: 6 }
      : { ...item, deployed: true, reserve: false, hp: 6, maxHp: 6 },
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: {
    player1: [vengeance],
    player2: [fleshIntoLight, restlessness],
  },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 2, noktiis: 2 },
    player2: { torgvar: 5, otraaks: 0, rouna: 0, noktiis: 2 },
  },
  faithMarkers: { player1: 4, player2: 7 },
  pendingAreaTargets: [
    {
      attackerId: attacker.id,
      attackerName: attacker.name,
      targetId: target.id,
      targetName: target.name,
      tileName: 'Огненный шар',
      areaLabel: 'Атака по Площади',
      attackKind: 'ranged',
      ctx: {
        action: {
          id: 'test-area',
          name: 'Огненный шар',
          kind: 'rangedAttack',
          timeCost: 1,
          range: 3,
          damage: 4,
          pool: { attack: 3, mastery: 0, agility: 0 },
        },
        kind: 'ranged',
        defender: {
          name: target.name,
          size: target.size,
          defensePool: target.defensePool,
        },
      },
      attackDice: [
        { id: 'a-1', type: 'attack', face: 'success' },
        { id: 'a-2', type: 'attack', face: 'success' },
      ],
      defenseDice: [
        { id: 'd-1', type: 'defense', face: 'blank' },
        { id: 'd-2', type: 'defense', face: 'blank' },
      ],
    },
  ] as never,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  godStack: [],
  logs: [],
  matchFinished: false,
} as never);

// 1. Первый клик «Применить урон» открывает окно защищающемуся.
useGameStore.getState().confirmAreaTarget();
let state = useGameStore.getState();
const openedTarget = state.units.find(item => item.id === target.id)!;
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'areaDamage'
) {
  throw new Error(
    `Окно вторичной цели не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
if (openedTarget.hp !== 1) {
  throw new Error('Урон применился до окна Карт Богов');
}
const fleshStatus = state.godCardStatus('flesh_into_light');
if (!fleshStatus.allowed) {
  throw new Error(`«Плоть в Свет» заблокирована: ${fleshStatus.reason}`);
}

// 2. Пропуск окна и повторное подтверждение применяют урон.
useGameStore.getState().passGodReactionWindow();
useGameStore.getState().confirmAreaTarget();
state = useGameStore.getState();
const dying = state.units.find(item => item.id === target.id)!;
if (!(dying.hp <= 0 && !dying.dead)) {
  throw new Error(
    `Смерть не отложена до окна Шага 11: hp ${dying.hp}, dead ${dying.dead}`,
  );
}
if (!state.pendingStep11?.area || !state.pendingStep11.dyingIds.includes(target.id)) {
  throw new Error(
    `Окно Шага 11 вторичной цели не открылось: ${JSON.stringify(state.pendingStep11)}`,
  );
}
if (state.godPriority !== 'player2') {
  throw new Error(
    `Приоритет окна смерти не у владельца карты: ${state.godPriority}`,
  );
}

// 3. Завершение Шага 11 обрабатывает смерть и не трогает Активацию повторно.
useGameStore.getState().finishStep11();
state = useGameStore.getState();
if (state.pendingStep11) {
  throw new Error('Окно Шага 11 не закрылось');
}
if (state.pendingAreaTargets.length !== 0) {
  throw new Error('Очередь вторичных целей не опустела');
}
if (!state.units.find(item => item.id === target.id)?.dead) {
  throw new Error('Смерть вторичной цели не применилась');
}

// 4. Гибель атакующего от ответного урона площади: окно смерти
// открывается, а после Шага 11 Активация завершается.
useGameStore.setState({
  ...base,
  units: base.units.map(item => {
    if (item.id === attacker.id) {
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: 0,
        dead: true,
      };
    }
    if (item.id === target.id) {
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: 0,
        dead: false,
      };
    }
    return { ...item, deployed: true, reserve: false, hp: 6, maxHp: 6 };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: ['test-area'], attackUsed: true, timeSpent: 1 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  pendingAreaTargets: [],
  pendingStep11: {
    attackerId: attacker.id,
    targetId: target.id,
    kind: 'ranged',
    damageType: 'physical',
    attackSuccesses: 2,
    dyingIds: [target.id],
    area: true,
  },
  pendingAttack: null,
  pendingAttackStage: null,
  godPriority: 'player2',
  logs: [],
  matchFinished: false,
} as never);
useGameStore.getState().finishStep11();
state = useGameStore.getState();
if (state.pendingStep11) {
  throw new Error('Окно смерти вторичной цели не закрылось');
}
if (state.activation) {
  throw new Error('Активация не завершилась после гибели атакующего');
}

// 5. «Неупокоение» трансформирует погибающую Пехоту в Возвратившегося.
useGameStore.setState({
  ...base,
  units: base.units.map(item => {
    if (item.id === target.id) {
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: 0,
        maxHp: 6,
        dead: false,
        keywords: ['Живой'],
      };
    }
    return { ...item, deployed: true, reserve: false, hp: 6, maxHp: 6 };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  godHand: { player1: [], player2: [restlessness] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 3 },
  },
  faithMarkers: { player1: 0, player2: 3 },
  pendingStep11: {
    attackerId: attacker.id,
    targetId: target.id,
    kind: 'melee',
    damageType: 'physical',
    attackSuccesses: 2,
    dyingIds: [target.id],
  },
  pendingAttack: null,
  pendingAttackStage: null,
  godPriority: 'player2',
  logs: [],
  matchFinished: false,
} as never);
useGameStore.getState().prepareGodCard('restlessness');
useGameStore.getState().playGodCard(target.id);
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
state = useGameStore.getState();
const transformed = state.units.find(item => item.transformed);
if (
  !transformed ||
  transformed.name !== 'Возвратившийся Мод.1' ||
  transformed.hp !== 6 ||
  transformed.maxHp !== 6 ||
  transformed.size !== 'infantry' ||
  transformed.player !== 'player2' ||
  transformed.dead ||
  !transformed.keywords?.includes('Нежить') ||
  transformed.attackTiles?.[0]?.name !== 'Атака Зомби' ||
  transformed.movement !== 2
) {
  throw new Error(
    `«Неупокоение» не трансформировало цель по шаблону: ${JSON.stringify({
      name: transformed?.name,
      hp: transformed?.hp,
      maxHp: transformed?.maxHp,
      size: transformed?.size,
      keywords: transformed?.keywords,
      attack: transformed?.attackTiles?.[0]?.name,
      movement: transformed?.movement,
      dead: transformed?.dead,
      transformed: transformed?.transformed,
    })}`,
  );
}
if (state.units.some(item => item.id === target.id)) {
  throw new Error('«Неупокоение» оставило старую миниатюру на поле');
}
if (state.pendingStep11?.dyingIds.includes(target.id)) {
  throw new Error('«Неупокоение» не убрало цель из списка погибающих');
}

console.log('OK: окна вторичных целей и их смертей работают');
