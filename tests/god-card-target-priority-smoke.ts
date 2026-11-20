/**
 * Ожидающая цель Карта Бога приоритетнее выбора Гекса/цели самой Активации.
 * Иначе окно карты скрыто, а выбранное Действие заблокировано окном — бот
 * перебирает недоступные Гексы и зависает.
 */
import { promptFor } from '../src/agent/prompts';
import { makeSelectionRequest } from '../src/lib/selection';
import { useGameStore } from '../src/store/gameStore';
import type {
  GodCardInput,
  RosterUnitInput,
} from '../src/types/game';

const attackTile = {
  id: 'test-attack',
  name: 'Удар',
  kind: 'meleeAttack' as const,
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical' as const,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [attackTile],
  points: 50,
});

const armorCard: GodCardInput = {
  slug: 'strengthen_the_armor',
  name: 'Укрепить Доспех',
  faithCost: 1,
  domains: ['torgvar'],
  tags: [],
  conditionText: 'В начале Активации.',
  effectText: 'Выберите союзную миниатюру: её Защита повышается до конца Хода.',
};

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-leader', 'player1')],
    [unit('p2-leader', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none', godCards: { player1: [armorCard], player2: [] } },
  );
const base = useGameStore.getState();
const ally = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    timeMarkers: 3,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: ally.id,
  activation: {
    unitId: ally.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'step',
    reachable: [],
    targetIds: [enemy.id],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: ally.position,
    startOrientation: 0,
  } as never,
  selectionStack: [
    makeSelectionRequest({
      kind: 'hex',
      title: 'Шаг: проложите маршрут по Гексам',
      options: [{ id: '0,0', label: '0,0' }],
      payload: { purpose: 'moveDestination', unitId: ally.id },
    }),
  ],
  godReactionWindow: null,
  godStack: [],
  pendingGodCard: armorCard,
  pendingGodCardPlayer: 'player1',
  godPriority: 'player1',
  resolvingGodCardPlayer: null,
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);

const prompt = promptFor(useGameStore.getState());
if (prompt?.kind !== 'godCard') {
  throw new Error(
    `Выбор Гекса перекрыл ожидающую Карту Бога: получено окно ${prompt?.kind}`,
  );
}
if (!/выберите цель/i.test(prompt.title)) {
  throw new Error('Окно Карты Бога не предлагает выбор цели');
}

console.log('OK: цель Карты Бога приоритетнее выбора Гекса Активации');
