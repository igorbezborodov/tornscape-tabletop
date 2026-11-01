import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  hexKey,
  hexesOfHexson,
  hexsonDistance,
  hexsonNeighbors,
  hexsonOf,
} from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Боец ${tag}-${index}`, points: 100,
      limit: 2, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
      cardBackImageUrl: null, requires: [], quantity: 2, optionId: `o-${tag}-${index}`,
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const [allyNear, allyOther] = p1;
const [enemyNear, enemyFar] = p2;
const rift = { slug: 'rift', name: 'Разлом', faithCost: 0, domains: [], tags: [] };
const decay = { slug: 'decay', name: 'Тлен', faithCost: 0, domains: [], tags: [] };
const setCardState = (card: typeof rift) =>
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: allyOther.id,
    activation: {
      unitId: allyOther.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
      selectedTargetId: null, counterOptions: [], pendingCounters: [],
      startPosition: allyOther.position,
    },
    units: base.units.map(unit => ({ ...unit, deployed: true, reserve: false })),
    godHand: { player1: [card], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 20, otraaks: 20, rouna: 20, noktiis: 20 },
      player2: { torgvar: 20, otraaks: 20, rouna: 20, noktiis: 20 },
    },
    faithMarkers: { player1: 20, player2: 20 },
    pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
    selectionStack: [], logs: [], matchFinished: false,
  });

setCardState(rift);
store.getState().prepareGodCard('rift');
store.getState().playGodCard();
let state = store.getState();
const request = state.selectionStack[state.selectionStack.length - 1];
if (!request || request.payload?.purpose !== 'godHex') {
  throw new Error('Разлом не открыл выбор элемента ландшафта');
}
const gridKeys = new Set(state.grid.map(hexKey));
let coverOption: string | null = null;
let coverCenter: { q: number; r: number } | null = null;
let nearCell: { q: number; r: number } | null = null;
for (const option of request.options) {
  const [q, r] = option.id.split(',').map(Number);
  const cell = { q, r };
  const center = hexsonOf(cell, state.hexsonCenters);
  const centerKey = hexKey(center);
  const element = hexesOfHexson(center).filter(
    hex => state.terrain.get(hexKey(hex)) !== undefined,
  );
  if (element.length === 0) continue;
  const adjacent = hexsonNeighbors(center).find(candidate => {
    const neighborKey = hexKey(candidate);
    if (neighborKey === centerKey) return false;
    return hexesOfHexson(candidate).some(
      hex =>
        gridKeys.has(hexKey(hex)) &&
        !state.terrain.has(hexKey(hex)),
    ) &&
      !state.terrain.has(hexKey(candidate));
  });
  if (!adjacent) continue;
  const plain = hexesOfHexson(adjacent).find(
    hex => gridKeys.has(hexKey(hex)) && !state.terrain.has(hexKey(hex)),
  );
  if (!plain) continue;
  coverOption = option.id;
  coverCenter = center;
  nearCell = plain;
  break;
}
if (!coverOption || !coverCenter || !nearCell) {
  throw new Error('Не найден Объёмный Ландшафт с соседним равнинным Гексом');
}
const farCenter = Array.from(state.hexsonCenters)
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(
    center =>
      hexsonDistance(center, coverCenter!) >= 3 &&
      hexesOfHexson(center).some(
        hex => gridKeys.has(hexKey(hex)) && !state.terrain.has(hexKey(hex)),
      ),
  );
if (!farCenter) throw new Error('Не найден дальний Гексон для проверки урона');
const farCell = hexesOfHexson(farCenter).find(
  hex => gridKeys.has(hexKey(hex)) && !state.terrain.has(hexKey(hex)),
)!;
store.setState({
  units: state.units.map(unit => {
    if (unit.id === enemyNear.id || unit.id === allyNear.id) {
      return { ...unit, position: nearCell! };
    }
    if (unit.id === enemyFar.id) {
      return { ...unit, position: farCell };
    }
    return unit;
  }),
});
const hpBefore = new Map(store.getState().units.map(unit => [unit.id, unit.hp]));
const coverCells = hexesOfHexson(coverCenter).filter(
  hex => store.getState().terrain.has(hexKey(hex)),
);
store.getState().chooseGodHex({ q: Number(coverOption.split(',')[0]), r: Number(coverOption.split(',')[1]) });
state = store.getState();
if (coverCells.some(hex => state.terrain.has(hexKey(hex)))) {
  throw new Error('Разлом уничтожил не весь элемент ландшафта');
}
for (const id of [enemyNear.id, allyNear.id]) {
  const unit = state.units.find(item => item.id === id)!;
  if (unit.hp !== (hpBefore.get(id) ?? 0) - 1) {
    throw new Error(`Разлом не нанёс 1 урон цели в пределах 1 Гексона (${unit.name})`);
  }
}
const far = state.units.find(unit => unit.id === enemyFar.id)!;
if (far.hp !== hpBefore.get(far.id)) {
  throw new Error('Разлом нанёс урон миниатюре дальше 1 Гексона');
}

const remainingCover = Array.from(state.terrain.entries()).find(
  ([, terrain]) => terrain.type === 'ruins' || terrain.type === 'etherCrystals',
);
if (!remainingCover) throw new Error('Для проверки «Тлена» не осталось ландшафта');
const decayHex = remainingCover[0];
const [decayQ, decayR] = decayHex.split(',').map(Number);
const decayCenter = hexsonOf({ q: decayQ, r: decayR }, state.hexsonCenters);
const decayCells = hexesOfHexson(decayCenter).filter(
  hex => state.terrain.has(hexKey(hex)),
);
setCardState(decay);
store.getState().prepareGodCard('decay');
store.getState().playGodCard();
state = store.getState();
const decayRequest = state.selectionStack[state.selectionStack.length - 1];
if (!decayRequest || decayRequest.payload?.purpose !== 'godHex') {
  throw new Error('Тлен не открыл выбор элемента ландшафта');
}
const hpBeforeDecay = new Map(state.units.map(unit => [unit.id, unit.hp]));
store.getState().chooseGodHex({ q: decayQ, r: decayR });
state = store.getState();
if (decayCells.some(hex => state.terrain.has(hexKey(hex)))) {
  throw new Error('Тлен уничтожил не весь элемент ландшафта');
}
for (const unit of state.units) {
  if (unit.hp !== hpBeforeDecay.get(unit.id)) {
    throw new Error('Тлен нанёс урон, хотя не должен');
  }
}

const testWhirlwindTarget = (card: typeof rift, expectedDamage: number) => {
  setCardState(card);
  store.getState().prepareGodCard(card.slug);
  store.getState().playGodCard();
  let current = store.getState();
  const request = current.selectionStack[current.selectionStack.length - 1];
  if (!request || request.payload?.purpose !== 'godHex') {
    throw new Error(`${card.name} не открыл выбор элемента ландшафта`);
  }
  const whirlwind = current.whirlwinds.find(item =>
    request.options.some(option => option.id === `whirlwind:${item.id}`),
  );
  if (!whirlwind) {
    throw new Error(`${card.name} не предложил Эфирный Вихрь целью`);
  }
  const targetOption = request.options.find(
    option => option.id === `whirlwind:${whirlwind.id}`,
  );
  if (!targetOption?.label.includes('Эфирный Вихрь')) {
    throw new Error('Цель Эфирного Вихря не подписана');
  }
  const currentGrid = new Set(current.grid.map(hexKey));
  const nearCells = hexesOfHexson(whirlwind.position).filter(hex =>
    currentGrid.has(hexKey(hex)),
  );
  if (nearCells.length < 2) throw new Error('Недостаточно гексов рядом с Вихрем');
  const clickCell =
    nearCells.find(hex => hexKey(hex) !== hexKey(whirlwind.position)) ??
    whirlwind.position;
  const farCenter = Array.from(current.hexsonCenters)
    .map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    })
    .find(
      center =>
        hexsonDistance(center, whirlwind.position) >= 3 &&
        hexesOfHexson(center).some(hex => currentGrid.has(hexKey(hex))),
    );
  if (!farCenter) throw new Error('Не найден дальний Гексон для проверки урона по Вихрю');
  const farCell = hexesOfHexson(farCenter).find(hex => currentGrid.has(hexKey(hex)))!;
  store.setState({
    units: current.units.map(unit => {
      if (unit.id === enemyNear.id) return { ...unit, position: nearCells[0] };
      if (unit.id === allyNear.id) return { ...unit, position: nearCells[1] };
      if (unit.id === enemyFar.id) return { ...unit, position: farCell };
      return unit;
    }),
  });
  current = store.getState();
  const hpBeforeTarget = new Map(current.units.map(unit => [unit.id, unit.hp]));
  const removedBefore = {
    player1: current.stats.player1.whirlwindsRemoved,
    player2: current.stats.player2.whirlwindsRemoved,
  };
  store.getState().chooseGodHex(clickCell, whirlwind.id);
  const after = store.getState();
  if (after.whirlwinds.some(item => item.id === whirlwind.id)) {
    throw new Error(`${card.name} не уничтожил Эфирный Вихрь`);
  }
  if (!after.logs.some(entry => entry.text.includes('Эфирный Вихрь') && entry.text.includes('уничтожен'))) {
    throw new Error(`${card.name} не записал уничтожение Эфирного Вихря`);
  }
  for (const id of [enemyNear.id, allyNear.id]) {
    const unit = after.units.find(item => item.id === id)!;
    const expected = (hpBeforeTarget.get(id) ?? 0) - expectedDamage;
    if (unit.hp !== expected) {
      throw new Error(
        `${card.name}: неверный урон по цели рядом с Вихрем (${unit.name}: ${unit.hp} вместо ${expected})`,
      );
    }
  }
  const farUnit = after.units.find(item => item.id === enemyFar.id)!;
  if (farUnit.hp !== hpBeforeTarget.get(farUnit.id)) {
    throw new Error(`${card.name}: нанесён урон миниатюре дальше 1 Гексона от Вихря`);
  }
  if (
    after.stats.player1.whirlwindsRemoved !== removedBefore.player1 ||
    after.stats.player2.whirlwindsRemoved !== removedBefore.player2
  ) {
    throw new Error(
      `${card.name}: уничтоженный эффектом Вихрь засчитан как убранный`,
    );
  }
};

if (store.getState().whirlwinds.length < 2) {
  throw new Error('Для проверки уничтожения Вихрей нужно минимум два Вихря');
}
testWhirlwindTarget(rift, 1);
testWhirlwindTarget(decay, 0);

console.log('OK landscape elements');
