/**
 * «Наступление»: после ближней атаки атакующий занимает Гекс цели,
 * выталкивая её и не получая от неё Свободных Атак.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = tag;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const same = (a: HexCoord, b: HexCoord) => hexKey(a) === hexKey(b);
const bare = (unit: Unit, position: HexCoord): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
  orientation: 0,
});
const tile: ActionTile = {
  id: 'advance-strike',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const attacker = bare(attackerBase, center);
attacker.abilities = [{ name: 'НАСТУПЛЕНИЕ - УРОВЕНЬ 1', text: '' }];
attacker.attackTiles = [tile];
const target = bare(targetBase, targetHex);
store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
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
    selectedActionId: tile.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  defenseChoice: 'defend',
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
});
Math.random = () => 0;
const beforeAttack = store.getState();
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
// Правила 1.13: «Наступление» — «может переместиться», выбор за игроком.
const advanceChoice = store.getState().pendingAbilityChoice;
if (advanceChoice?.id !== 'advance') {
  throw new Error('Наступление не предложило выбор');
}
if (!advanceChoice.options.some(option => option.id === 'stay')) {
  throw new Error('У Наступления нет варианта остаться на месте');
}
store.getState().resolveAbilityChoice('advance');
const after = store.getState();
const attackerAfter = after.units.find(unit => unit.id === attacker.id)!;
const targetAfter = after.units.find(unit => unit.id === target.id)!;
if (!same(attackerAfter.position, targetHex)) {
  throw new Error(
    `Атакующий не занял Гекс цели: ${hexKey(attackerAfter.position)} vs ${hexKey(targetHex)}`,
  );
}
if (same(targetAfter.position, targetHex) && !targetAfter.dead) {
  throw new Error('Цель не была вытолкнута из своего Гекса');
}
if (!after.logs.some(entry => entry.text.includes('Наступление'))) {
  throw new Error('Нет записи о Наступлении');
}

// Отказ от Наступления оставляет атакующего на месте.
store.setState(beforeAttack);
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
if (store.getState().pendingAbilityChoice?.id !== 'advance') {
  throw new Error('Повторная атака не предложила Наступление');
}
store.getState().resolveAbilityChoice('stay');
const stayed = store.getState();
const attackerStayed = stayed.units.find(unit => unit.id === attacker.id)!;
if (!same(attackerStayed.position, center)) {
  throw new Error('При отказе от Наступления атакующий сместился');
}
console.log('OK advance ability');
