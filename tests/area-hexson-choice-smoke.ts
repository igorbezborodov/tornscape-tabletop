/**
 * «Атака по Площади» по цели, занимающей несколько Гексонов: атакующий
 * выбирает, в каком Гексоне срабатывает зона.
 */
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexesOfHexson, hexsonOf } from '../src/lib/hex';
import { footprintAt, unitFootprint } from '../src/lib/footprint';
import { secondaryTargetCandidates, useGameStore } from '../src/store/gameStore';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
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
const secondBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const thirdBase = base.units.filter(unit => unit.player === 'player2')[2]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const same = (a: HexCoord, b: HexCoord) => hexKey(a) === hexKey(b);
const tile: ActionTile = {
  id: 'area-choice-shot',
  name: 'Залп по площади',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 1 },
  area: 'area',
};
const bare = (unit: Unit, position: HexCoord, size: Unit['size']): Unit => ({
  ...unit,
  position,
  size,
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
const targetBaseUnit = bare(targetBase, center, 'largeInfantry');
const placement = base.grid
  .flatMap(anchor =>
    Array.from({ length: 6 }, (_, orientation) => ({
      anchor,
      orientation,
      footprint: footprintAt(
        targetBaseUnit,
        anchor,
        base.hexsonCenters,
        orientation,
      ),
    })),
  )
  .find(
    candidate =>
      candidate.footprint.hexsons.length === 2 &&
      candidate.footprint.hexes.every(hex =>
        base.grid.some(cell => hexKey(cell) === hexKey(hex)),
      ),
  );
if (!placement) {
  throw new Error('Не найдено место для Крупной Пехоты на двух Гексонах');
}
const target = bare(targetBase, placement.anchor, 'largeInfantry');
target.orientation = placement.orientation;
const targetFootprint = placement.footprint;
const [firstHexson, secondHexson] = targetFootprint.hexsons;
const targetHexKeys = new Set(targetFootprint.hexes.map(hexKey));
const freeHexIn = (hexson: HexCoord) =>
  hexesOfHexson(hexson).find(
    hex =>
      base.grid.some(cell => hexKey(cell) === hexKey(hex)) &&
      !targetHexKeys.has(hexKey(hex)) &&
      !base.terrain.has(hexKey(hex)),
  )!;
const second = bare(secondBase, freeHexIn(firstHexson), 'infantry');
const third = bare(thirdBase, freeHexIn(secondHexson), 'infantry');
const attackerHex = base.grid.find(
  hex =>
    hexDistance(hex, target.position) <= 4 &&
    hexDistance(hex, target.position) > 0 &&
    !targetHexKeys.has(hexKey(hex)) &&
    !same(hex, second.position) &&
    !same(hex, third.position) &&
    !base.terrain.has(hexKey(hex)),
)!;
const attacker = bare(attackerBase, attackerHex, 'infantry');
attacker.attackTiles = [tile];
store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === second.id) return second;
    if (unit.id === third.id) return third;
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
    selectedTargetId: null,
    targetConfirmed: false,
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
store.getState().selectAttackTarget(target.id);
let state = store.getState();
const activation = state.activation!;
if (!activation.areaHexson || activation.areaHexsonConfirmed !== false) {
  throw new Error('Для цели на двух Гексонах не открыт выбор Гексона');
}
const defaultCandidates = secondaryTargetCandidates(
  state,
  state.units.find(unit => unit.id === attacker.id)!,
  state.units.find(unit => unit.id === target.id)!,
  tile,
).area.map(unit => unit.id);
if (defaultCandidates.length === 0) {
  throw new Error('В выбранном по умолчанию Гексоне нет вторичной цели');
}
const otherHexson = targetFootprint.hexsons.find(
  hexson => !same(hexson, activation.areaHexson!),
)!;
store.getState().selectAreaAttackHexson(otherHexson);
state = store.getState();
if (state.activation?.areaHexsonConfirmed !== true) {
  throw new Error('Выбор Гексона не подтвердился');
}
const chosenCandidates = secondaryTargetCandidates(
  state,
  state.units.find(unit => unit.id === attacker.id)!,
  state.units.find(unit => unit.id === target.id)!,
  tile,
).area.map(unit => unit.id);
if (!chosenCandidates.includes(second.id) && !chosenCandidates.includes(third.id)) {
  throw new Error('Цель в выбранном Гексоне не попала в Атаку по Площади');
}
// В первом Гексоне союзник, во втором — противник.
store.setState({ activation, units: state.units.map(u =>
  u.id === second.id ? { ...u, player: 'player1' as const } : u) });
state = store.getState();
const prompt = promptFor(state);
if (prompt?.kind !== 'attackConfirm') throw new Error('Потеряно окно атаки по площади');
const commands = legalCommandsFor(state, prompt.player);
if (commands.length !== 2 || commands.some(c => c.type !== 'confirmAttack' || !c.areaHexson)) {
  throw new Error('Бот должен выбрать один из двух Гексонов до подтверждения');
}
const choice = createHeuristicPolicy(42, undefined, 'hard', 'balanced')({
  state, observation: observationFor(state, prompt.player), prompt, commands,
})?.command;
if (choice?.type !== 'confirmAttack' || !choice.areaHexson || !same(choice.areaHexson, secondHexson)) {
  throw new Error('Бот задел союзника при наличии безопасного варианта');
}
if (!applyAgentCommand(choice) || !store.getState().activation?.targetConfirmed ||
    !store.getState().activation?.areaHexsonConfirmed) throw new Error('Цель или площадь не подтверждена');
const follow = legalCommandsFor(store.getState(), prompt.player);
if (follow.length !== 1 || follow[0]?.type !== 'confirmAttack' || follow[0].areaHexson ||
    !applyAgentCommand(follow[0]) || promptFor(store.getState())?.id === prompt.id) {
  throw new Error('Подтверждение зациклилось без выбора Гексона площади');
}
console.log('OK area hexson choice');
