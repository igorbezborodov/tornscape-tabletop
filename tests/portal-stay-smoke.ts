/**
 * «Портал»: исследователь может отказаться от перемещения и остаться
 * в текущем Гексе.
 */
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [unit('portal-unit')],
  [unit('portal-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const actor = base.units.find(entry => entry.player === 'player1')!;
const position = actor.position;
const top = base.whirlwinds[0];
if (!top) throw new Error('Для теста нужен Вихрь');
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  units: base.units.map(entry =>
    entry.id === actor.id
      ? { ...entry, deployed: true, reserve: false }
      : entry,
  ),
  ethereal: {
    ...emptyEtherealState(),
    context: {
      unitId: actor.id,
      player: 'player1',
      whirlwindId: top.id,
      source: 'researchSuccess',
    },
    draws: [{ id: 'portal-draw', card: 'portal', side: 'positive' }],
    resolving: true,
  },
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
useGameStore.getState().openSelection({
  kind: 'hex',
  title: 'Портал',
  required: true,
  options: [{ id: 'stay', label: 'Оставить на месте' }],
  payload: {
    purpose: 'ethereal',
    stage: 'portalMove',
    drawId: 'portal-draw',
    unitId: actor.id,
    whirlwindId: top.id,
    provokeFreeAttacks: true,
    player: 'player1',
  },
});
useGameStore.getState().chooseEtherealOption('stay');
const after = useGameStore.getState();
const moved = after.units.find(entry => entry.id === actor.id)!;
if (hexKey(moved.position) !== hexKey(position)) {
  throw new Error('«Портал» переместил миниатюру при выборе «Оставить на месте»');
}
if (!after.logs.some(entry => entry.text.includes('остаётся на месте'))) {
  throw new Error('В журнале нет отказа от перемещения');
}
console.log('portal-stay-smoke: ok');
