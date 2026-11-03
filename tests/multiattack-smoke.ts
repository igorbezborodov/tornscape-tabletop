/**
 * «Мультиатака: N»: один бросок Атаки, несколько целей, отдельная
 * Защита у каждой цели; первичная цель входит в лимит N.
 */
import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  secondaryTargetCandidates,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const parsed = cardActionToTile({
  id: 'parsed-multi',
  source: 'front',
  row: 1,
  sortOrder: 1,
  name: 'Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 3, mastery: 1, agility: 0 },
  properties: ['Мультиатака: 2'],
  text: null,
});
if (parsed.multi !== 2) {
  throw new Error(`Свойство «Мультиатака: 2» не разобрано: ${parsed.multi}`);
}

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${tag === 'p1' ? 'Рубака' : 'Враг'} ${index}`,
      points: 50,
      limit: 2,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
      health: 20,
      defenseDice: 0,
      moveStep: 3,
      size: 'infantry',
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const attackerBase = p1[0]!;
const targetBase = p2[0]!;
const secondaryBase = p2[1]!;
const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
const center = plain[0]!;
const neighbors = hexNeighbors(center).filter(hex =>
  plain.some(cell => hexKey(cell) === hexKey(hex)),
);
if (neighbors.length < 2) throw new Error('Нужны две смежные цели');
const [targetHex, secondaryHex] = neighbors;
const multiTile: ActionTile = {
  id: 'multi-sword',
  name: 'Мультимеч',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 3, mastery: 1, agility: 0 },
  multi: 2,
};
const attacker: Unit = {
  ...attackerBase,
  position: center,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  attackTiles: [multiTile],
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
};
const target: Unit = {
  ...targetBase,
  position: targetHex!,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
};
const secondary: Unit = {
  ...secondaryBase,
  position: secondaryHex!,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
};
store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  whirlwinds: [],
  terrain: new Map(),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: multiTile.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  pendingAttackStage: null,
  pendingStep11: null,
  pendingAreaTargets: [],
  defenseChoice: 'defend',
  matchFinished: false,
} as never);

const candidates = secondaryTargetCandidates(
  store.getState(),
  attacker,
  target,
  multiTile,
);
if (!candidates.multi.some(unit => unit.id === secondary.id)) {
  throw new Error('Мультиатака не выбрала вторую ближайшую цель');
}
if (candidates.multi.length !== 1) {
  throw new Error(
    `Мультиатака:2 должна добавить одну вторичную цель, а не ${candidates.multi.length}`,
  );
}

Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const beforeSecondary = store.getState();
const pending = beforeSecondary.pendingAreaTargets.find(
  entry => entry.targetId === secondary.id,
);
if (!pending) {
  throw new Error('Вторая цель не получила окно защиты');
}
if (pending.areaLabel !== 'Мультиатака') {
  throw new Error(`Неверная подпись вторичной атаки: ${pending.areaLabel}`);
}
if (pending.attackDice.length === 0) {
  throw new Error('В окне второй цели нет общего броска Атаки');
}
let guard = 0;
while (store.getState().pendingAreaTargets.length > 0 && guard < 10) {
  store.getState().confirmAreaTarget();
  guard += 1;
}
const after = store.getState();
const targetAfter = after.units.find(unit => unit.id === target.id)!;
const secondaryAfter = after.units.find(unit => unit.id === secondary.id)!;
if (targetAfter.hp >= 20) {
  throw new Error('Первичная цель не получила урон');
}
if (secondaryAfter.hp >= 20) {
  throw new Error('Вторичная цель не получила урон от Мультиатаки');
}
if (!after.logs.some(entry => entry.text.includes('Мультиатака'))) {
  throw new Error('В журнале нет записи о Мультиатаке');
}

/** При трёх целях вторичную цель можно явно заменить до подтверждения. */
const thirdBase = p2[1]!;
const thirdHex = hexNeighbors(center).find(
  hex =>
    hexKey(hex) !== hexKey(targetHex!) &&
    hexKey(hex) !== hexKey(secondaryHex!) &&
    plain.some(cell => hexKey(cell) === hexKey(hex)),
);
if (!thirdHex) throw new Error('Не найден третий смежный Гекс');
const third: Unit = {
  ...thirdBase,
  id: `${secondaryBase.id}-third`,
  position: thirdHex,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
};
store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }).concat([third]),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: multiTile.id,
    selectedTargetId: null,
    multiTargetIds: undefined,
    targetConfirmed: false,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  pendingAttackStage: null,
  pendingStep11: null,
  pendingAreaTargets: [],
  matchFinished: false,
} as never);
store.getState().selectAttackTarget(target.id);
const defaultMultiIds = store.getState().activation?.multiTargetIds ?? [];
if (defaultMultiIds.length !== 1) {
  throw new Error(
    `Для Мультиатаки:2 должна быть выбрана одна вторичная цель, а не ${defaultMultiIds.length}`,
  );
}
const alternate = [secondary.id, third.id].find(
  id => !defaultMultiIds.includes(id),
)!;
store.getState().toggleMultiTarget(defaultMultiIds[0]!);
store.getState().toggleMultiTarget(alternate);
const chosenMultiIds = store.getState().activation?.multiTargetIds ?? [];
if (
  !chosenMultiIds.includes(alternate) ||
  chosenMultiIds.includes(defaultMultiIds[0]!)
) {
  throw new Error(
    `Не удалось заменить вторичную цель Мультиатаки: ${JSON.stringify(chosenMultiIds)}`,
  );
}

/** «Опытный Рубака» даёт мечу Налётчика Мультиатаку 2, а не лишнее действие. */
const commanderBase = p1[1]!;
const sword: ActionTile = {
  id: 'naletchik-sword',
  name: 'МЕЧ Налётчика',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 1, agility: 0 },
};
const naletchik = {
  ...attackerBase,
  position: center,
  deployed: true,
  reserve: false,
  activated: false,
  hp: 20,
  maxHp: 20,
  keywords: ['НАЛЁТЧИК'],
  abilities: [],
  attackTiles: [sword],
  temporaryActionTiles: [],
  statuses: [],
  stateMarkers: [],
  timeMarkers: 0,
};
const commander = {
  ...commanderBase,
  position: plain.find(
    hex => hexKey(hex) !== hexKey(center) && hexKey(hex) === hexKey(neighbors[0]!),
  ) ?? center,
  deployed: true,
  reserve: false,
  abilities: [{ name: 'ОПЫТНЫЙ РУБАКА', text: '' }],
  attackTiles: [],
  statuses: [],
  stateMarkers: [],
};
store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === naletchik.id) return naletchik;
    if (unit.id === commander.id) return commander;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingAreaTargets: [],
  matchFinished: false,
} as never);
store.getState().beginActivation(naletchik.id);
const afterAura = store.getState().units.find(unit => unit.id === naletchik.id)!;
const auraSword = afterAura.attackTiles.find(tile => tile.id === sword.id);
if (auraSword?.multi !== 2) {
  throw new Error(`«Опытный Рубака» не дал Мультиатаку 2: ${auraSword?.multi}`);
}
if (
  (afterAura.temporaryActionTiles ?? []).some(tile =>
    tile.id.startsWith('multiattack:'),
  )
) {
  throw new Error('«Опытный Рубака» создал лишнее действие вместо свойства');
}

console.log('multiattack-smoke: ok');
