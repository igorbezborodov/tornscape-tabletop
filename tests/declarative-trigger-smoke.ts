import { useGameStore } from '../src/store/gameStore';
import { emptyStats } from '../src/lib/scenarios';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type { ActionTile, GodCardInput, Unit } from '../src/types/game';

const store = useGameStore;
const baseUnit = (
  id: string,
  player: 'player1' | 'player2',
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 't',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  hp: 10,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: [],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
  ...extra,
});
const attackTile: ActionTile = {
  id: 'test-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const card = (slug: string, name: string, extra: Partial<GodCardInput> = {}): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
  ...extra,
});

const setup = (units: Unit[], god: GodCardInput, extra: Record<string, unknown> = {}) => {
  store.getState().resetGame();
  store.setState({
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: units[0]?.id,
    activation: {
      unitId: units[0]?.id,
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
    },
    faithByDomain: {
      player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
      player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    },
    godHand: { player1: [god], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: god,
    resolvingGodCardPlayer: 'player1',
    pendingAttackStage: null,
    pendingStep11: null,
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    ...extra,
  });
};

const stage = (attackDice: Array<'success' | 'blank' | 'critical'>) => {
  const dice = attackDice.map((face, index) => ({
    id: `die-${index}`,
    type: 'attack' as const,
    face,
  }));
  const ctx = {
    action: attackTile,
    kind: 'melee' as const,
    defender: {
      name: 'b',
      size: 'infantry' as const,
      defensePool: { defense: 1, agility: 0 },
    },
  };
  return {
    attackerId: 'a',
    targetId: 'b',
    phase: 'attackerReroll' as const,
    attackDice: dice,
    defenseDice: [],
    steps: [],
    ctx,
    staged: {
      ctx,
      targetName: 'b',
      steps: [],
      attackDice: dice,
      attackAfterAgility: dice,
      defenseDice: [],
      phase: 'attackerReroll' as const,
      attackerStep4: 0,
      defenderStep5: 0,
      defenderStep8: 0,
      attackerStep9: 0,
      attackCrystalUsed: false,
      defenseCrystalUsed: false,
    },
  };
};

const originalRandom = Math.random;
Math.random = () => 0;
try {
  // «Помехи» перебрасывают успешные кубики, «Удача» — неуспешные.
  for (const [slug, expected] of [
    ['interference', ['critical', 'blank']],
    ['luck', ['success', 'critical']],
  ] as const) {
    setup(
      [baseUnit('a', 'player1'), baseUnit('b', 'player2')],
      card(slug, slug),
      { pendingAttackStage: stage(['success', 'blank']) },
    );
    store.getState().playGodCard();
    const dice = store.getState().pendingAttackStage?.attackDice ?? [];
    const faces = dice.map(die => die.face);
    console.log(slug, faces);
    if (JSON.stringify(faces) !== JSON.stringify(expected)) {
      throw new Error(`${slug} неверно перебросил кубики`);
    }
  }

  // «Месть Шипов» выполняет атаку погибающей Пехоты по убийце.
  setup(
    [
      baseUnit('a', 'player2'),
      baseUnit('b', 'player1', {
        hp: 1,
        attackTiles: [attackTile],
      }),
    ],
    card('vengeance_of_thorns', 'Месть Шипов', {
      effectText:
        'Погибающий союзный Пехотинец совершает атаку по убийце.',
    }),
    {
      pendingStep11: {
        attackerId: 'a',
        targetId: 'b',
        kind: 'melee',
        damageType: 'physical',
        dyingIds: ['b'],
      },
    },
  );
  store.getState().playGodCard('b');
  if (!store.getState().logs.some(entry => entry.text.includes('перед смертью'))) {
    throw new Error('Месть Шипов не выполнила ответную атаку');
  }
  console.log('vengeance Ok');

  // «Удар из Тени» открывает выбор Гекса рядом с Объёмным Ландшафтом.
  const ambusher = baseUnit('a', 'player1', {
    reserve: true,
    deployed: false,
    abilities: [{ name: 'ЛЕСНАЯ ЗАСАДА', text: '' }],
  });
  const coverHex = useGameStore.getState().grid[0]!;
  const openHex = hexNeighbors(coverHex).find(hex =>
    useGameStore.getState().grid.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  setup([ambusher, baseUnit('b', 'player2')], card('strike_from_the_shadows', 'Удар из Тени', {
    effectText: 'Союзная Миниатюра с Лесной Засадой в Резерве выходит на поле.',
  }), {
    terrain: new Map([[hexKey(coverHex), { type: 'ruins', coverBonus: 0 }]]),
    units: [ambusher, baseUnit('b', 'player2')],
  });
  // Проверяем, что хотя бы один Гекс рядом с укрытием свободен.
  if (!openHex) throw new Error('Не найден открытый Гекс для теста');
  store.getState().playGodCard('a');
  const request = store.getState().selectionStack.find(
    item => item.payload?.purpose === 'godHex' && item.payload?.hexKind === 'strikeShadow',
  );
  if (!request) throw new Error('Удар из Тени не открыл выбор Гекса');
  const [strikeQ, strikeR] = request.options[0]!.id.split(',').map(Number);
  store.getState().chooseGodHex({ q: strikeQ!, r: strikeR! });
  let strikeState = store.getState();
  const placed = strikeState.units.find(item => item.id === 'a');
  if (!placed || !placed.deployed || placed.reserve) {
    throw new Error(
      `Удар из Тени не выставил засадника: ${JSON.stringify({
        deployed: placed?.deployed,
        reserve: placed?.reserve,
        position: placed?.position,
      })}`,
    );
  }
  const strikeTargetRequest = strikeState.selectionStack.find(
    item => item.payload?.purpose === 'strikeShadowTarget',
  );
  if (strikeTargetRequest) {
    const targetId = strikeTargetRequest.options[0]?.id;
    if (targetId) {
      store.getState().resolveStrikeShadowTarget(targetId);
      strikeState = store.getState();
    }
  }
  if (
    !strikeState.logs.some(entry =>
      /Лесной Засады|Удар из Тени/.test(entry.text),
    )
  ) {
    throw new Error('Удар из Тени не оставил записи о выходе из Засады');
  }
  console.log('strike shadow Ok');
} finally {
  Math.random = originalRandom;
}
console.log('OK declarative trigger cards');
