import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { HEXSON_DIRS, hexKey } from '../src/lib/hex';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { createWhirlwind, type Whirlwind } from '../src/lib/whirlwinds';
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
    health: 30,
    defenseDice: 0,
    moveStep: 1,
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
const actorBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const centers = base.hexsonCenters;
const center = [...centers]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    HEXSON_DIRS.every(direction =>
      centers.has(hexKey({ q: hex.q + direction.q, r: hex.r + direction.r })),
    ),
  )!;
const underBody = {
  q: center.q + HEXSON_DIRS[0]!.q,
  r: center.r + HEXSON_DIRS[0]!.r,
};

const ranged: ActionTile = {
  id: 'test-ranged',
  name: 'Тестовый выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
};

const makeState = (options: {
  whirlwinds?: Whirlwind[];
  terrain?: Map<string, { type: 'flame'; coverBonus: number }>;
}) => {
  const actor: Unit = {
    ...actorBase,
    position: center,
    size: 'huge',
    orientation: 0,
    deployed: true,
    reserve: false,
    activated: false,
    hp: 30,
    maxHp: 30,
    timeMarkers: 2,
    stateMarkers: [],
    statuses: [],
    attackTiles: [ranged],
    abilities: [],
    keywords: [],
    equipment: [],
  };
  const target: Unit = {
    ...targetBase,
    position: underBody,
    size: 'infantry',
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    activated: false,
    stateMarkers: [],
    statuses: [],
    defensePool: { defense: 0, agility: 0 },
    attackTiles: [],
    abilities: [],
    keywords: [],
    equipment: [],
  };
  return {
    ...base,
    units: base.units.map(unit =>
      unit.id === actor.id
        ? actor
        : unit.id === target.id
          ? target
          : { ...unit, deployed: false, reserve: false },
    ),
    terrain: options.terrain ?? new Map(),
    whirlwinds: options.whirlwinds ?? [],
    ethereal: emptyEtherealState(),
    scenarioMarkers: [],
    setupStage: 'complete' as const,
    phase: 'activation' as const,
    currentPlayer: 'player1' as const,
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  };
};

// Вихрь под следом Огромной, но не под якорем: Реакция запрещена.
store.setState(
  makeState({ whirlwinds: [createWhirlwind(underBody, { domain: 'torgvar' })] }),
);
store.getState().declareReaction(actorBase.id, 'defend');
let state = store.getState();
console.log('reaction whirlwind', state.logs[0]?.text);
if (!state.logs.some(entry => entry.text.includes('миниатюра находится в Эфирном Вихре'))) {
  throw new Error('Реакция Огромной не заблокирована Вихрем под следом');
}

// Опасный ландшафт под следом, но не под якорем: Реакция запрещена.
store.setState(
  makeState({
    terrain: new Map([
      [hexKey(underBody), { type: 'flame' as const, coverBonus: 0 }],
    ]),
  }),
);
store.getState().declareReaction(actorBase.id, 'defend');
state = store.getState();
console.log('reaction hazard', state.logs[0]?.text);
if (!state.logs.some(entry => entry.text.includes('миниатюра на Опасном Ландшафте'))) {
  throw new Error('Реакция Огромной не заблокирована ландшафтом под следом');
}

// Зона Плохой Видимости определяется по всему следу атакующего.
const visibilityVortex = createWhirlwind(underBody, { domain: 'torgvar' });
store.setState({
  ...makeState({ whirlwinds: [visibilityVortex] }),
  activeUnitId: actorBase.id,
  activation: {
    unitId: actorBase.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: ranged.id,
    selectedTargetId: targetBase.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [targetBase.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
});
store.getState().confirmAttack(targetBase.id, { skipReactions: true });
const stage = store.getState().pendingAttackStage;
console.log('poor visibility', stage?.staged.ctx.poorVisibility);
if (!stage?.staged.ctx.poorVisibility) {
  throw new Error('Плохая Видимость не учла Вихрь под следом атакующего');
}

console.log('OK reactions and poor visibility use the whole footprint');
