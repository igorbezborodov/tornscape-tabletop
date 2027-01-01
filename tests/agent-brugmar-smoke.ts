import { damageLaw, forecast } from '../src/agent/odds';
import assert from 'node:assert/strict';
import { holdValue, foodBenefit, preserveHunger } from '../src/agent/skillUse';
import { greatFeastValue } from '../src/agent/policy/heuristic';
/**
 * Бот должен осознанно работать с Разгулом/Голодом и брумгарскими картами,
 * а не выбирать варианты сид-рандомом.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { AgentRunner } from '../src/agent/runner';
import { recommendedConsumable } from '../src/agent/equipment';
import type { AgentCommand, AgentPrompt } from '../src/agent/types';
import type { MiniStatus, StateMarker, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 3; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${tag === 'p1' ? 'Брумгар' : 'Враг'} ${index}`,
      points: index === 0 ? 100 : 10,
      limit: 3,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
      health: 10,
      defenseDice: 0,
      moveStep: 3,
      size: 'infantry',
    });
  }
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
const p1Units = base.units.filter(unit => unit.player === 'player1');
const p2Units = base.units.filter(unit => unit.player === 'player2');
if (p1Units.length < 3 || p2Units.length < 3) {
  throw new Error('Нужны по три миниатюры у каждой стороны');
}
const [source, allyChaff, allyLeader] = p1Units;
const [enemyA, enemyB] = p2Units;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(
      whirlwind => hexKey(whirlwind.position) === hexKey(hex),
    ),
);
if (plainHexes.length < 8) throw new Error('Не найдены равнинные гексы');
const [hex0, hex1, hex2, hex3, hex4, hex5] = plainHexes;
const meleeTile = {
  id: 'test-melee',
  name: 'Атака Ближнего Боя',
  kind: 'meleeAttack' as const,
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const withMelee = (unit: Unit): Unit => ({
  ...unit,
  attackTiles:
    (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack')
      ? unit.attackTiles
      : [meleeTile],
});

const clearPending = {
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
  godStack: [],
  godReactionWindow: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  matchFinished: false,
};

const setBattleState = (overrides: Record<string, unknown>) => {
  store.setState({
    ...base,
    ...clearPending,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: source.id,
    activation: null,
    ...overrides,
  } as never);
};

const choosePrompt = (seed = 7) => {
  const state = store.getState();
  const prompt = promptFor(state);
  if (!prompt) throw new Error('Нет окна для выбора бота');
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) throw new Error('Нет команд для окна');
  const decision = createHeuristicPolicy(seed)({
    state,
    observation: observationFor(state, prompt.player),
    prompt,
    commands,
  });
  if (!decision) throw new Error('Бот не выбрал команду');
  return { state, prompt, commands, decision };
};

{
  const hungry: Unit = { ...source, deployed: true, reserve: false, activated: false,
    statuses: ['hunger'], stateMarkers: [], attackTiles: [meleeTile], position: { q: 7, r: 0 },
    timeMarkers: 2, hp: 9, maxHp: 10, movement: 3, canStep: true };
  const foe = { ...enemyA, deployed: true, reserve: false, position: { q: 8, r: 0 } };
  const scene = { ...base, terrain: new Map(), units: [hungry, foe], activation: null };
  const expected = (a: Unit, b: Unit, shot = false) => forecast(damageLaw(scene, a, b,
    { ...meleeTile, kind: shot ? 'rangedAttack' : 'meleeAttack' }), b.hp).dealt;
  const ordinary: Unit = { ...hungry, statuses: [] };
  assert.ok(expected(hungry, foe) > expected(ordinary, foe));
  assert.equal(expected(hungry, foe, true), expected(ordinary, foe, true));
  assert.ok(expected(hungry, { ...foe, statuses: ['rampage'] }) < expected(hungry, foe));
  assert.ok(preserveHunger(scene, hungry));
  const spent = { ...scene, activation: { unitId: hungry.id,
    usage: { actionIds: [meleeTile.id], attackUsed: true, timeSpent: 1 } } as typeof base.activation };
  assert.equal(preserveHunger(spent, hungry), false, 'После обычной атаки бонус уже не нужен');
  assert.ok(foodBenefit(scene, [hungry]) < 0);
  assert.ok(foodBenefit(scene, [{ ...hungry, hp: 2 }]) > 0);
  assert.ok(foodBenefit(scene, [{ ...hungry, activated: true }]) > 0);
  assert.equal(foodBenefit(scene, [{ ...hungry, statuses: ['rampage'] }]), 0);
  assert.ok(greatFeastValue(scene, { ...hungry, statuses: ['rampage'], stateMarkers: ['burning'] }) > 0);
  assert.equal(recommendedConsumable({ ...hungry, equipment: [{ slug: 'food_supplies' }] },
    { threatened: true, preserveHunger: true }), null);
  const woundedChief = { ...hungry, isLeader: true, hp: 7 };
  const attacker = { ...foe, activated: false, attackTiles: [{ ...meleeTile, damage: 4 }] };
  const siege = { ...scene, units: [woundedChief, attacker] };
  assert.equal(preserveHunger(siege, woundedChief), false, 'Под ударом лидеру нужно лечение');
  assert.ok(foodBenefit(siege, [woundedChief]) > 0);
  const marker = { id: 'node', position: hungry.position, kind: 'common' as const, owner: null };
  const guard = { ...ordinary, hp: ordinary.maxHp, activated: true };
  const node = { ...scene, units: [guard, attacker], scenario: 'source' as const,
    scenarioMarkers: [marker] as typeof base.scenarioMarkers, turn: 6 };
  const outside = { ...node, scenarioMarkers: [] };
  assert.ok(holdValue(node, guard) > 0);
  assert.ok(foodBenefit(node, [guard]) > foodBenefit(outside, [guard]),
    'Полностью здоровому защитнику важен Разгул на узле под огнём');
  assert.equal(holdValue({ ...node, units: [guard, { ...guard, id: 'second' }] }, guard), 0);
  const partner = { ...guard, id: 'other', hp: 2, position: { q: 6, r: 0 } };
  const group = { ...node, units: [guard, partner, attacker] };
  assert.ok(foodBenefit(group, [guard, partner]) > foodBenefit(group, [guard]));
  assert.ok(foodBenefit(group, [guard, partner]) > foodBenefit(group, [partner]));
  assert.ok(foodBenefit(scene, [ordinary, hungry]) < foodBenefit(scene, [ordinary]));
  assert.equal(foodBenefit({ ...scene, units: [ordinary] }, [{ ...ordinary, hp: 10 }]), 0);
  const approach = { ...scene, units: [hungry, { ...foe, position: { q: 10, r: 0 } }] };
  assert.ok(preserveHunger(approach, hungry), 'Шаг и удар');
  assert.equal(preserveHunger(approach, { ...hungry, canStep: false }), false);
  assert.equal(preserveHunger(approach, { ...hungry, activated: true }), false);
}

/** 1. «Запасы Пищи» не тратятся повторно при активном Разгуле. */
const supplies = {
  id: 'food',
  hp: 5,
  maxHp: 10,
  stateMarkers: [] as StateMarker[],
  statuses: ['rampage'] as MiniStatus[],
  equipment: [{ slug: 'food_supplies' }],
};
if (recommendedConsumable(supplies) !== null) {
  throw new Error('«Запасы Пищи» предложены при уже активном Разгуле');
}
if (
  recommendedConsumable({ ...supplies, statuses: [] }) !== 'food_supplies'
) {
  throw new Error('«Запасы Пищи» не предложены раненому Брумгару без Разгула');
}
if (
  recommendedConsumable({
    ...supplies,
    hp: 8,
    statuses: ['hunger'],
  }) !== null
) {
  throw new Error('«Запасы Пищи» заменили Голод без необходимости');
}
if (
  recommendedConsumable({
    ...supplies,
    hp: 2,
    statuses: ['hunger'],
  }) !== 'food_supplies'
) {
  throw new Error('«Запасы Пищи» не использованы как лечение при Голоде');
}
if (
  recommendedConsumable({ ...supplies, hp: 5, statuses: [] }, { wantsRun: true }) !==
  null
) {
  throw new Error('Бот включил Разгул в план, где собирался бежать');
}

/** 2. Окно «Разгул»: опасный маркер отменяется, слабый — сохраняется. */
const makeRampageState = (
  markers: Array<{ id: string; marker: StateMarker }>,
  hp = 8,
) => {
  setBattleState({
    units: base.units.map(unit => {
      if (unit.id === source.id) {
        return {
          ...withMelee(unit),
          faction: 'broomgar_horde',
          deployed: true,
          reserve: false,
          hp,
          maxHp: 10,
          position: hex0!,
          statuses: ['rampage'],
          stateMarkers: [],
        };
      }
      if (unit.id === enemyA.id) {
        return {
          ...withMelee(unit),
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          position: hex5!,
          statuses: [],
        };
      }
      return { ...unit, deployed: true, reserve: false };
    }),
    pendingRampageCancel: markers.map(entry => ({
      ...entry,
      unitId: source.id,
      unitName: source.name,
    })),
  });
};

makeRampageState([{ id: 'burn-1', marker: 'burning' }], 2);
let result = choosePrompt();
if (
  result.decision.command.type !== 'promptOption' ||
  !result.decision.command.optionId.startsWith('cancel:')
) {
  throw new Error(
    `Бот не отменил опасное Горение: ${JSON.stringify(result.decision.command)}`,
  );
}

makeRampageState([
  { id: 'poison-first', marker: 'poisoned' },
  { id: 'burn-later', marker: 'burning' },
], 2);
result = choosePrompt();
if (result.decision.command.type !== 'promptOption' ||
    !result.decision.command.optionId.startsWith('keep:')) {
  throw new Error('Разгул должен остаться для более опасного Горения');
}

makeRampageState([{ id: 'slow-1', marker: 'slowed' }], 10);
result = choosePrompt();
if (
  result.decision.command.type !== 'promptOption' ||
  !result.decision.command.optionId.startsWith('keep:')
) {
  throw new Error(
    `Бот потратил Разгул на Замедление: ${JSON.stringify(result.decision.command)}`,
  );
}

makeRampageState(
  [
    { id: 'slow-2', marker: 'slowed' },
    { id: 'burn-2', marker: 'burning' },
  ],
  10,
);
result = choosePrompt();
if (
  result.decision.command.type !== 'promptOption' ||
  !result.decision.command.optionId.startsWith('keep:')
) {
  throw new Error(
    `Бот не сохранил Разгул ради более опасного маркера: ${JSON.stringify(result.decision.command)}`,
  );
}

for (const [marker,hp] of [['stunned',8],['poisoned',1],['burning',2]] as const) {
  makeRampageState([{id:'probe',marker}],hp);
  const c=choosePrompt().decision.command;
  if (c.type !== 'promptOption' || !c.optionId.startsWith('cancel:')) throw Error(marker);
}
/** 3. «Пир»: опасный маркер отдаётся дешёвому союзнику, а не лидеру. */
setBattleState({
  units: base.units.map(unit => {
    if (unit.id === source.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        hp: 5,
        maxHp: 10,
        position: hex0!,
        statuses: ['rampage'],
        stateMarkers: ['burning'],
        keywords: ['Брумгар'],
      };
    }
    if (unit.id === allyChaff.id) {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        position: hex1!,
        isLeader: false,
      };
    }
    if (unit.id === allyLeader.id) {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        position: hex2!,
        isLeader: true,
      };
    }
    return { ...unit, deployed: true, reserve: false };
  }),
  pendingFeast: {
    player: 'player1',
    sourceUnitId: source.id,
    sourceName: source.name,
    markers: ['burning'],
    allies: [
      { id: allyLeader.id, name: allyLeader.name },
      { id: allyChaff.id, name: allyChaff.name },
    ],
  },
});
result = choosePrompt();
if (
  result.decision.command.type !== 'promptOption' ||
  !result.decision.command.optionId.includes(allyChaff.id)
) {
  throw new Error(
    `«Пир» не выбрал дешёвого получателя: ${JSON.stringify(result.decision.command)}`,
  );
}

/** 4. «Опустошение Брюха»: выбирается позиция у цели, а не случайный Гекс. */
const adjacentToEnemy = hexNeighbors(hex0!).find(hex =>
  plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const enemyHex = hexNeighbors(adjacentToEnemy).find(
  hex =>
    plainHexes.some(cell => hexKey(cell) === hexKey(hex)) &&
    hexKey(hex) !== hexKey(hex0!),
)!;
setBattleState({
  units: base.units.map(unit => {
    if (unit.id === source.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        position: hex0!,
        statuses: ['hunger'],
        keywords: ['Брумгар'],
      };
    }
    if (unit.id === enemyA.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        position: enemyHex,
        statuses: [],
      };
    }
    return { ...unit, deployed: false, reserve: false };
  }),
  pendingBellyEmptying: {
    player: 'player1',
    unitId: source.id,
    unitName: source.name,
    options: [adjacentToEnemy, hex4!],
    remainingIds: [],
  },
});
result = choosePrompt();
if (
  result.decision.command.type !== 'promptOption' ||
  result.decision.command.optionId !== hexKey(adjacentToEnemy)
) {
  throw new Error(
    `«Опустошение Брюха» не выбрало позицию у цели: ${JSON.stringify(result.decision.command)}`,
  );
}

/** 5. Брумгарская карта оценивается по союзникам, а не играется вслепую. */
const cardPrompt = (
  slug: string,
  options: Array<{ id: string; label: string }>,
  stage = 'reactionWindow',
): AgentPrompt => ({
  id: `test-${slug}`,
  kind: 'godCard',
  player: 'player1',
  title: slug,
  required: false,
  options,
  payload: { stage, pendingSlug: stage === 'chooseTarget' ? slug : null },
});
const cardCommands = (ids: string[]): AgentCommand[] =>
  ids.map(optionId => ({ type: 'promptOption', optionId }));

setBattleState({
  units: base.units.map(unit => {
    if (unit.player === 'player1') {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        hp: 5,
        maxHp: 10,
        keywords: ['Брумгар', 'Зурбаг'],
        statuses: [],
      };
    }
    return { ...unit, deployed: true, reserve: false };
  }),
});
let cardState = store.getState();
let card = cardPrompt('feast_of_zurbags', [
  { id: 'card:feast_of_zurbags', label: 'Пир Зурбагов' },
  { id: 'pass', label: 'Пропустить' },
]);
let cardDecision = createHeuristicPolicy(7)({
  state: cardState,
  observation: observationFor(cardState, 'player1'),
  prompt: card,
  commands: cardCommands(['card:feast_of_zurbags', 'pass']),
});
if (
  cardDecision?.command.type !== 'promptOption' ||
  cardDecision.command.optionId !== 'card:feast_of_zurbags'
) {
  throw new Error('Бот не оценил полезный «Пир Зурбагов»');
}
setBattleState({
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    keywords: unit.player === 'player1' ? ['Брумгар', 'Зурбаг'] : [],
    statuses: unit.player === 'player1' ? ['rampage'] : [],
  })),
});
cardState = store.getState();
cardDecision = createHeuristicPolicy(7)({
  state: cardState,
  observation: observationFor(cardState, 'player1'),
  prompt: card,
  commands: cardCommands(['card:feast_of_zurbags', 'pass']),
});
if (
  cardDecision?.command.type !== 'promptOption' ||
  cardDecision.command.optionId !== 'pass'
) {
  throw new Error('Бот разыграл «Пир Зурбагов» без пользы');
}

/** 6. «Голод»: ближайшая цель получает приоритет. */
setBattleState({
  units: base.units.map(unit => {
    if (unit.id === source.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        position: hex0!,
        statuses: ['hunger'],
      };
    }
    if (unit.id === enemyA.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        position: hex1!,
        statuses: [],
        hp: 10,
        maxHp: 10,
      };
    }
    if (unit.id === enemyB.id) {
      return {
        ...withMelee(unit),
        deployed: true,
        reserve: false,
        position: hex5!,
        statuses: [],
        hp: 10,
        maxHp: 10,
      };
    }
    return { ...unit, deployed: false, reserve: false };
  }),
});
const hungerState = store.getState();
const hungerPrompt: AgentPrompt = {
  id: 'hunger-target',
  kind: 'selection',
  player: 'player1',
  title: 'Выбор цели',
  required: true,
  options: [
    { id: enemyB.id, label: 'Дальняя цель' },
    { id: enemyA.id, label: 'Ближайшая цель' },
  ],
  payload: { purpose: 'attackTarget' },
};
const hungerDecision = createHeuristicPolicy(7)({
  state: hungerState,
  observation: observationFor(hungerState, 'player1'),
  prompt: hungerPrompt,
  commands: cardCommands([enemyB.id, enemyA.id]),
});
if (
  hungerDecision?.command.type !== 'promptOption' ||
  hungerDecision.command.optionId !== enemyA.id
) {
  throw new Error(
    `Бот с Голодом не выбрал ближайшую цель: ${JSON.stringify(hungerDecision?.command)}`,
  );
}

/** 7. Команда «Пир» применяется движком без зависания. */
setBattleState({
  units: base.units.map(unit =>
    unit.id === source.id
      ? {
          ...unit,
          deployed: true,
          reserve: false,
          hp: 5,
          maxHp: 10,
          statuses: ['rampage'],
          stateMarkers: ['burning'],
          keywords: ['Брумгар'],
        }
      : { ...unit, deployed: true, reserve: false },
  ),
  pendingFeast: {
    player: 'player1',
    sourceUnitId: source.id,
    sourceName: source.name,
    markers: ['burning'],
    allies: [{ id: allyChaff.id, name: allyChaff.name }],
  },
});
result = choosePrompt();
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Команда «Пира» не применилась');
}
const afterFeast = useGameStore.getState();
if (afterFeast.pendingFeast !== null) {
  throw new Error('Окно «Пира» осталось открытым');
}
if (
  afterFeast.units.find(unit => unit.id === source.id)?.stateMarkers
    .includes('burning') ||
  !afterFeast.units
    .find(unit => unit.id === allyChaff.id)
    ?.stateMarkers.includes('burning')
) {
  throw new Error('«Пир» не перенёс Горение на выбранного союзника');
}

/** 8. Проактивный «Пир Зурбагов» подготавливается, когда есть польза. */
const feastCard = {
  slug: 'feast_of_zurbags',
  name: 'Пир Зурбагов',
  faithCost: 8,
  domains: ['otraaks' as const],
  tags: [],
  rarity: 'rare',
  limit: 1,
  conditionText: 'В начале Активации Союзной Миниатюры.',
  effectText:
    'Все союзники с Ключевым словом Зурбаг на игровом поле получают статус Разгул.',
};
setBattleState({
  units: base.units.map(unit =>
    unit.player === 'player1'
      ? {
          ...withMelee(unit),
          deployed: true,
          reserve: false,
          hp: 5,
          maxHp: 10,
          keywords: ['Брумгар', 'Зурбаг'],
          statuses: [],
        }
      : { ...unit, deployed: true, reserve: false },
  ),
  godHand: { player1: [feastCard], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 10, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 10, player2: 0 },
  activation: {
    unitId: source.id,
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
    startPosition: hex0!,
  },
});
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', profile: 'balanced', difficulty: 'hard', seed: 7 },
    player2: { kind: 'human' },
  },
});
const proactive = runner.step();
if (
  proactive?.command.type !== 'prepareGodCard' ||
  proactive.command.slug !== 'feast_of_zurbags'
) {
  throw new Error(
    `Бот не подготовил полезный «Пир Зурбагов»: ${JSON.stringify(proactive?.command)}`,
  );
}

console.log('agent-brugmar-smoke: ok');
