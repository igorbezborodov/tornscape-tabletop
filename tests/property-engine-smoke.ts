import { parseUnitProperties } from '../src/lib/effects';
import { flightLevel, regenerationLevel } from '../src/lib/abilities';
import { useGameStore } from '../src/store/gameStore';
import { emptyStats } from '../src/lib/scenarios';
import type { GodCardInput, Unit } from '../src/types/game';

const props = parseUnitProperties([
  'Проводник Смерти - Уровень 1',
  'Проводник Жизни - Уровень 2',
  'Регенерация - Уровень 1',
  'Полет - Уровень 2',
  'Любимец Богов',
  'Доспех Молнии',
]);
console.log('parsed properties', props);
if (
  props.deathConduitLevel !== 1 ||
  props.lifeConduitLevel !== 2 ||
  props.regenerationLevel !== 1 ||
  props.flightLevel !== 2 ||
  !props.godCardTargetImmune ||
  !props.chainImmuneElectric
) {
  throw new Error('Пассивные свойства разобраны неверно');
}

const abilityUnit = {
  keywords: [],
  abilities: [
    { name: 'ПОЛЁТ - УРОВЕНЬ 2', text: '' },
    { name: 'РЕГЕНЕРАЦИЯ - УРОВЕНЬ 1', text: '' },
  ],
  flightLevel: 0,
} as unknown as Unit;
if (flightLevel(abilityUnit) !== 2 || regenerationLevel(abilityUnit) !== 1) {
  throw new Error('Полёт/Регенерация не читаются через общий движок');
}

const unit = (id: string, player: 'player1' | 'player2', extra: Partial<Unit> = {}): Unit => ({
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
const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
};
const target = unit('b', 'player2', {
  abilities: [{ name: 'Любимец Богов', text: 'Не может быть целью Карт Богов оппонента.' }],
});
const store = useGameStore;
store.getState().resetGame();
store.setState({
  units: [unit('a', 'player1'), target],
  phase: 'activation',
  setupStage: 'complete',
  currentPlayer: 'player1',
  activeUnitId: 'a',
  activation: {
    unitId: 'a',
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
  } as never,
  faithByDomain: {
    player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
  },
  godHand: { player1: [lightning], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  pendingGodCard: lightning,
  resolvingGodCardPlayer: 'player1',
  selectionStack: [],
  logs: [],
  stats: { player1: emptyStats(), player2: emptyStats() },
});
store.getState().playGodCard('b');
const state = store.getState();
if (!state.logs.some(entry => entry.text.includes('Любимец Богов'))) {
  throw new Error('Любимец Богов не заблокировал цель Карты Бога');
}
if (state.units.find(entry => entry.id === 'b')?.hp !== 10) {
  throw new Error('Цель с Любимцем Богов получила эффект Карты Бога');
}
console.log('OK property engine');
