/**
 * «Атака по Региону»: зона — три попарно смежных Гекса (Гекс первичной
 * цели и два соседних), а не всё в радиусе двух Гексонов. После выбора
 * цели атакующий вращает регион, подтверждает его, и только затем может
 * подтвердить атаку; бот получает для этого отдельное окно.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors, hexsonOf } from '../src/lib/hex';
import { regionAttackHexesForOrientation, regionAttackOrientation, regionAttackOrientations, stepRegionOrientation } from '../src/lib/footprint';
import { secondaryTargetCandidates, useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок', 'Гвардеец'].forEach((name, index) => {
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
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const secondaryBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const farBase = base.units.filter(unit => unit.player === 'player2')[2]!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const same = (a: HexCoord, b: HexCoord) => hexKey(a) === hexKey(b);
const onGrid = (hex: HexCoord) =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex));
const free = (hex: HexCoord) =>
  !same(hex, center) && !same(hex, targetHex) && onGrid(hex);

const bare = (unit: Unit, position: HexCoord): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
  orientation: 0,
});

const attacker = bare(attackerBase, center);
const target = bare(targetBase, targetHex);
const centersSet = base.hexsonCenters;
// Правила 1.13: все три Гекса Региона должны лежать внутри одного Гексона.
const validOrientations = regionAttackOrientations(target, centersSet);
const autoOrientation = regionAttackOrientation(target, attacker, centersSet);
const autoRegion = regionAttackHexesForOrientation(
  target,
  autoOrientation,
  centersSet,
);
for (const orientation of validOrientations) {
  const region = regionAttackHexesForOrientation(target, orientation, centersSet);
  if (region.length !== 3) {
    throw new Error(
      `Зона региона должна состоять из 3 Гексов, получено ${region.length}`,
    );
  }
  if (!region.some(hex => same(hex, targetHex))) {
    throw new Error('Зона региона не включает Гекс первичной цели');
  }
  const regionHexsons = new Set(
    region.map(hex => hexKey(hexsonOf(hex, centersSet))),
  );
  if (regionHexsons.size !== 1) {
    throw new Error('Все три Гекса региона должны лежать в одном Гексоне');
  }
  for (const hex of region) {
    const adjacent = hexNeighbors(targetHex).some(neighbor =>
      same(neighbor, hex),
    );
    if (!same(hex, targetHex) && !adjacent) {
      throw new Error(`Гекс ${hexKey(hex)} не смежен с целью`);
    }
  }
  for (let first = 0; first < region.length; first += 1) {
    for (let second = first + 1; second < region.length; second += 1) {
      if (hexDistance(region[first]!, region[second]!) !== 1) {
        throw new Error('Три Гекса региона должны быть попарно смежны');
      }
    }
  }
}

// Берём соседний с целью Гекс, который не входит в регион по умолчанию:
// после поворота вторичная цель должна попасть в зону, а до него — нет.
const autoRegionKeys = new Set(autoRegion.map(hexKey));
let secondaryHex: HexCoord | null = null;
let chosenOrientation: number | null = null;
for (const hex of hexNeighbors(targetHex)) {
  if (!free(hex) || autoRegionKeys.has(hexKey(hex))) continue;
  for (const orientation of validOrientations) {
    if (orientation === autoOrientation) continue;
    if (
      regionAttackHexesForOrientation(target, orientation, centersSet).some(candidate =>
        same(candidate, hex),
      )
    ) {
      secondaryHex = hex;
      chosenOrientation = orientation;
      break;
    }
  }
  if (secondaryHex !== null) break;
}
if (secondaryHex === null || chosenOrientation === null) {
  throw new Error('Не найден соседний Гекс вне региона по умолчанию');
}
const chosenRegion = regionAttackHexesForOrientation(
  target,
  chosenOrientation,
  centersSet,
);
const farHex = base.grid.find(hex => {
  if (!free(hex)) return false;
  if (hexDistance(hex, targetHex) !== 2) return false;
  return !chosenRegion.some(candidate => same(candidate, hex));
});
if (!farHex) {
  throw new Error('На поле нет цели за пределами региона');
}

const regionTile: ActionTile = {
  id: 'region-shot',
  name: 'Залп по региону',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 1 },
  area: 'region',
};

const secondary = bare(secondaryBase, secondaryHex);
const far = bare(farBase, farHex);
attacker.attackTiles = [regionTile];

store.setState({
  units: base.units.map(unit => {
    if (unit.id === attacker.id) return attacker;
    if (unit.id === target.id) return target;
    if (unit.id === secondary.id) return secondary;
    if (unit.id === far.id) return far;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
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
    selectedActionId: regionTile.id,
    selectedTargetId: null,
    targetConfirmed: false,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  defenseChoice: 'defend',
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
});

// После выбора цели регион подсвечивается в ориентации по умолчанию.
store.getState().selectAttackTarget(target.id);
let selectedState = store.getState();
if (selectedState.activation?.regionOrientation !== autoOrientation) {
  throw new Error('Регион не получил ориентацию по умолчанию');
}
if (selectedState.activation?.regionConfirmed !== false) {
  throw new Error('Регион не должен быть подтверждён автоматически');
}
const regionPrompt = promptFor(selectedState);
if (regionPrompt?.kind !== 'regionAttack') {
  throw new Error(
    `Бот не получил окно региона, получено «${regionPrompt?.kind ?? 'нет'}»`,
  );
}
const regionCommands = legalCommandsFor(selectedState, 'player1');
if (!regionCommands.some(command => command.type === 'rotateRegionAttack')) {
  throw new Error('Боту недоступен поворот региона');
}
if (!regionCommands.some(command => command.type === 'confirmRegionAttack')) {
  throw new Error('Боту недоступно подтверждение региона');
}
const heuristic = createHeuristicPolicy(7);
const botDecision = heuristic({
  state: selectedState,
  observation: observationFor(selectedState, 'player1'),
  prompt: regionPrompt,
  commands: regionCommands,
});
if (botDecision?.command.type !== 'rotateRegionAttack') {
  throw new Error(
    `Бот не повернул регион: ${JSON.stringify(botDecision?.command)}`,
  );
}
const botRegion = regionAttackHexesForOrientation(
  target,
  botDecision.command.orientation,
  centersSet,
);
if (!botRegion.some(hex => same(hex, secondaryHex!))) {
  throw new Error(
    `Бот выбрал ориентацию без вторичной цели: ${botDecision.command.orientation}`,
  );
}

const defaultCandidates = secondaryTargetCandidates(
  selectedState,
  attacker,
  target,
  regionTile,
).area;
const defaultCandidateIds = defaultCandidates.map(unit => unit.id);
if (defaultCandidateIds.includes(secondary.id)) {
  throw new Error('Цель вне региона по умолчанию попала в него до поворота');
}

// Атаку нельзя подтвердить, пока не выбран регион.
store.getState().confirmAttack(target.id);
selectedState = store.getState();
if (selectedState.activation?.targetConfirmed) {
  throw new Error('Цель подтвердилась до выбора региона');
}
if (selectedState.pendingAttackStage || selectedState.pendingAttack) {
  throw new Error('Атака началась до подтверждения региона');
}
if (
  !selectedState.logs.some(entry =>
    entry.text.includes('Сначала выберите и подтвердите регион'),
  )
) {
  throw new Error('Нет предупреждения о необходимости подтвердить регион');
}

store.getState().rotateRegionAttack(1);
selectedState = store.getState();
if (
  selectedState.activation?.regionOrientation !==
  stepRegionOrientation(target, autoOrientation, 1, centersSet)
) {
  throw new Error('Кнопка поворота не изменила ориентацию региона');
}
applyAgentCommand({
  type: 'rotateRegionAttack',
  orientation: chosenOrientation,
});
selectedState = store.getState();
if (selectedState.activation?.regionOrientation !== chosenOrientation) {
  throw new Error('Точная ориентация региона не установилась');
}

// Предпросмотр и бот используют выбранную ориентацию.
const candidates = secondaryTargetCandidates(
  selectedState,
  attacker,
  target,
  regionTile,
).area;
const candidateIds = candidates.map(unit => unit.id);
if (!candidateIds.includes(secondary.id)) {
  throw new Error('Вторичная цель в выбранном регионе не попала в кандидаты');
}
if (candidateIds.includes(far.id)) {
  throw new Error('Цель за пределами региона попала в зону');
}

store.getState().confirmRegionAttack();
selectedState = store.getState();
if (!selectedState.activation?.regionConfirmed) {
  throw new Error('Регион не подтвердился');
}
if (promptFor(selectedState)?.kind !== 'attackConfirm') {
  throw new Error('После подтверждения региона бот не перешёл к атаке');
}

Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const areaWindow = store.getState().pendingAreaTargets;
const windowIds = areaWindow.map(item => item.targetId);
if (!windowIds.includes(secondary.id)) {
  throw new Error('Вторичная цель в зоне региона не получила окно защиты');
}
if (windowIds.includes(far.id)) {
  throw new Error('Цель за пределами трёх Гексов получила окно защиты');
}
for (
  let guard = 0;
  guard < 10 && store.getState().pendingAreaTargets.length > 0;
  guard += 1
) {
  store.getState().confirmAreaTarget();
}
const state = store.getState();
const targetAfter = state.units.find(unit => unit.id === target.id)!;
const secondaryAfter = state.units.find(unit => unit.id === secondary.id)!;
const farAfter = state.units.find(unit => unit.id === far.id)!;
if (targetAfter.hp >= 20) throw new Error('Первичная цель не получила урон');
if (secondaryAfter.hp >= 20) {
  throw new Error('Цель в зоне региона не получила урон');
}
if (farAfter.hp !== 20) {
  throw new Error('Цель вне зоны региона получила урон');
}
if (!state.logs.some(entry => entry.text.includes('Атака по Региону'))) {
  throw new Error('Нет записи об Атаке по Региону');
}

console.log('OK region attack: 3 hexes');
