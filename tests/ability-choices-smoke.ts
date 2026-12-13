import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexNeighbors } from '../src/lib/hex';
import type { ActionTile, Unit } from '../src/types/game';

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

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const [a, b, c] = base.units.filter(unit => unit.player === 'player1');
const [enemy] = base.units.filter(unit => unit.player === 'player2');
if (!a || !b || !c || !enemy) throw new Error('Не хватает миниатюр');
const center = base.grid.find(hex => !base.terrain.has(`${hex.q},${hex.r}`))!;
const near = hexNeighbors(center)[0]!;
const far = hexNeighbors(center)[2]!;

const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  dead: false,
  hp: unit.maxHp,
  stateMarkers: [],
  statuses: [],
  effects: [],
  equipment: [],
  timeMarkers: 2,
  activated: false,
  attackTiles: [],
  ...patch,
});

const activation = (unitId: string) => ({
  unitId,
  owner: 'player1' as const,
  controller: 'player1' as const,
  usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
  selectedActionId: null,
  reachable: [],
  targetIds: [],
  hazardsTriggered: [],
  selectedTargetId: null,
  counterOptions: [],
  pendingCounters: [],
});
const resetState = (units: Unit[], activeId?: string) => {
  store.setState({
    units,
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: activeId ?? null,
    activation: activeId ? activation(activeId) : null,
    pendingAbilityChoice: null,
    pendingActivationGroupId: null,
    pendingOfficerActivation: null,
    selectionStack: [],
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  });
};

// Хадир-айн: выбор модели, теряющей Маркер Времени.
const manipulator = ready(a, {
  abilities: [
    { name: 'ХАДИР-АЙН: ОПТИЧЕСКИЙ МАНИПУЛЯТОР - УР.1', text: '' },
  ],
});
const controller = ready(b, {
  position: near,
  abilities: [{ name: 'ОПТИЧЕСКИЙ КОНТРОЛЕР', text: '' }],
});
const targetEnemy = ready(enemy, { position: far, hp: 5 });
resetState([manipulator, controller, targetEnemy]);
store.getState().beginActivation(manipulator.id);
let state = store.getState();
if (state.pendingAbilityChoice?.id !== 'hadir') {
  throw new Error('Хадир-айн не предложил выбор модели');
}
const controllerBefore = state.units.find(unit => unit.id === controller.id)!;
if (
  controllerBefore.hadirControlMastery !== 1 ||
  controllerBefore.meleeMasteryBonusUntilActivation
) {
  throw new Error('Хадир-айн применил бонус не только к Контролю');
}
store.getState().resolveAbilityChoice(controller.id);
state = store.getState();
if (!state.units.find(unit => unit.id === controller.id)?.reserveActivationPenalty) {
  throw new Error('Хадир-айн не назначил штраф выбранной модели');
}

// Срочная доставка: выбор снаряжения и трата Эфира.
const character = ready(a, {
  keywords: ['Персонаж'],
  hp: 4,
  maxHp: 6,
});
const supplier = ready(b, {
  position: near,
  abilities: [{ name: 'СРОЧНАЯ ДОСТАВКА', text: '' }],
});
resetState([character, supplier, ready(enemy, { position: far })]);
store.setState({ crystals: { player1: 3, player2: 0 } });
store.getState().beginActivation(character.id);
state = store.getState();
if (state.pendingAbilityChoice?.id !== 'delivery') {
  throw new Error('Срочная доставка не предложила выбор');
}
if (state.pendingAbilityChoice.options.length <= 4) {
  throw new Error('Срочная доставка не показала каталог снаряжения');
}
store.getState().resolveAbilityChoice('healing_potion:2');
state = store.getState();
const delivered = state.units.find(unit => unit.id === character.id)!;
if (state.crystals.player1 !== 1 || !delivered.equipment?.some(item => item.slug === 'healing_potion')) {
  throw new Error('Срочная доставка не выдала снаряжение');
}

// Мастер Прорыва: цепочка выбора двух пехотинцев.
const moverA = ready(a, { name: 'Пехотинец А' });
const moverB = ready(b, { name: 'Пехотинец Б', position: near });
resetState([moverA, moverB, ready(enemy, { position: far })]);
store.setState({
  pendingAbilityChoice: {
    id: 'breakthrough',
    unitId: moverA.id,
    player: 'player1',
    title: 'Мастер Прорыва',
    description: 'Выберите первого.',
    options: [
      { id: moverA.id, label: 'А' },
      { id: moverB.id, label: 'Б' },
      { id: 'skip', label: 'Пропустить' },
    ],
    payload: { used: 0, candidates: [moverA.id, moverB.id] },
  },
  setupStage: 'complete',
  phase: 'startOfTurn',
  activation: null,
});
store.getState().resolveAbilityChoice(moverA.id);
state = store.getState();
if (
  state.pendingAbilityChoice?.id !== 'breakthrough' ||
  state.pendingAbilityChoice.payload?.stage !== 'destination'
) {
  throw new Error('Мастер Прорыва не предложил гекс назначения');
}
const destination = state.pendingAbilityChoice.options.find(
  option => option.id !== 'skip',
)!;
store.getState().resolveAbilityChoice(destination.id);
state = store.getState();
if (
  state.pendingAbilityChoice?.id !== 'breakthrough' ||
  state.pendingAbilityChoice.payload?.stage !== 'unit'
) {
  throw new Error('Мастер Прорыва не предложил второго пехотинца');
}
store.getState().resolveAbilityChoice('skip');
state = store.getState();
if (state.pendingAbilityChoice) {
  throw new Error('Мастер Прорыва не закрыл выбор');
}

// Прикрой Меня!: реальный обмен местами.
const ranged: ActionTile = {
  id: 'cover-shot',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const covered = ready(a, {
  name: 'Прикрываемый',
  hp: 6,
  abilities: [{ name: 'ПРИКРОЙ МЕНЯ!', text: '' }],
});
const imp = ready(b, {
  name: 'Имп Тест',
  position: near,
  hp: 4,
});
const shooter = ready(enemy, {
  position: far,
  attackTiles: [ranged],
});
const coveredPosition = covered.position;
const impPosition = imp.position;
resetState([covered, imp, shooter], shooter.id);
store.setState({
  units: [covered, imp, shooter],
  activation: {
    ...activation(shooter.id),
    selectedActionId: ranged.id,
    selectedTargetId: covered.id,
    targetConfirmed: true,
    targetIds: [covered.id],
  },
  activeUnitId: shooter.id,
});
store.getState().confirmAttack(covered.id, { skipReactions: true });
state = store.getState();
const coveredAfter = state.units.find(unit => unit.id === covered.id)!;
const impAfter = state.units.find(unit => unit.id === imp.id)!;
if (
  coveredAfter.position.q !== impPosition.q ||
  coveredAfter.position.r !== impPosition.r ||
  impAfter.position.q !== coveredPosition.q ||
  impAfter.position.r !== coveredPosition.r
) {
  throw new Error('Прикрой Меня! не поменял позиции местами');
}

const redirected = state.pendingAttackStage;
if (redirected?.targetId !== imp.id) throw new Error('Имп не стал целью атаки');
store.getState().confirmAttack(covered.id, { skipReactions: true });
if (store.getState().pendingAttackStage !== redirected) {
  throw new Error('После броска нельзя вернуть исходную цель');
}
store.getState().continueAttack(true);
if (store.getState().pendingAttackStage?.phase === redirected.phase) {
  throw new Error('Атака остановилась на Импе вне исходного списка целей');
}

console.log('OK: Хадир-айн, Срочная доставка, Мастер Прорыва и Прикрой Меня!');
