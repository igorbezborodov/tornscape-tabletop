import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexNeighbors, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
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

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.filter(unit => unit.player === 'player2')[0]!;
const allyBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const attackerHex = hexNeighbors(center)[0]!;
const allyHex = hexNeighbors(center)[1]!;
const sword: ActionTile = {
  id: 'death-conduit-test-attack',
  name: 'Тестовая атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const clean = (unit: Unit, position: typeof center, playerAbilities: Unit['abilities'] = []): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  flankReady: false,
  hp: 20,
  maxHp: 20,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: playerAbilities,
  faithDomains: [],
  attackTiles: [],
  equipment: [],
});
const attacker = { ...clean(attackerBase, attackerHex), attackTiles: [sword] };
const target = clean(targetBase, center, [
  { name: 'ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ 1', text: '' },
]);
const ally = clean(allyBase, allyHex, [
  { name: 'ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ 0', text: '' },
]);
store.setState({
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
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().confirmAttack(target.id, { skipReactions: true });
  for (let guard = 0; guard < 20; guard += 1) {
    const state = store.getState();
    if (!state.pendingAttackStage) break;
    store.getState().continueAttack(true);
  }
} finally {
  Math.random = originalRandom;
}

const state = store.getState();
const targetAfter = state.units.find(unit => unit.id === target.id)!;
const allyAfter = state.units.find(unit => unit.id === ally.id)!;
console.log('life pending', state.pendingLifeConduit, targetAfter.hp, allyAfter.hp);
if (!state.pendingLifeConduit) {
  throw new Error('Проводник Жизни не предложил передачу');
}
store.getState().resolveLifeConduit(`${ally.id}:1`);
const after = store.getState();
const sourceAfter = after.units.find(unit => unit.id === target.id)!;
const transferred = after.units.find(unit => unit.id === ally.id)!;
console.log('life result', sourceAfter.hp, transferred.hp, after.logs[0]?.text);
if (sourceAfter.hp <= targetAfter.hp || transferred.hp >= allyAfter.hp) {
  throw new Error('Проводник Жизни не передал Жизнь');
}

// Полученное лечение тоже можно передать союзнику.
store.setState({
  units: after.units.map(unit => {
    if (unit.id === target.id) {
      return {
        ...unit,
        hp: 15,
        maxHp: 20,
        equipment: [
          {
            slug: 'healing_potion',
            name: 'Зелье Исцеления Ран',
            points: 2,
            discarded: false,
          },
        ],
      };
    }
    if (unit.id === ally.id) {
      return { ...unit, hp: 15, maxHp: 20 };
    }
    return unit;
  }),
  pendingLifeConduit: null,
  pendingPotion: null,
  selectionStack: [],
});
store.getState().discardEquipment(target.id, 'healing_potion');
store.getState().confirmPotionUse();
const healedState = store.getState();
console.log('heal pending', healedState.pendingLifeConduit);
if (healedState.pendingLifeConduit?.kind !== 'gain') {
  throw new Error('Проводник Жизни не предложил передачу лечения');
}
store.getState().resolveLifeConduit(`${ally.id}:1`);
const healedAfter = store.getState();
const healedSource = healedAfter.units.find(unit => unit.id === target.id)!;
const healedAlly = healedAfter.units.find(unit => unit.id === ally.id)!;
console.log('heal transfer', healedSource.hp, healedAlly.hp);
if (healedSource.hp !== 16 || healedAlly.hp !== 16) {
  throw new Error('Проводник Жизни не передал полученное лечение');
}

console.log('OK life conduit');
