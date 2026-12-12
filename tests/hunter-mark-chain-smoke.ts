/**
 * «Метка Охотника»: отмеченная цель, добитая уроном по цепи, тоже даёт
 * награду выбравшему её Охотнику.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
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
const hunterBase = base.units.find(unit => unit.player === 'player1')!;
const primaryBase = base.units.filter(unit => unit.player === 'player2')[0]!;
const markedBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const attackerHex = hexNeighbors(center)[0]!;
const markedHex = hexNeighbors(center)[1]!;

const chainTile: ActionTile = {
  id: 'hunter-mark-chain',
  name: 'Цепная атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 6, agility: 0, mastery: 0 },
  chain: 'small',
};

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  abilities: [],
  keywords: [],
  faithDomains: ['rouna'],
  attackTiles: [],
  defensePool: { defense: 0, agility: 0 },
});

const hunter: Unit = {
  ...clean(hunterBase, attackerHex),
  name: "На'атли Дикая Охотница",
  abilities: [
    {
      name: 'МЕТКА ОХОТНИКА',
      text: 'После расстановки выберите вражескую Миниатюру (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 2 зелёный ромб.',
    },
  ],
  hunterMarkTargetId: markedBase.id,
  hunterMarkClaimed: false,
  attackTiles: [chainTile],
};
const primary: Unit = {
  ...clean(primaryBase, center),
  name: 'Первичная цель',
  points: 20,
};
const marked: Unit = {
  ...clean(markedBase, markedHex),
  name: 'Отмеченная цель',
  points: 20,
  hp: 1,
  maxHp: 1,
};

store.setState({
  units: base.units.map(unit =>
    unit.id === hunter.id
      ? hunter
      : unit.id === primary.id
        ? primary
        : unit.id === marked.id
          ? marked
          : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: hunter.id,
  activation: {
    unitId: hunter.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: chainTile.id,
    reachable: [],
    targetIds: [primary.id],
    hazardsTriggered: [],
    selectedTargetId: primary.id,
    targetConfirmed: true,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attackerHex,
  },
  pendingAttackStage: null,
  pendingCounterPlan: null,
  pendingStep11: null,
  pendingLifeConduit: null,
  pendingLifeConduitQueue: [],
  pendingDeathConduit: null,
  pendingDeathConduitQueue: [],
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

const faithBefore = store.getState().faithMarkers.player1;
const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().confirmAttack(primary.id, { skipReactions: true });
  for (let guard = 0; guard < 40; guard += 1) {
    const choice = store.getState().pendingAbilityChoice;
    if (choice?.id === 'chainTarget') {
      // Охотник и отмеченная фигура стоят рядом с первой целью.
      const id = choice.options.some(option => option.id === marked.id) ? marked.id : primary.id;
      if (!choice.options.some(option => option.id === id)) throw new Error('Нет нужного звена цепи');
      store.getState().resolveAbilityChoice(id);
      continue;
    }
    if (!store.getState().pendingAttackStage) break;
    store.getState().continueAttack(true);
  }
} finally {
  Math.random = originalRandom;
}

const after = store.getState();
const markedAfter = after.units.find(unit => unit.id === marked.id)!;
const hunterAfter = after.units.find(unit => unit.id === hunter.id)!;
if (markedAfter.hp > 0 || !markedAfter.dead) {
  throw new Error('Отмеченная цель не была добита уроном по цепи');
}
if (!hunterAfter.hunterMarkClaimed) {
  throw new Error('«Метка Охотника» не отметила награду за добивание по цепи');
}
if (
  !after.logs.some(entry =>
    entry.text.includes('«Метка Охотника»') &&
    entry.text.includes('2 Маркера Веры «Роуна»'),
  )
) {
  throw new Error('За добивание по цепи не начислена награда «Метки Охотника»');
}
if (after.faithMarkers.player1 <= faithBefore) {
  throw new Error('Вера Жизни за награду не увеличилась');
}

console.log('hunter-mark-chain-smoke: ok');
