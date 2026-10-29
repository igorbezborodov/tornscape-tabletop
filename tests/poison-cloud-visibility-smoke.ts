import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexsonNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const centers = base.hexsonCenters;
const allCenters = [...centers].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const cloudCenter = allCenters.find(
  hex => hexsonNeighbors(hex).filter(next => centers.has(hexKey(next))).length >= 5,
)!;
const neighbors = hexsonNeighbors(cloudCenter).filter(next =>
  centers.has(hexKey(next)),
);
const ranged: ActionTile = {
  id: 'poison-visibility-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 3, mastery: 0, agility: 0 },
};
const makeUnit = (
  source: Unit,
  name: string,
  player: 'player1' | 'player2',
  position: { q: number; r: number },
  attackTiles: ActionTile[],
): Unit => ({
  ...source,
  id: `poison-visibility-${name}`,
  name,
  player,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  keywords: [],
  abilities: [],
  defensePool: { defense: 0, agility: 0 },
  defenseBonus: 0,
  attackTiles,
  timeMarkers: 2,
  activated: false,
});

const run = (
  label: string,
  attackerPosition: { q: number; r: number },
  targetPosition: { q: number; r: number },
) => {
  const attacker = makeUnit(attackerBase, `Атакующий ${label}`, 'player1', attackerPosition, [ranged]);
  const target = makeUnit(targetBase, `Цель ${label}`, 'player2', targetPosition, []);
  store.setState(current => ({
    ...current,
    units: [attacker, target],
    terrain: new Map(),
    whirlwinds: [],
    smokeCharges: [],
    poisonClouds: [
      {
        id: 'poison-visibility-cloud',
        position: cloudCenter,
        level: 1,
        owner: 'player1',
        createdTurn: 1,
      },
    ],
    scenarioMarkers: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      selectedTargetId: null,
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
    },
    selectionStack: [],
    pendingAttack: null,
    pendingAttackStage: null,
    ethereal: emptyEtherealState(),
    logs: [],
    matchFinished: false,
  }));

  store.getState().selectAction(ranged.id);
  const selectState = store.getState();
  if (!selectState.activation?.targetIds.includes(target.id)) {
    throw new Error(`${label}: цель не попала в список доступных`);
  }
  store.getState().confirmAttack(target.id, { skipReactions: true });
  const stage = store.getState().pendingAttackStage;
  if (!stage) {
    throw new Error(`${label}: атака не перешла к броску`);
  }
  return stage.ctx.poorVisibility;
};

// Цель за облаком: облако не является укрытием.
const behind = run('за облаком', neighbors[0]!, neighbors[3]!);
if (behind) {
  throw new Error('Облако между стрелком и целью ошибочно дало Плохую Видимость');
}

// Стрелок в облаке: цель видна, но успехи атаки перебрасываются.
const shooterInside = run('стрелок в облаке', cloudCenter, neighbors[0]!);
if (!shooterInside) {
  throw new Error('Стрелок в Ядовитом облаке не получил Плохую Видимость');
}

// Цель в облаке: цель всё равно выбирается, успехи атаки перебрасываются.
const targetInside = run('цель в облаке', neighbors[0]!, cloudCenter);
if (!targetInside) {
  throw new Error('Цель в Ядовитом облаке не получила Плохую Видимость');
}

console.log('OK: Ядовитое облако — только Плохая Видимость, не Укрытие');
