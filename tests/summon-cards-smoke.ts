import { useGameStore } from '../src/store/gameStore';
import { emptyStats } from '../src/lib/scenarios';
import { hexNeighbors } from '../src/lib/hex';
import type { ActionTile, GodCardInput, Unit } from '../src/types/game';

const store = useGameStore;
const baseUnit = (
  id: string,
  player: 'player1' | 'player2',
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 't',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  hp: 10,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: [],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
  ...extra,
});
const card = (slug: string, name: string, effectText: string): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации Союзной Миниатюры.',
  effectText,
});
const center = () => {
  const state = store.getState();
  return state.grid[3]!;
};
const setup = (units: Unit[], god: GodCardInput) => {
  store.getState().resetGame();
  store.setState({
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: units[0]?.id,
    activation: {
      unitId: units[0]?.id,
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
    },
    terrain: new Map(),
    faithByDomain: {
      player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
      player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    },
    godHand: { player1: [god], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: god,
    resolvingGodCardPlayer: 'player1',
    pendingAttackStage: null,
    pendingStep11: null,
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
  });
};

const originalRandom = Math.random;
try {
  const origin = center();
  const enemyPos = hexNeighbors(origin)[0]!;

  // Древесный Двойник: копия Пехотного [Древесный] с полным запасом Жизней.
  const woodTarget = baseUnit('a', 'player1', {
    position: origin,
    hp: 4,
    maxHp: 9,
    keywords: ['Живой', 'Древесный'],
  });
  setup([woodTarget, baseUnit('b', 'player2', { position: enemyPos })], card('woody_twin', 'Древесный Двойник', 'Призвать копию выбранного Пехотного Союзника [Древесный].'));
  store.getState().playGodCard('a');
  let state = store.getState();
  const twin = state.units.find(unit => unit.summoned?.kind === 'woody_twin');
  if (!twin || twin.hp !== 9 || twin.maxHp !== 9) {
    throw new Error('Древесный Двойник не создан с полным запасом Жизней');
  }
  console.log('woody twin', twin.name, twin.hp);

  // Посадить Семя: Альраун в смежном Гексе, лимит 2.
  const seedTarget = baseUnit('a', 'player1', { position: origin });
  setup([seedTarget, baseUnit('b', 'player2', { position: enemyPos })], card('plant_a_seed', 'Посадить Семя', 'Призвать Альрауна в смежный Гекс от любого Союзника.'));
  store.getState().playGodCard('a');
  state = store.getState();
  const alraune = state.units.find(unit => unit.summoned?.kind === 'alraune');
  if (!alraune) throw new Error('Посадить Семя не призвало Альрауна');
  console.log('alraune', alraune.name, alraune.position);

  // Марш Смерти: до трёх Возвратившихся Мод.1 вокруг союзника.
  const marchTarget = baseUnit('a', 'player1', { position: origin });
  setup([marchTarget, baseUnit('b', 'player2', { position: enemyPos })], card('death_march', 'Марш Смерти', 'Призыв трех Миниатюр Возвратившийся Мод.1 в смежные Гексы от Союзника.'));
  store.getState().playGodCard('a');
  state = store.getState();
  const untoten = state.units.filter(unit => unit.summoned?.kind === 'untoten');
  if (untoten.length !== 3) {
    throw new Error(`Марш Смерти призвал ${untoten.length} вместо 3`);
  }
  console.log('death march', untoten.length);

  // Голодный Близнец: копия Брумгара с Голодом атакует и исчезает.
  const hungry = baseUnit('a', 'player1', {
    position: origin,
    keywords: ['Живой', 'Брумгар'],
    statuses: ['hunger'],
    attackTiles: [
      {
        id: 'hungry-test',
        name: 'Удар',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 3,
        damage: 3,
        pool: { attack: 3, agility: 0, mastery: 0 },
      } as ActionTile,
    ],
  });
  const victim = baseUnit('b', 'player2', {
    position: enemyPos,
    defensePool: { defense: 0, agility: 0 },
  });
  setup([hungry, victim], card('hungry_twin', 'Голодный Близнец', 'Выберите Союзника [Брумгар], имеющего статус Голод.'));
  Math.random = () => 0;
  store.getState().playGodCard('a');
  Math.random = originalRandom;
  state = store.getState();
  if (state.units.some(unit => unit.summoned?.kind === 'hungry_twin')) {
    throw new Error('Голодный Близнец остался на поле');
  }
  if (!state.logs.some(entry => entry.text.includes('Голодный Близнец исчез'))) {
    throw new Error('Голодный Близнец не завершил действие');
  }
  const wounded = state.units.find(unit => unit.id === 'b')!;
  console.log('hungry twin victim hp', wounded.hp);
} finally {
  Math.random = originalRandom;
}
console.log('OK summon cards');
