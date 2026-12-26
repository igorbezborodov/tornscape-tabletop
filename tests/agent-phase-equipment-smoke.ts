/**
 * Фазовое снаряжение бота:
 *  - засада в Фазе III, слияние в начале 3 Хода, стасис перед Фазой V;
 *  - портальный камень и кулон дикой силы во время Активации;
 *  - сфера поглощения и печать искоренения в своих окнах реакции.
 */
import { AgentRunner } from '../src/agent/runner';
import { promptFor } from '../src/agent/prompts';
import type { ControllerConfig } from '../src/agent/types';
import { emptyEtherealState, makeEtherealDraw } from '../src/lib/etherealPhenomena';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  RosterUnitInput,
  Unit,
} from '../src/types/game';

const bot = (seed = 1): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty: 'normal',
  seed,
});
const human: ControllerConfig = { kind: 'human' };

const ranged: ActionTile = {
  id: 'ranged',
  name: 'ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const melee: ActionTile = {
  id: 'melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  name: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id: name,
  name,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

const start = (p1: RosterUnitInput[], p2: RosterUnitInput[]) => {
  useGameStore.getState().startGameWithRosters(p1, p2, {
    scenario: 'meetingEngagement',
    hazard: 'none',
  });
  return useGameStore.getState();
};

const byName = (state: ReturnType<typeof useGameStore.getState>, name: string) =>
  state.units.find(item => item.name === name)!;

const placement = (
  state: ReturnType<typeof useGameStore.getState>,
  positions: Record<string, { q: number; r: number }>,
  equipment: Record<string, string[]> = {},
) =>
  state.units.map(item => ({
    ...item,
    position: positions[item.name] ?? item.position,
    deployed: true,
    reserve: false,
    hp: Math.max(1, item.hp),
    equipment:
      equipment[item.name]?.map(slug => ({
        slug,
        name: slug,
        points: 1,
        discarded: false,
      })) ?? item.equipment,
  }));

const ini = (
  base: ReturnType<typeof useGameStore.getState>,
  unitId: string,
  extra: Partial<NonNullable<ReturnType<typeof useGameStore.getState>['activation']>> = {},
): NonNullable<ReturnType<typeof useGameStore.getState>['activation']> => {
  const unit = byName(base, unitId);
  return {
    unitId: unit.id,
    owner: unit.player,
    controller: unit.player,
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: unit.position,
    startOrientation: 0,
    whirlwindHits: [],
    whirlwindStabilized: [],
    ...extra,
  };
};

// 1. «Спланированная Засада» в Фазе III, даже если ход принадлежит сопернику.
{
  const base = start(
    [unit('ambusher', { equipment: [{ slug: 'planned_ambush', name: 'Спланированная Засада', points: 3, discarded: false }] })],
    [unit('enemy')],
  );
  const ambusher = byName(base, 'ambusher');
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'initiative',
    turn: 2,
    currentPlayer: 'player2',
    initiativeWinner: 'player2',
    initiativeRolls: [],
    activation: null,
    units: placement(
      base,
      {
        ambusher: base.grid[0]!,
        enemy: base.grid[base.grid.length - 1]!,
      },
      { ambusher: ['planned_ambush'] },
    ).map(item =>
      item.id === ambusher.id ? { ...item, flankEntryTurn: 1 } : item,
    ),
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: human },
  });
  const decision = runner.step();
  if (
    !decision ||
    decision.command.type !== 'discardEquipment' ||
    decision.command.slug !== 'planned_ambush'
  ) {
    throw new Error(
      `Бот не применил Спланированную Засаду: ${JSON.stringify(decision?.command)}`,
    );
  }
  if (
    !byName(useGameStore.getState(), 'ambusher').equipment?.some(
      item => item.slug === 'planned_ambush' && item.discarded,
    )
  ) {
    throw new Error('Спланированная Засада не сброшена');
  }
}

// 2. «Неизбежное Слияние» в начале 3 Хода.
{
  const base = start(
    [unit('carlos', { equipment: [{ slug: 'inevitable_merger', name: 'Неизбежное Слияние', points: 5, discarded: false }] })],
    [unit('enemy')],
  );
  const carlosId = byName(base, 'carlos').id;
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    // Правила 1.13: «Неизбежное Слияние» сбрасывается в конце 2 Хода.
    phase: 'endOfTurn',
    turn: 2,
    currentPlayer: 'player1',
    activation: null,
    units: placement(base, {
      carlos: base.grid[0]!,
      enemy: base.grid[base.grid.length - 1]!,
    }),
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: human },
  });
  const decision = runner.step();
  if (
    !decision ||
    decision.command.type !== 'discardEquipment' ||
    decision.command.slug !== 'inevitable_merger'
  ) {
    throw new Error(
      `Бот не применил Неизбежное Слияние: ${JSON.stringify(decision?.command)}`,
    );
  }
  const carlos = useGameStore
    .getState()
    .units.find(item => item.id === carlosId)!;
  if (!carlos.transformed || !/Валафар/i.test(carlos.name)) {
    throw new Error('Неизбежное Слияние не трансформировало носителя');
  }
}

// 3. «Портальный камень»: активная стрелковая миниатюра меняется с Абгорром.
{
  const base = start(
    [
      unit('ranged-bearer', { attackTiles: [ranged] }),
      unit('Абгорр', { attackTiles: [melee], maxHp: 14, points: 60 }),
    ],
    [unit('enemy')],
  );
  const bearer = byName(base, 'ranged-bearer');
  const enemy = byName(base, 'enemy');
  const partner = byName(base, 'Абгорр');
  const nearEnemy = base.grid.find(
    hex => hexDistance(hex, base.grid[0]!) === 3,
  ) ?? base.grid[2]!;
  const partnerCell = base.grid[base.grid.length - 1]!;
  const enemyCell = hexNeighbors(nearEnemy).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  ) ?? nearEnemy;
  const units = placement(
    base,
    {
      'ranged-bearer': nearEnemy,
      'Абгорр': partnerCell,
      enemy: enemyCell,
    },
    { 'ranged-bearer': ['portal_stone'] },
  );
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: bearer.id,
    activation: ini({ ...base, units }, 'ranged-bearer'),
    units,
    terrain: new Map(),
    whirlwinds: [],
    scenarioMarkers: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: bot(2) },
  });
  const use = runner.step();
  if (
    !use ||
    use.command.type !== 'discardEquipment' ||
    use.command.slug !== 'portal_stone'
  ) {
    throw new Error(
      `Бот не применил Портальный камень: ${JSON.stringify(use?.command)}`,
    );
  }
  const choose = runner.step();
  if (
    !choose ||
    choose.command.type !== 'promptOption' ||
    choose.command.optionId !== partner.id
  ) {
    throw new Error(
      `Бот не выбрал Абгорра для Портального камня: ${JSON.stringify(choose?.command)}`,
    );
  }
  const state = useGameStore.getState();
  const bearerAfter = byName(state, 'ranged-bearer');
  const partnerAfter = byName(state, 'Абгорр');
  if (hexKey(bearerAfter.position) !== hexKey(partnerCell)) {
    throw new Error('Портальный камень не переместил носителя');
  }
  if (hexKey(partnerAfter.position) !== hexKey(nearEnemy)) {
    throw new Error('Портальный камень не переместил Абгорра');
  }
}

// 4. «Кулон Дикой Силы»: ландшафт задевает врага и не задевает союзника.
{
  const base = start(
    [unit('pendant-bearer', { equipment: [{ slug: 'wild_force_pendant', name: 'Кулон Дикой Силы', points: 3, discarded: false }] })],
    [unit('enemy')],
  );
  const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
  const enemyCell = hexNeighbors(center).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  const bearerCell = base.grid[base.grid.length - 1]!;
  const units = placement(
    base,
    { 'pendant-bearer': bearerCell, enemy: enemyCell },
    { 'pendant-bearer': ['wild_force_pendant'] },
  );
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: byName(base, 'pendant-bearer').id,
    activation: ini({ ...base, units }, 'pendant-bearer'),
    units,
    terrain: new Map([[hexKey(center), { type: 'ruins', coverBonus: 0 }]]),
    whirlwinds: [],
    scenarioMarkers: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const enemyBefore = byName(useGameStore.getState(), 'enemy').hp;
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: bot(2) },
  });
  const use = runner.step();
  if (
    !use ||
    use.command.type !== 'discardEquipment' ||
    use.command.slug !== 'wild_force_pendant'
  ) {
    throw new Error(
      `Бот не применил Кулон Дикой Силы: ${JSON.stringify(use?.command)}`,
    );
  }
  const choose = runner.step();
  if (!choose || choose.command.type !== 'promptOption') {
    throw new Error('Бот не выбрал ландшафт для Кулона Дикой Силы');
  }
  const state = useGameStore.getState();
  if (byName(state, 'enemy').hp !== enemyBefore - 1) {
    throw new Error('Кулон Дикой Силы не нанёс урон врагу');
  }
  if (state.terrain.has(hexKey(center))) {
    throw new Error('Кулон Дикой Силы не уничтожил ландшафт');
  }
}

// 5. «Кулон Эфирного Стасиса» перед Фазой V, даже не в свой ход.
{
  const base = start(
    [
      unit('stasis-bearer', { equipment: [{ slug: 'stasis_pendant', name: 'Кулон Эфирного Стасиса', points: 2, discarded: false }] }),
      unit('wounded-ally'),
    ],
    [unit('enemy')],
  );
  const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
  const near = hexNeighbors(center).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  const units = placement(
    base,
    {
      'stasis-bearer': near,
      'wounded-ally': center,
      enemy: base.grid[base.grid.length - 1]!,
    },
    { 'stasis-bearer': ['stasis_pendant'] },
  ).map(item =>
    item.name === 'wounded-ally' ? { ...item, hp: 3 } : item,
  );
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'whirlwindMovement',
    turn: 2,
    currentPlayer: 'player2',
    activation: null,
    whirlwindMovement: null,
    units,
    whirlwinds: [
      {
        id: 'maelstrom',
        position: center,
        etherCrystals: 3,
        allegiance: null,
        domain: null,
        orientation: 0,
        isMaelstrom: true,
      },
    ],
    terrain: new Map(),
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: human },
  });
  const use = runner.step();
  if (
    !use ||
    use.command.type !== 'discardEquipment' ||
    use.command.slug !== 'stasis_pendant'
  ) {
    throw new Error(
      `Бот не применил Кулон Эфирного Стасиса: ${JSON.stringify(use?.command)}`,
    );
  }
  const prompt = promptFor(useGameStore.getState());
  if (prompt?.kind !== 'selection' || prompt.payload?.purpose !== 'equipmentChoice') {
    throw new Error('Стасис не открыл выбор Вихря');
  }
  const choose = runner.step();
  if (!choose || choose.command.type !== 'promptOption') {
    throw new Error('Бот не выбрал Вихрь для Стасиса');
  }
  const state = useGameStore.getState();
  const whirlwind = state.whirlwinds.find(item => item.id === 'maelstrom')!;
  if (!whirlwind.skipNextMove) {
    throw new Error('Стасис не остановил Вихрь');
  }
}

// 6. «Сфера Поглощения»: отменяет негативный эффект на своём искателе.
{
  const base = start([unit('researcher')], [unit('enemy')]);
  const researcher = byName(base, 'researcher');
  const whirlwind = {
    id: 'sphere-ww',
    position: base.grid[0]!,
    etherCrystals: 3,
    allegiance: null,
    domain: null,
    orientation: 0,
  };
  const units = placement(
    base,
    { researcher: whirlwind.position, enemy: base.grid[base.grid.length - 1]! },
    { researcher: ['absorption_sphere'] },
  ).map(item =>
    item.id === researcher.id ? { ...item, hp: 8, maxHp: 8 } : item,
  );
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activation: null,
    units,
    whirlwinds: [whirlwind],
    terrain: new Map(),
    ethereal: {
      ...emptyEtherealState(),
      deck: [],
      unreturned: [],
      draws: [makeEtherealDraw('wandering_fire', 'negative')],
      context: {
        unitId: researcher.id,
        player: 'player1',
        whirlwindId: whirlwind.id,
        whirlwindPosition: whirlwind.position,
        source: 'researchSuccess',
        domain: 'torgvar',
      },
      resolving: true,
    },
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  useGameStore.getState().resolveNextEthereal();
  const absorptionPrompt = promptFor(useGameStore.getState());
  if (
    absorptionPrompt?.kind !== 'selection' ||
    absorptionPrompt.payload?.stage !== 'absorption'
  ) {
    throw new Error('Сфера Поглощения не открыла окно выбора');
  }
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: human },
  });
  const decision = runner.step();
  if (
    !decision ||
    decision.command.type !== 'promptOption' ||
    decision.command.optionId !== researcher.id
  ) {
    throw new Error(
      `Бот не применил Сферу Поглощения: ${JSON.stringify(decision?.command)}`,
    );
  }
  const state = useGameStore.getState();
  const after = byName(state, 'researcher');
  if (after.hp !== 8) {
    throw new Error('Негативный эффект Вихря не был отменён Сферой');
  }
  if (
    !after.equipment?.some(
      item => item.slug === 'absorption_sphere' && item.discarded,
    )
  ) {
    throw new Error('Сфера Поглощения не сброшена');
  }
}

// 7. «Печать Искоренения Ереси»: решает владелец печати, а не действующий игрок.
{
  const base = start(
    [unit('seal-bearer', { equipment: [{ slug: 'seal_of_the_eradication_of_heresy', name: 'Печать Искоренения Ереси', points: 5, discarded: false }] })],
    [unit('actor')],
  );
  const actor = byName(base, 'actor');
  const bearer = byName(base, 'seal-bearer');
  const faithAction: ActionTile = {
    id: 'test-summon',
    name: 'Открыть Врата',
    kind: 'summon',
    timeCost: 2,
    range: 0,
    faithCost: { domain: 'otraaks', amount: 1 },
    summon: { kind: 'marauder', name: 'Мародер', limit: 1 },
  };
  const units = placement(
    base,
    { 'seal-bearer': base.grid[1]!, actor: base.grid[0]! },
    { 'seal-bearer': ['seal_of_the_eradication_of_heresy'] },
  ).map(item =>
    item.id === actor.id
      ? {
          ...item,
          attackTiles: [faithAction],
          faithDomains: ['otraaks'],
          timeMarkers: 2,
        }
      : item.id === bearer.id
        ? { ...item, hp: 10, maxHp: 10 }
        : item,
  );
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player2',
    activeUnitId: actor.id,
    activation: ini(
      { ...base, units },
      'actor',
    ),
    units,
    terrain: new Map(),
    whirlwinds: [],
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 2, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 0, player2: 2 },
    ethereal: emptyEtherealState(),
    pendingFaithAction: null,
    pendingActionRoll: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  useGameStore.getState().selectAction(faithAction.id);
  const sealPrompt = promptFor(useGameStore.getState());
  if (!sealPrompt || sealPrompt.kind !== 'faithAction') {
    throw new Error('Печать Искоренения не открыла окно');
  }
  if (sealPrompt.player !== 'player1') {
    throw new Error(
      `Окно Печати должно принадлежать владельцу печати, получено ${sealPrompt.player}`,
    );
  }
  const unitCount = useGameStore.getState().units.length;
  const runner = new AgentRunner({
    controllers: { player1: bot(), player2: human },
  });
  const decision = runner.step();
  if (
    !decision ||
    decision.command.type !== 'promptOption' ||
    decision.command.optionId !== bearer.id
  ) {
    throw new Error(
      `Бот не применил Печать Искоренения: ${JSON.stringify(decision?.command)}`,
    );
  }
  const state = useGameStore.getState();
  if (state.pendingFaithAction) {
    throw new Error('Окно Печати не закрылось');
  }
  if (state.units.length !== unitCount) {
    throw new Error('Призыв сработал несмотря на Печать');
  }
  if (
    !byName(state, 'seal-bearer').equipment?.some(
      item =>
        item.slug === 'seal_of_the_eradication_of_heresy' &&
        item.discarded,
    )
  ) {
    throw new Error('Печать Искоренения не сброшена');
  }
}

console.log('OK: фазовое снаряжение бота');
