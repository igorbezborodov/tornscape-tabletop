import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors, hexsonNeighbors, hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { TerrainData, Unit } from '../src/types/game';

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
const [actorBase, partnerBase] = base.units.filter(unit => unit.player === 'player1');
const enemyBase = base.units.find(unit => unit.player === 'player2');
if (!actorBase || !partnerBase || !enemyBase) throw new Error('Нужны три миниатюры');
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const partnerHex = hexNeighbors(center)[0]!;
const centerHexson = hexsonOf(center, base.hexsonCenters);

const clean = (unit: Unit, position: typeof center): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 15,
  maxHp: 15,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  attackTiles: [],
  equipment: [],
});
const actor = clean(actorBase, center);
const partner = {
  ...clean(partnerBase, partnerHex),
  name: 'Абгорр',
};

const setBase = (units: Unit[], terrain = new Map<string, TerrainData>()) => {
  store.setState({
    units: base.units.map(unit => {
      const found = units.find(item => item.id === unit.id);
      if (found) return found;
      return { ...unit, deployed: false, reserve: false, hp: 1 };
    }),
    terrain,
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: actor.id,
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
      startPosition: center,
    },
    ethereal: emptyEtherealState(),
    selectionStack: [],
    pendingActionRoll: null,
    pendingFaithAction: null,
    pendingFaithChoices: [],
    pendingSealFaith: null,
    pendingAttack: null,
    pendingAttackStage: null,
    pendingStep11: null,
    pendingSurface: null,
    pendingWhirlwindDomain: null,
    logs: [],
    matchFinished: false,
  });
};

// Портальный камень: выбор союзника, а не первый подходящий.
const portalActor: Unit = {
  ...actor,
  equipment: [
    {
      slug: 'portal_stone',
      name: 'Портальный камень',
      points: 3,
      discarded: false,
    },
  ],
};
setBase([portalActor, partner]);
store.getState().discardEquipment(portalActor.id, 'portal_stone');
let state = store.getState();
let request = state.selectionStack.at(-1);
console.log('portal choice', request?.title, request?.options.length);
if (request?.payload?.purpose !== 'equipmentChoice' || request.options.length !== 1) {
  throw new Error('Портальный камень не предложил выбор союзника');
}
store.getState().chooseEquipmentChoice(partner.id);
state = store.getState();
const portalActorAfter = state.units.find(unit => unit.id === portalActor.id)!;
const partnerAfter = state.units.find(unit => unit.id === partner.id)!;
console.log('portal swapped', portalActorAfter.position, partnerAfter.position);
if (
  hexKey(portalActorAfter.position) !== hexKey(partnerHex) ||
  hexKey(partnerAfter.position) !== hexKey(center)
) {
  throw new Error('Портальный камень не поменял местами выбранных');
}
if (!portalActorAfter.equipment?.[0]?.discarded) {
  throw new Error('Портальный камень не сброшен');
}

// Кулон Эфирного Стасиса: выбор Вихря, а не ближайшего.
const stasisActor: Unit = {
  ...actor,
  equipment: [
    {
      slug: 'stasis_pendant',
      name: 'Кулон Эфирного Стасиса',
      points: 2,
      discarded: false,
    },
  ],
};
const secondCenter = hexsonNeighbors(centerHexson)[0]!;
const whirlwinds = [
  {
    id: 'ww-a',
    position: centerHexson,
    etherCrystals: 3,
    allegiance: null,
    domain: null,
    orientation: 0,
  },
  {
    id: 'ww-b',
    position: secondCenter,
    etherCrystals: 4,
    allegiance: null,
    domain: null,
    orientation: 1,
  },
];
setBase([stasisActor]);
store.setState({ whirlwinds });
store.getState().discardEquipment(stasisActor.id, 'stasis_pendant');
state = store.getState();
request = state.selectionStack.at(-1);
console.log('stasis choice', request?.options.length);
if (request?.payload?.purpose !== 'equipmentChoice' || request.options.length !== 2) {
  throw new Error('Кулон Стасиса не предложил выбор Вихря');
}
store.getState().chooseEquipmentChoice('ww-b');
state = store.getState();
const stasisActorAfter = state.units.find(unit => unit.id === stasisActor.id)!;
console.log(
  'stasis selected',
  state.whirlwinds.map(whirlwind => [whirlwind.id, whirlwind.skipNextMove]),
);
if (state.whirlwinds.find(whirlwind => whirlwind.id === 'ww-b')?.skipNextMove !== true) {
  throw new Error('Кулон Стасиса не заморозил выбранный Вихрь');
}
if (state.whirlwinds.find(whirlwind => whirlwind.id === 'ww-a')?.skipNextMove) {
  throw new Error('Кулон Стасиса заморозил не тот Вихрь');
}
if (!stasisActorAfter.equipment?.[0]?.discarded) {
  throw new Error('Кулон Стасиса не сброшен');
}

// Кулон Дикой Силы: выбор Объёмного Ландшафта.
const wildActor: Unit = {
  ...actor,
  equipment: [
    {
      slug: 'wild_force_pendant',
      name: 'Кулон Дикой Силы',
      points: 3,
      discarded: false,
    },
  ],
};
const coverKeys = [...base.hexsonCenters]
  .filter(key => key !== hexKey(centerHexson))
  .slice(0, 2);
const coverTerrain = new Map<string, TerrainData>(
  coverKeys.map(key => [key, { type: 'ruins', coverBonus: 0 }]),
);
setBase([wildActor], coverTerrain);
store.getState().discardEquipment(wildActor.id, 'wild_force_pendant');
state = store.getState();
request = state.selectionStack.at(-1);
console.log('wild force choice', request?.options.map(option => option.label));
if (request?.payload?.purpose !== 'equipmentChoice' || request.options.length !== 2) {
  throw new Error('Кулон Дикой Силы не предложил выбор ландшафта');
}
const chosenCover = request.options[1]!.id;
store.getState().chooseEquipmentChoice(chosenCover);
state = store.getState();
const wildActorAfter = state.units.find(unit => unit.id === wildActor.id)!;
console.log('wild force removed', state.terrain.has(chosenCover));
if (state.terrain.has(chosenCover)) {
  throw new Error('Кулон Дикой Силы не уничтожил выбранный ландшафт');
}
if (!wildActorAfter.equipment?.[0]?.discarded) {
  throw new Error('Кулон Дикой Силы не сброшен');
}

console.log('OK equipment choices');
