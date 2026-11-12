/**
 * Сценарий 17 «Эфирная Одержимость»: Первая Цель, выбор Второй Цели и
 * превращение павшей Второй Цели в Эфирную Нежить.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { ExternalDamageWindow, Unit } from '../src/types/game';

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
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'etherPossession', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const first = p1[0]!;
const second = p1[1]!;
const enemy = p2[0]!;
const hexes = base.grid.filter(hex => !base.terrain.get(`${hex.q},${hex.r}`));
const positions = [hexes[0]!, ...hexes.slice(1, 5)];
const deployed = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: unit.id === first.id ? 1 : 5,
  maxHp: unit.id === first.id ? 1 : 5,
  dead: false,
  scenarioRole: undefined,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
});
store.setState({
  units: base.units.map(unit => {
    if (unit.id === first.id) return deployed(unit, positions[0]!);
    if (unit.id === second.id) return deployed(unit, positions[1]!);
    if (unit.id === enemy.id) return deployed(unit, positions[2]!);
    return { ...unit, deployed: false, reserve: false, hp: 5, dead: false };
  }),
  whirlwinds: [],
  scenarioMarkers: [],
  ethereal: {
    ...base.ethereal,
    deck: [],
    unreturned: [],
    draws: [],
    context: null,
  },
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingExternalDamage: null,
  pendingExternalDamageQueue: [],
  matchFinished: false,
});
store.getState().beginEtherealDraw(
  {
    unitId: first.id,
    player: 'player1',
    whirlwindId: 'test-whirlwind',
    source: 'researchSuccess',
  },
  'neutral',
);
let state = store.getState();
const firstAfterInteraction = state.units.find(unit => unit.id === first.id)!;
if (firstAfterInteraction.scenarioRole !== 'firstTarget') {
  throw new Error('Первое взаимодействие с Вихрем не назначило Первую Цель');
}
if (!state.stats.player1.firstTargetAssigned) {
  throw new Error('Первая Цель не отмечена в статистике');
}
const damage = (target: Unit, amount = 999): ExternalDamageWindow => ({
  sourceName: 'Тест',
  targetId: target.id,
  targetName: target.name,
  amount,
  attackDice: [],
  defenseDice: [],
  kind: 'fixed',
});
store.setState({ pendingExternalDamage: damage(first) });
store.getState().resolveExternalDamage(null);
state = store.getState();
const allyAfterFirst = state.units.find(unit => unit.id === second.id)!;
if (allyAfterFirst.scenarioRole !== 'secondTarget') {
  throw new Error('После гибели Первой Цели не назначена Вторая Цель');
}
if (state.stats.player2.firstTargetKills !== 1) {
  throw new Error('Гибель Первой Цели не засчитана оппоненту');
}
store.setState({ pendingExternalDamage: damage(allyAfterFirst) });
store.getState().resolveExternalDamage(null);
state = store.getState();
if (state.stats.player2.secondTargetKills !== 1) {
  throw new Error('Гибель Второй Цели не засчитана оппоненту');
}
const undead = state.scenarioMarkers.find(marker => marker.kind === 'undead');
if (!undead) throw new Error('Вторая Цель не превратилась в Эфирную Нежить');
if (undead.transformedFrom !== 'player1') {
  throw new Error('У Эфирной Нежити неверный источник превращения');
}
if (undead.hp !== 20 || undead.defense !== 2) {
  throw new Error('У Эфирной Нежити неверные параметры');
}
if (
  state.stats.player2.firstTargetKills !== 1 ||
  state.stats.player2.secondTargetKills !== 1
) {
  throw new Error('Статистика сценария 17 неполная');
}
if (state.logs.some(entry => entry.text.includes('превращается в Эфирную Нежить')) === false) {
  throw new Error('Нет записи о превращении Второй Цели');
}
console.log('OK ether possession');
