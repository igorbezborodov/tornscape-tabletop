/**
 * После выбора Приверженности «Исследовать» должно продолжиться той же
 * плиткой действия, а не литеральным id «investigate» (у карточных
 * миниатюр id другой).
 */
import { createWhirlwind } from '../src/lib/whirlwinds';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});
const investigate: ActionTile = {
  id: 'card-investigate',
  name: 'ИССЛЕДОВАТЬ',
  kind: 'investigate',
  timeCost: 1,
  range: 1,
  pool: { attack: 1, mastery: 0, agility: 0 },
};

useGameStore.getState().startGameWithRosters(
  [unit('investigator', 'player1')],
  [unit('enemy', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const actor = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q: q!, r: r! };
  })
  .find(hex => hexKey(hex) === '0,0') ?? base.grid[0]!;
const whirlwind = createWhirlwind(center, { domain: 'life' });

useGameStore.setState({
  ...base,
  terrain: new Map(),
  whirlwinds: [whirlwind],
  units: base.units.map(item =>
    item.id === actor.id
      ? {
          ...item,
          deployed: true,
          reserve: false,
          position: center,
          hp: 5,
          maxHp: 5,
          timeMarkers: 2,
          attackTiles: [investigate],
          faithDomains: ['life', 'death'],
          stateMarkers: [],
          statuses: [],
        }
      : item.id === enemy.id
        ? { ...item, deployed: true, reserve: false, position: base.grid[0]! }
        : item,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: actor.id,
  investigateWhirlwindId: whirlwind.id,
  activation: {
    unitId: actor.id,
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
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  whirlwindDomainOverride: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
} as never);

useGameStore.getState().selectAction(investigate.id);
let after = useGameStore.getState();
if (!after.pendingWhirlwindDomain) {
  throw new Error('Не открылся выбор Приверженности для Исследования');
}
if (after.pendingWhirlwindDomain.investigateActionId !== investigate.id) {
  throw new Error('Выбор Приверженности не запомнил плитку Исследования');
}
after.chooseWhirlwindDomain('life');
after = useGameStore.getState();
if (after.pendingWhirlwindDomain) {
  throw new Error('Выбор Приверженности не закрылся');
}
if (after.pendingActionRoll?.actionId !== investigate.id) {
  throw new Error(
    `Бросок Исследования не продолжился: ${after.pendingActionRoll?.actionId ?? 'нет'}`,
  );
}
if (
  after.logs.some(entry =>
    /Действие «investigate» недоступно/.test(entry.text),
  )
) {
  throw new Error('После выбора домена снова использован неверный id investigate');
}

console.log('OK: выбор Приверженности продолжает карточное ИССЛЕДОВАТЬ');
