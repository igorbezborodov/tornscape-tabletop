/**
 * «Мародер» и трансформация: после убийства в Ближнем Бою контролирующий
 * игрок бросает Кубик Атаки. Успех оставляет Маркер с новой Миниатюрой,
 * провал передаёт его Мародеру.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, ScenarioMarker, Unit } from '../src/types/game';

const store = useGameStore;
const sword: ActionTile = {
  id: 'marauder-transform-strike',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 10,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-unit`,
    slug: `${tag}-unit`,
    name: `Миниатюра ${tag}`,
    points: 80,
    quantity: 1,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  flankReady: false,
  hp: 1,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  faithDomains: [],
  attackTiles: [],
  equipment: [],
});

const run = (marauderRoll: number): {
  carrierId: string | null;
  killerId: string;
  transformed?: Unit;
  log: string;
} => {
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
  const base = store.getState();
  const attackerBase = base.units.find(unit => unit.player === 'player1')!;
  const targetBase = base.units.find(unit => unit.player === 'player2')!;
  const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
  const attackerHex = hexNeighbors(center)[0]!;
  const attacker = {
    ...clean(attackerBase, attackerHex),
    abilities: [{ name: 'МАРОДЕР', text: 'Берёт маркер убитого в ближнем бою.' }],
    attackTiles: [sword],
  };
  const target = {
    ...clean(targetBase, center),
    defensePool: { defense: 0, agility: 0 },
    abilities: [
      {
        name: 'ТРАНСФОРМАЦИЯ: КЕЛЛАНТРА, ЯРОСТЬ ЛЕСА',
        text: '',
      },
    ],
  };
  const marker: ScenarioMarker = {
    id: 'marauder-transform-marker',
    kind: 'portable',
    position: center,
    owner: 'player2',
    carrierUnitId: target.id,
  };
  store.setState({
    units: base.units.map(unit => {
      if (unit.id === attacker.id) return attacker;
      if (unit.id === target.id) return target;
      return { ...unit, deployed: false, reserve: false, hp: 1 };
    }),
    scenarioMarkers: [marker],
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
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  const originalRandom = Math.random;
  let calls = 0;
  Math.random = () => {
    calls += 1;
    return calls <= 3 ? 0 : marauderRoll;
  };
  try {
    store.getState().confirmAttack(target.id, { skipReactions: true });
    for (let guard = 0; guard < 20; guard += 1) {
      if (!store.getState().pendingAttackStage) break;
      store.getState().continueAttack(true);
    }
    store.getState().finishStep11?.();
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  return {
    carrierId:
      state.scenarioMarkers.find(item => item.id === marker.id)?.carrierUnitId ??
      null,
    killerId: attacker.id,
    transformed: state.units.find(unit => unit.transformed),
    log: state.logs.find(entry => entry.text.includes('Мародер'))?.text ?? '',
  };
};

const success = run(0);
if (!success.transformed) throw new Error('Цель не трансформировалась');
if (success.carrierId !== success.transformed.id) {
  throw new Error('При успехе Маркер не остался с новой Миниатюрой');
}

const failure = run(1);
if (!failure.transformed) throw new Error('Цель не трансформировалась (провал)');
if (failure.carrierId !== failure.killerId) {
  throw new Error('При провале Маркер не перешёл к Мародеру');
}

console.log('OK: Мародер и трансформация разыгрываются по правилам');
