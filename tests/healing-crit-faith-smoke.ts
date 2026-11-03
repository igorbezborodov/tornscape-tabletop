/**
 * Лечебный бросок Действия: критический успех даёт Маркер Веры домена
 * лечащей миниатюры, как и любой другой бросок Действия.
 */
import { useGameStore } from '../src/store/gameStore';
import type { DieResult, RosterUnitInput } from '../src/types/game';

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

const die = (id: string, face: DieResult['face']): DieResult => ({
  id,
  type: 'attack',
  face,
});

useGameStore.getState().startGameWithRosters(
  [unit('heal-a'), unit('heal-b')],
  [unit('heal-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const healers = base.units.filter(entry => entry.player === 'player1');
const healer = healers[0]!;
const target = healers[1]!;
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: healer.id,
  activation: {
    unitId: healer.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'test-heal',
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
  units: base.units.map(entry =>
    entry.id === healer.id
      ? {
          ...entry,
          deployed: true,
          position: { q: 0, r: 0 },
          hp: 10,
          maxHp: 10,
          domain: 'rouna',
          faithDomains: ['rouna'],
        }
      : entry.id === target.id
        ? {
            ...entry,
            deployed: true,
            position: { q: 1, r: 0 },
            hp: 5,
            maxHp: 10,
          }
        : entry,
  ),
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 0 },
  pendingActionRoll: {
    unitId: healer.id,
    actionId: 'test-heal',
    dice: [die('heal-crit', 'critical'), die('heal-blank', 'blank')],
    resolution: {
      kind: 'specialHeal',
      targetId: target.id,
      tileName: 'Тестовое лечение',
      timeCost: 1,
    },
  },
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

useGameStore.getState().continueActionRoll();
const after = useGameStore.getState();
const healed = after.units.find(entry => entry.id === target.id)!;
if (healed.hp !== 6) {
  throw new Error(`Крит не вылечил 1 Жизнь: ${healed.hp}/10`);
}
if (
  after.faithByDomain.player1.rouna !== 1 ||
  after.faithMarkers.player1 !== 1
) {
  throw new Error(
    `За крит лечения не начислена Вера Жизни: ${JSON.stringify({
      faith: after.faithByDomain.player1.rouna,
      markers: after.faithMarkers.player1,
    })}`,
  );
}
console.log('healing-crit-faith-smoke: ok');
