/**
 * «Последний удар» во время Встречной Атаки:
 * – миниатюры с правилом бьют после миниатюр без него;
 * – если миниатюра с Последним Ударом получает смертельный урон от
 *   миниатюры без него до своей атаки, она не совершает атаку.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, DamageType, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `${tag}-0`,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};

type Scenario = {
  tag: string;
  attackerHp: number;
  targetHp: number;
  mainDamage: number;
  mainLastStrike?: boolean;
  counterDamage: number;
  counterLastStrike?: boolean;
  targetDamageImmunities?: DamageType[];
};

const run = (scenario: Scenario) => {
  const store = useGameStore;
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build(`p1-${scenario.tag}`)),
    expandUnitsForBattle(build(`p2-${scenario.tag}`)),
    { scenario: 'meetingEngagement' },
  );
  const base = store.getState();
  const attackerBase = base.units.find(unit => unit.player === 'player1')!;
  const targetBase = base.units.find(unit => unit.player === 'player2')!;
  const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
  const center = plain[0]!;
  const targetHex = hexNeighbors(center).find(hex =>
    plain.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  if (!targetHex) throw new Error('Не найден смежный гекс');

  const main: ActionTile = {
    id: 'main',
    name: 'Основная атака',
    kind: 'meleeAttack',
    timeCost: 1,
    range: 1,
    damage: scenario.mainDamage,
    damageType: 'physical',
    pool: { attack: 1, mastery: 0, agility: 0 },
    lastStrike: scenario.mainLastStrike || undefined,
  };
  const counter: ActionTile = {
    id: 'counter',
    name: 'Встречная атака',
    kind: 'meleeAttack',
    timeCost: 0,
    range: 1,
    damage: scenario.counterDamage,
    damageType: 'physical',
    pool: { attack: 1, mastery: 0, agility: 0 },
    lastStrike: scenario.counterLastStrike || undefined,
  };

  const attacker: Unit = {
    ...attackerBase,
    position: center,
    deployed: true,
    reserve: false,
    hp: scenario.attackerHp,
    maxHp: scenario.attackerHp,
    dead: false,
    attackTiles: [main],
    stateMarkers: [],
    statuses: [],
    defensePool: { defense: 0, agility: 0 },
    timeMarkers: 2,
  };
  const target: Unit = {
    ...targetBase,
    position: targetHex,
    deployed: true,
    reserve: false,
    hp: scenario.targetHp,
    maxHp: scenario.targetHp,
    dead: false,
    attackTiles: [counter],
    stateMarkers: [],
    statuses: [],
    damageImmunities: scenario.targetDamageImmunities,
    defensePool: { defense: 0, agility: 0 },
    timeMarkers: 2,
  };

  store.setState({
    ...base,
    units: [attacker, target],
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: main.id,
      selectedTargetId: target.id,
      targetConfirmed: true,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [{ unitId: target.id, tileId: counter.id }],
      startPosition: center,
    },
    pendingCounterPlan: null,
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  } as never);

  const originalRandom = Math.random;
  Math.random = () => 0;
  store.getState().confirmAttack(target.id, { skipReactions: true });
  for (
    let step = 0;
    step < 60 && store.getState().pendingAttackStage;
    step += 1
  ) {
    store.getState().continueAttack(true);
  }
  for (let step = 0; step < 20 && store.getState().pendingAttackStage; step += 1) {
    store.getState().continueAttack(true);
  }
  Math.random = originalRandom;

  const after = store.getState();
  const attackerAfter = after.units.find(unit => unit.id === attacker.id)!;
  const targetAfter = after.units.find(unit => unit.id === target.id)!;
  return { attackerAfter, targetAfter, logs: after.logs };
};

const assert = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

// 1. Основная атака с Последним Ударом отменяется смертельным уроном
//    от Встречной Атаки без Последнего Удара.
const mainCancelled = run({
  tag: 'main-cancelled',
  attackerHp: 2,
  targetHp: 10,
  mainDamage: 5,
  mainLastStrike: true,
  counterDamage: 5,
});
assert(
  mainCancelled.attackerAfter.hp <= 0 && mainCancelled.attackerAfter.dead,
  'Миниатюра с Последним Ударом должна получить смертельный урон до своей атаки',
);
assert(
  mainCancelled.targetAfter.hp === 10,
  `Основная атака не отменена: у цели ${mainCancelled.targetAfter.hp} Жизней`,
);
assert(
  mainCancelled.logs.some(entry =>
    /Последний удар.*основная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены основной атаки по Последнему Удару',
);

// 2. Встречная Атака с Последним Ударом не совершается, если основная
//    атака убивает её носителя.
const counterCancelled = run({
  tag: 'counter-cancelled',
  attackerHp: 10,
  targetHp: 2,
  mainDamage: 5,
  counterDamage: 5,
  counterLastStrike: true,
});
assert(
  counterCancelled.targetAfter.hp <= 0 && counterCancelled.targetAfter.dead,
  'Цель должна погибнуть от основной атаки',
);
assert(
  counterCancelled.attackerAfter.hp === 10,
  `Встречная Атака не отменена: у атакующего ${counterCancelled.attackerAfter.hp} Жизней`,
);
assert(
  counterCancelled.logs.some(entry =>
    /Последний удар.*Встречная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены Встречной Атаки по Последнему Удару',
);

// 3. Если основная атака не убивает носителя Последнего Удара, его
//    Встречная Атака совершается.
const counterHappens = run({
  tag: 'counter-happens',
  attackerHp: 10,
  targetHp: 10,
  mainDamage: 1,
  counterDamage: 5,
  counterLastStrike: true,
});
assert(
  counterHappens.targetAfter.hp === 9,
  `Основная атака не прошла: у цели ${counterHappens.targetAfter.hp} Жизней`,
);
assert(
  counterHappens.attackerAfter.hp === 5,
  `Встречная Атака не прошла: у атакующего ${counterHappens.attackerAfter.hp} Жизней`,
);

// 4. Обе миниатюры с Последним Ударом: правило порядка не отменяет атаки.
const bothLastStrike = run({
  tag: 'both-last-strike',
  attackerHp: 2,
  targetHp: 2,
  mainDamage: 5,
  mainLastStrike: true,
  counterDamage: 5,
  counterLastStrike: true,
});
assert(
  bothLastStrike.attackerAfter.hp <= 0 && bothLastStrike.attackerAfter.dead,
  'Атакующий с Последним Ударом должен получить урон от Встречной Атаки',
);
assert(
  bothLastStrike.targetAfter.hp <= 0 && bothLastStrike.targetAfter.dead,
  'Цель с Последним Ударом должна получить урон от основной атаки',
);

// 5. Несмертельный урон от атаки без Последнего Удара не отменяет
//    основную атаку.
const mainHappens = run({
  tag: 'main-happens',
  attackerHp: 10,
  targetHp: 10,
  mainDamage: 5,
  mainLastStrike: true,
  counterDamage: 1,
});
assert(
  mainHappens.attackerAfter.hp === 9,
  `Встречная Атака не прошла: у атакующего ${mainHappens.attackerAfter.hp} Жизней`,
);
assert(
  mainHappens.targetAfter.hp === 5,
  `Основная атака не прошла: у цели ${mainHappens.targetAfter.hp} Жизней`,
);

// 6. Иммунитет цели к урону основной атаки не считается смертельным
//    уроном: Встречная Атака с Последним Ударом совершается.
const immuneTarget = run({
  tag: 'immune-target',
  attackerHp: 10,
  targetHp: 2,
  mainDamage: 5,
  counterDamage: 5,
  counterLastStrike: true,
  targetDamageImmunities: ['physical'],
});
assert(
  immuneTarget.targetAfter.hp === 2,
  `Иммунитет не сработал: у цели ${immuneTarget.targetAfter.hp} Жизней`,
);
assert(
  immuneTarget.attackerAfter.hp === 5,
  `Встречная Атака отменена иммунитетом цели: у атакующего ${immuneTarget.attackerAfter.hp} Жизней`,
);

console.log('last-strike-smoke: ok');
