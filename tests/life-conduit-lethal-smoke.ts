/**
 * «Проводник Жизни» не срабатывает, если Жизни миниатюры уже снизились до
 * нуля: смертельный урон нельзя перенести союзнику.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = useGameStore.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.filter(unit => unit.player === 'player2')[0]!;
const allyBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const attackerHex = hexNeighbors(center)[0]!;
const allyHex = hexNeighbors(center)[1]!;
const sword: ActionTile = {
  id: 'lethal-life-conduit-attack',
  name: 'Смертельная атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 3,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const clean = (
  unit: Unit,
  position: typeof center,
  abilities: Unit['abilities'] = [],
  hp = 20,
): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  flankReady: false,
  hp,
  maxHp: 20,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities,
  faithDomains: [],
  attackTiles: [],
  equipment: [],
});
const attacker = { ...clean(attackerBase, attackerHex), attackTiles: [sword] };
const target = clean(
  targetBase,
  center,
  [{ name: 'ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ 1', text: '' }],
  1,
);
const ally = clean(allyBase, allyHex, [
  { name: 'ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ 0', text: '' },
]);
useGameStore.setState({
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : unit.id === ally.id
          ? ally
          : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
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
    selectedActionId: sword.id,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    selectedTargetId: target.id,
    targetConfirmed: true,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attackerHex,
  },
  ethereal: emptyEtherealState(),
  pendingActionRoll: null,
  pendingFaithAction: null,
  pendingFaithChoices: [],
  pendingSealFaith: null,
  pendingPotion: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingSurface: null,
  pendingWhirlwindDomain: null,
  pendingLifeConduit: null,
  pendingLifeConduitQueue: [],
  pendingExternalDamage: null,
  pendingExternalDamageQueue: [],
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

const originalRandom = Math.random;
Math.random = () => 0;
try {
  useGameStore.getState().confirmAttack(target.id, { skipReactions: true });
  for (let guard = 0; guard < 20; guard += 1) {
    const state = useGameStore.getState();
    if (!state.pendingAttackStage) break;
    useGameStore.getState().continueAttack(true);
  }
} finally {
  Math.random = originalRandom;
}

const state = useGameStore.getState();
const targetAfter = state.units.find(unit => unit.id === target.id)!;
if (!targetAfter.dead) {
  throw new Error('Цель не погибла от смертельного урона');
}
if (state.pendingLifeConduit) {
  throw new Error('Проводник Жизни сработал после смертельного урона');
}

console.log('life-conduit-lethal-smoke: ok');
