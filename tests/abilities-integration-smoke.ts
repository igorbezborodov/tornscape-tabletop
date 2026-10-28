import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { emptyEtherealState, makeEtherealDraw } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { hexesOfHexson, hexsonNeighbors } from '../src/lib/hex';

const build = (tag: string) => {
  const s = createEmptySelection(300);
  for (let i = 0; i < 3; i += 1) {
    s.units.push({
      unitId: `${tag}-${i}`,
      slug: `${tag}-${i}`,
      name: `${tag}-${i}`,
      points: 50,
      limit: 1,
      weight: i,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `option-${tag}-${i}`,
    });
  }
  s.heroName = `Лидер ${tag}`;
  return s;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const zone = base.deploymentZones[0]!;
const zonePlayer = 'player1' as const;
const zoneWithPlayer = base.deploymentZones.map((item, index) => ({
  ...item,
  player: index === 0 ? zonePlayer : 'player2',
}));
const neighbor = hexsonNeighbors(zone.hexsons[0])[0]!;
const outsideHex = hexesOfHexson(neighbor).find(hex => !zone.hexsons.some(center => {
  const [q, r] = [center.q, center.r];
  return q === hex.q && r === hex.r;
}))!;
const farHex = hexesOfHexson(neighbor)[0]!;

const avangardUnit = {
  ...unit,
  abilities: [{ name: 'АВАНГАРД - УРОВЕНЬ 1', text: '' }],
  deployed: false,
  reserve: false,
};
store.setState({
  setupStage: 'deployment',
  deployingPlayer: zonePlayer,
  deploymentZones: zoneWithPlayer,
  terrain: new Map(),
  whirlwinds: [],
  selectionStack: [],
  units: base.units.map(item =>
    item.id === unit.id ? avangardUnit : { ...item, deployed: true, reserve: false },
  ),
});
if (!store.getState().deployUnit(unit.id, farHex)) {
  throw new Error('Авангард не позволил выставиться за пределами Зоны');
}
const placed = store.getState().units.find(item => item.id === unit.id)!;
if (!placed.deployed) throw new Error('Авангард не выставил миниатюру');

// Видения Эфира: замена первой карты.
const visionsUnit = {
  ...unit,
  abilities: [{ name: 'ВИДЕНИЯ ЭФИРА', text: '' }],
  visionsEtherTurn: undefined,
};
store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: zonePlayer,
  activeUnitId: unit.id,
  activation: {
    unitId: unit.id,
    owner: zonePlayer,
    controller: zonePlayer,
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    whirlwindHits: [],
    whirlwindStabilized: [],
  },
  units: base.units.map(item => (item.id === unit.id ? visionsUnit : item)),
  ethereal: {
    ...emptyEtherealState(),
    deck: ['air_circulation'],
    unreturned: ['maze'],
    draws: [makeEtherealDraw('maze', 'positive')],
    context: {
      unitId: unit.id,
      player: zonePlayer,
      whirlwindId: base.whirlwinds[0]!.id,
      whirlwindPosition: base.whirlwinds[0]!.position,
      source: 'researchSuccess',
      domain: 'torgvar',
      activeUnitId: unit.id,
    },
    resolving: true,
  },
  selectionStack: [],
});
store.getState().resolveNextEthereal();
let state = store.getState();
let request = [...state.selectionStack].reverse().find(item => item.payload?.purpose === 'ethereal');
if (!request || request.payload?.stage !== 'visions') {
  throw new Error('Видения Эфира не предложили замену');
}
state.chooseEtherealOption('replace');
state = store.getState();
if (state.ethereal.draws[0]?.card !== 'air_circulation') {
  throw new Error(`Видения Эфира не заменили карту: ${state.ethereal.draws[0]?.card}`);
}
if (state.units.find(item => item.id === unit.id)?.visionsEtherTurn !== state.turn) {
  throw new Error('Видения Эфира не отметили использование за Ход');
}

// Сопротивление Вихрям: успешный белый кубик отменяет негативный эффект.
const resistantUnit = {
  ...unit,
  abilities: [{ name: 'СОПРОТИВЛЕНИЕ ВИХРЯМ - УРОВЕНЬ 1', text: '' }],
  hp: 8,
  maxHp: 8,
  deployed: true,
  reserve: false,
  dead: false,
};
store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: zonePlayer,
  activeUnitId: unit.id,
  units: base.units.map(item => (item.id === unit.id ? resistantUnit : item)),
  ethereal: {
    ...emptyEtherealState(),
    deck: [],
    unreturned: ['air_circulation'],
    draws: [makeEtherealDraw('air_circulation', 'negative')],
    context: {
      unitId: unit.id,
      player: zonePlayer,
      whirlwindId: base.whirlwinds[0]!.id,
      whirlwindPosition: base.whirlwinds[0]!.position,
      source: 'researchSuccess',
      domain: 'torgvar',
      activeUnitId: unit.id,
    },
    resolving: true,
  },
  selectionStack: [],
});
const originalRandom = Math.random;
Math.random = () => 0;
store.getState().resolveNextEthereal();
state = store.getState();
Math.random = originalRandom;
if (state.units.find(item => item.id === unit.id)?.hp !== 8) {
  throw new Error('Сопротивление Вихрям не отменило негативный эффект');
}

console.log('OK: Авангард, Видения Эфира и Сопротивление Вихрям работают');
