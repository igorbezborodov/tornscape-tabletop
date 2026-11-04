/**
 * Котёл автоматически выставляется рядом с Брумгаром, а не в первый
 * попавшийся свободный Гекс Зоны Расстановки.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
} from '../src/lib/rosterRules';
import { AgentRunner } from '../src/agent/runner';
import { useGameStore } from '../src/store/gameStore';
import { unitDistance } from '../src/lib/footprint';
import type { RosterSelection } from '../src/lib/rosterRules';

const selection = (tag: string, withBoiler: boolean): RosterSelection => {
  const s = createEmptySelection(300);
  s.units.push({
    unitId: `${tag}-brugmar`,
    slug: `${tag}-brugmar`,
    name: `Брумгар ${tag}`,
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
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
    keywords: ['Брумгар'],
  });
  if (withBoiler) {
    s.units.push({
      unitId: `${tag}-boiler`,
      slug: 'boiler_soup',
      name: 'Котёл с Супом',
      points: 3,
      limit: 1,
      weight: 1,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-boiler`,
      health: 1,
      defenseDice: 0,
      moveStep: null,
      size: 'infantry',
      keywords: ['Предмет', 'Брумгар'],
      abilities: [
        {
          name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ',
          text: 'Не активируется.',
        },
        {
          name: 'ПИЩА БРУМГАРОВ - КОТЕЛ С СУПОМ',
          text: 'Союзники с Ключевым Словом Брумгар получают Действие.',
        },
      ],
    });
  }
  s.heroName = `Лидер ${tag}`;
  return s;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(selection('p1', true)),
  expandUnitsForBattle(selection('p2', false)),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const hero = base.units.find(
  unit => unit.player === 'player1' && !unit.isItem,
)!;
const boiler = base.units.find(unit => unit.isItem)!;
if (!boiler) throw new Error('Котёл не попал в армию');
const zones = base.deploymentZones.map((entry, index) => ({
  ...entry,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const zone = zones.find(entry => entry.player === 'player1');
if (!zone) throw new Error('Нет Зоны Расстановки');

// Ставим Брумгара в центр своей зоны расстановки вручную.
const center = zone.hexsons[0]!;
store.setState({
  ...base,
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  units: base.units.map(unit =>
    unit.id === hero.id
      ? { ...unit, position: center, deployed: true, reserve: false }
      : { ...unit, deployed: false, reserve: false },
  ),
  deploymentZones: zones,
  selectionStack: [],
});
store.getState().finishDeployment();
const after = store.getState();
const placed = after.units.find(unit => unit.id === boiler.id)!;
if (!placed.deployed) throw new Error('Котёл не выставлен автоматически');
if (unitDistance(placed, after.units.find(unit => unit.id === hero.id)!, after.hexsonCenters) > 1) {
  throw new Error(
    `Котёл выставлен не рядом с Брумгаром: ${unitDistance(placed, after.units.find(unit => unit.id === hero.id)!, after.hexsonCenters)}`,
  );
}

// Реальный цикл бота: после авторазмещения раненый Брумгар должен подобрать
// котёл и использовать его, а не проигнорировать.
const enemy = after.units.find(unit => unit.player === 'player2')!;
const enemyHex = after.grid[after.grid.length - 1]!;
store.setState({
  ...after,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: after.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    timeMarkers: 2,
    hp: unit.id === hero.id ? 4 : unit.hp,
    position: unit.id === enemy.id ? enemyHex : unit.position,
  })),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
  pendingTakeItem: null,
  pendingRampageCancel: null,
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(hero.id);
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 7 },
    player2: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 8 },
  },
  maxSteps: 120,
});
for (let step = 0; step < 80; step += 1) {
  const state = store.getState();
  if (
    (state.activation?.usage.actionIds ?? []).some(id =>
      id.startsWith('item-boiler:soup:'),
    )
  ) {
    break;
  }
  if (!runner.step()) break;
}
const finalState = store.getState();
if (
  !finalState.logs.some(entry =>
    /Опустошить котёл|эффект пищи|Котёл с Супом/i.test(entry.text),
  ) &&
  !(finalState.activation?.usage.actionIds ?? []).some(id =>
    id.startsWith('item-boiler:soup:'),
  )
) {
  throw new Error('Бот не подобрал и не использовал автоматически выставленный котёл');
}

console.log('OK: котёл автоматически ставится рядом с Брумгаром и используется ботом');
