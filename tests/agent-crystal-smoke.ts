/**
 * Бот тратит Кристаллы Эфира на переброс, только если это меняет исход боя:
 * позволяет добить цель или спасти миниатюру от смертельного урона. Иначе
 * эфир сохраняется. Перебрасываются выбранные кубики, включая чёрные.
 */
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, DieResult, RosterUnitInput } from '../src/types/game';
import type { AttackContext, StagedAttack } from '../src/lib/combat';
import type { PlayerId } from '../src/types/game';

const sword: ActionTile = {
  id: 'crystal-test-sword',
  name: 'Тестовая атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};

const unit = (id: string, points = 100): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [sword],
  points,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore
  .getState()
  .startGameWithRosters([unit('crystal-p1')], [unit('crystal-p2')], {
    scenario: 'meetingEngagement',
    hazard: 'none',
  });

const die = (id: string, type: DieResult['type'], face: DieResult['face']): DieResult => ({
  id,
  type,
  face,
});

const setupAttack = (
  phase: StagedAttack['phase'],
  attackDice: DieResult[],
  defenseDice: DieResult[] = [],
  options: { attackerCrystals?: number; defenderCrystals?: number; defenderHp?: number } = {},
) => {
  const base = useGameStore.getState();
  const attacker = base.units.find(entry => entry.player === 'player1')!;
  const defender = base.units.find(entry => entry.player === 'player2')!;
  const ctx: AttackContext = {
    action: sword,
    kind: 'melee',
    defender: {
      name: defender.name,
      size: 'infantry',
      defensePool: { defense: 0, agility: 0 },
      maxHp: 10,
    },
  };
  const staged: StagedAttack = {
    ctx,
    targetName: defender.name,
    steps: [],
    attackDice,
    attackAfterAgility: attackDice,
    defenseDice,
    phase,
    attackerStep4: 0,
    defenderStep5: 0,
    defenderStep8: 0,
    attackerStep9: 0,
    attackCrystalUsed: false,
    defenseCrystalUsed: false,
  };
  useGameStore.setState({
    units: base.units.map(entry => {
      if (entry.id === attacker.id) {
        return { ...entry, deployed: true, hp: 8, maxHp: 8, position: { q: 0, r: 0 } };
      }
      if (entry.id === defender.id) {
        return {
          ...entry,
          deployed: true,
          hp: options.defenderHp ?? 10,
          maxHp: 10,
          position: { q: 1, r: 0 },
        };
      }
      return entry;
    }),
    crystals: {
      player1: options.attackerCrystals ?? 0,
      player2: options.defenderCrystals ?? 0,
    },
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    pendingAttackStage: {
      attackerId: attacker.id,
      targetId: defender.id,
      phase,
      attackDice,
      defenseDice,
      steps: [],
      ctx,
      staged,
    },
    pendingGodCard: null,
    godStack: [],
    godReactionWindow: null,
    pendingFreeAttackPlan: null,
  });
  return useGameStore.getState();
};

const choose = (state: ReturnType<typeof useGameStore.getState>, player: PlayerId) => {
  const prompt = promptFor(state);
  if (!prompt || prompt.player !== player) {
    throw new Error(`Нет окна attackStage для ${player}`);
  }
  const commands = legalCommandsFor(state, player);
  const policy = createHeuristicPolicy(1, undefined, 'hard', 'balanced');
  const decision = policy({
    state,
    observation: observationFor(state, player),
    prompt,
    commands,
  });
  if (!decision) throw new Error('Политика не выбрала команду');
  return { decision, commands, prompt };
};

// Атакующий может добить цель: есть пустой красный кубик.
{
  const state = setupAttack(
    'attackerReroll',
    [die('red-success', 'attack', 'success'), die('red-blank', 'attack', 'blank')],
    [],
    { attackerCrystals: 2, defenderHp: 3 },
  );
  const { decision, commands } = choose(state, 'player1');
  const crystals = commands.filter(command =>
    command.type === 'promptOption' &&
    command.optionId.startsWith('spendCrystal:'),
  );
  if (crystals.length === 0) throw new Error('Бот не получил варианты траты эфира');
  if (
    decision.command.type !== 'promptOption' ||
    !decision.command.optionId.includes('red-blank')
  ) {
    throw new Error(`Бот не выбрал переброс пустого кубика: ${JSON.stringify(decision.command)}`);
  }
}

// Если цель и так погибает, эфир сохраняется.
{
  const state = setupAttack(
    'attackerReroll',
    [die('lethal-red', 'attack', 'success'), die('spare-blank', 'attack', 'blank')],
    [],
    { attackerCrystals: 2, defenderHp: 2 },
  );
  const { decision } = choose(state, 'player1');
  if (decision.command.type !== 'promptOption' || decision.command.optionId !== 'continue') {
    throw new Error('Бот потратил эфир, хотя цель уже погибает');
  }
}

// Чёрный кубик Мастерства тоже оценивается как средство добить цель.
{
  const state = setupAttack(
    'attackerReroll',
    [die('mastery-red', 'attack', 'success'), die('mastery-black', 'mastery', 'blank')],
    [],
    { attackerCrystals: 2, defenderHp: 4 },
  );
  const { decision } = choose(state, 'player1');
  if (
    decision.command.type !== 'promptOption' ||
    !decision.command.optionId.includes('mastery-black')
  ) {
    throw new Error(
      `Бот не выбрал пустой чёрный кубик для добивания: ${JSON.stringify(decision.command)}`,
    );
  }
}

// Если переброс не меняет порог смерти, эфир сохраняется.
{
  const state = setupAttack(
    'attackerReroll',
    [die('far-red', 'attack', 'success'), die('far-blank', 'attack', 'blank')],
    [],
    { attackerCrystals: 2, defenderHp: 10 },
  );
  const { decision } = choose(state, 'player1');
  if (decision.command.type !== 'promptOption' || decision.command.optionId !== 'continue') {
    throw new Error('Бот потратил эфир без изменения исхода боя');
  }
}

// Защитник под смертельным уроном перебрасывает пустой белый кубик.
{
  const state = setupAttack(
    'defenderDefenseReroll',
    [die('defense-hit', 'attack', 'success')],
    [die('defense-blank', 'defense', 'blank')],
    { defenderCrystals: 2, defenderHp: 1 },
  );
  const { decision } = choose(state, 'player2');
  if (
    decision.command.type !== 'promptOption' ||
    !decision.command.optionId.includes('defense-blank')
  ) {
    throw new Error(`Защитник не выбрал переброс пустого кубика: ${JSON.stringify(decision.command)}`);
  }
}

// Несмертельный урон: защитник сохраняет эфир.
{
  const state = setupAttack(
    'defenderDefenseReroll',
    [die('safe-hit', 'attack', 'success')],
    [die('safe-blank', 'defense', 'blank')],
    { defenderCrystals: 2, defenderHp: 6 },
  );
  const { decision } = choose(state, 'player2');
  if (decision.command.type !== 'promptOption' || decision.command.optionId !== 'continue') {
    throw new Error('Защитник потратил эфир без смертельного урона');
  }
}

// Обычный успех защиты крит не отменяет, но белая критическая грань спасает.
{
  const state = setupAttack('defenderDefenseReroll', [die('critical', 'attack', 'critical')],
    [die('block', 'defense', 'blank')], { defenderCrystals: 2, defenderHp: 1 });
  const { decision } = choose(state, 'player2');
  if (decision.command.type !== 'promptOption' || decision.command.optionId !== 'spendCrystal:block') {
    throw new Error('Бот не учёл возможность отмены критического успеха');
  }
}
// Для добивания нужен один из двух успехов. Последний кристалл ценнее небольшого прироста.
{
  const state = setupAttack('attackerReroll',
    [die('one', 'attack', 'blank'), die('two', 'attack', 'blank')],
    [], { attackerCrystals: 2, defenderHp: 1 });
  const board = { ...state, units: state.units.map(u =>
    u.player === 'player2' ? { ...u, points: 15, isLeader: false } : u) };
  const { command } = choose(board, 'player1').decision;
  if (command.type !== 'promptOption' || !/^spendCrystal:(one|two)$/.test(command.optionId)) {
    throw new Error('Не учтена убывающая выгода второго кристалла');
  }
}
// Для четырёх жизней необходимы оба успеха.
{
  const state = setupAttack('attackerReroll',
    [die('first', 'attack', 'blank'), die('second', 'attack', 'blank')],
    [], { attackerCrystals: 2, defenderHp: 4 });
  const { command } = choose(state, 'player1').decision;
  if (command.type !== 'promptOption' || command.optionId !== 'spendCrystal:first,second') {
    throw new Error('Бот не использовал совместный переброс для добивания');
  }
}

// Бесплатный переброс идёт первым. При повторной неудаче остаётся Эфир.
for (const mode of ['ether', 'agility', 'empty', 'blocked', 'used', 'noDefense']) {
  const state = setupAttack('defenderDefenseReroll', [die('red', 'attack', 'success')],
    [die('block', 'defense', mode === 'blocked' ? 'success' : 'blank')],
    { defenderCrystals: mode === 'empty' ? 0 : 2, defenderHp: 1 });
  const stage = state.pendingAttackStage!;
  const defenseDice = [...stage.defenseDice ?? []];
  if (mode === 'agility') defenseDice.push(die('green', 'agility', 'success'));
  useGameStore.setState({ pendingAttackStage: null, pendingAreaTargets: [{
    attackerId: stage.attackerId, attackerName: 'atk', targetId: stage.targetId, targetName: 'def',
    areaLabel: 'Взрыв', attackKind: 'melee', tileName: sword.name,
    ctx: { ...stage.staged.ctx, noDefense: mode === 'noDefense' }, attackDice: stage.attackDice,
    defenseDice, crystalUsed: mode === 'used',
  }] });
  const { command } = choose(useGameStore.getState(), 'player2').decision;
  const expected = mode === 'ether' || mode === 'agility' ? 'areaRoll:' + mode + ':block' : 'continue';
  if (command.type !== 'promptOption' || command.optionId !== expected)
    throw Error(mode + ' ' + JSON.stringify(command));
  if (expected !== 'continue') {
    if (!applyAgentCommand(command)) throw Error('Переброс не применён');
    const after = useGameStore.getState();
    if (after.crystals.player2 !== (mode === 'ether' ? 1 : 2) ||
        !(mode === 'ether' ? after.pendingAreaTargets[0]?.crystalUsed : after.pendingAreaTargets[0]?.agilityUsed))
      throw Error('Ошибка оплаты ' + mode);
    if (applyAgentCommand(command)) throw Error('Повторная оплата тем же способом');
    if (mode === 'agility') {
      // Фиксируем промах независимо от реального результата случайного броска.
      useGameStore.setState({ pendingAreaTargets: [{ ...after.pendingAreaTargets[0]!, defenseDice }] });
      const next = choose(useGameStore.getState(), 'player2').decision.command;
      if (next.type !== 'promptOption' || next.optionId !== 'areaRoll:ether:block' ||
          !applyAgentCommand(next) || useGameStore.getState().crystals.player2 !== 1)
        throw Error('Не использован эфир после неудачи Ловкости');
    }
  }
  useGameStore.setState({ pendingAreaTargets: [] });
}

// Один удар не добивает цель с тремя жизнями. Второй наносит союзник.
// Меняем только возможность его активации и дистанцию.
for (const mode of ['ready', 'spent', 'far']) {
  const state = setupAttack('attackerReroll', [die('assist', 'attack', 'blank')], [],
    { attackerCrystals: 2, defenderHp: 3 });
  const actor = state.units.find(u => u.player === 'player1')!;
  const ally = { ...actor, id: 'follow-up', activated: mode === 'spent',
    position: mode === 'far' ? { q: -3, r: 0 } : { q: 1, r: -1 } };
  const board = { ...state, units: [...state.units.map(u => u.player === 'player2'
    ? { ...u, activated: true } : u), ally] };
  const { command } = choose(board, 'player1').decision;
  const expected = mode === 'ready' ? 'spendCrystal:assist' : 'continue';
  if (command.type !== 'promptOption' || command.optionId !== expected)
    throw Error('Ошибка прогноза добивания ' + mode + ' ' + JSON.stringify(command));
}

// На последнем ходу «Эфирного Смерча» последний кристалл даёт два ПО.
// Против дешёвой цели без перспективы изменить счёт по потерям его сохраняем.
{
  const state = setupAttack('attackerReroll', [die('last', 'attack', 'blank')], [],
    { attackerCrystals: 1, defenderHp: 1 });
  const board = { ...state, turn: 6, scenario: 'etherealMaelstrom' as const,
    stats: { ...state.stats, player2: { ...state.stats.player2, lossesPoints: 150 } },
    units: state.units.map(u => u.player === 'player2' ? { ...u, points: 10, isLeader: false } : u) };
  const { command } = choose(board, 'player1').decision;
  if (command.type !== 'promptOption' || command.optionId !== 'continue')
    throw Error('Потеря преимущества по кристаллам ради дешёвой цели');
  const free = choose({ ...board, crystals: { player1: 1, player2: 3 } }, 'player1').decision.command;
  if (free.type !== 'promptOption' || free.optionId !== 'spendCrystal:last')
    throw Error('Излишняя экономия последнего кристалла без потери ПО');
}

// При одинаковом броске оставляем Эфир на защиту раненого лидера,
// если у соседнего противника ещё осталась активация.
for (const activated of [false, true]) {
  const state = setupAttack('attackerReroll',
    [die('strike', 'attack', 'success'), die('extra', 'mastery', 'blank')], [],
    { attackerCrystals: 1, defenderHp: 4 });
  const board = { ...state, turn: 2, units: state.units.map(u => u.player === 'player1'
    ? { ...u, hp: 1, isLeader: true }
    : { ...u, points: 15, isLeader: false, activated }) };
  const { command } = choose(board, 'player1').decision;
  if (command.type !== 'promptOption' ||
      command.optionId !== (activated ? 'spendCrystal:extra' : 'continue'))
    throw Error('Неверный резерв защиты ' + activated + ' ' + JSON.stringify(command));
}

console.log('agent-crystal-smoke: ok');
