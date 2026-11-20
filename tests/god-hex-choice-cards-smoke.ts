/**
 * «Призыв Эфира» и «Ритуал Боли» используют выбор Гексона Карты Бога.
 * Проверяем, что оба эффекта реально разрешаются: создаётся Вихрь с 3
 * Кристаллами Эфира и Дриадинты получают ровно 1 урон.
 */
import { hexKey, hexsonOf } from '../src/lib/hex';
import { makeSelectionRequest } from '../src/lib/selection';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  player: 'player1' | 'player2',
  keywords: string[] = [],
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'hex-choice-test',
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
  keywords,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-dryadint', 'player1', ['Дриадинт']), unit('p1-other', 'player1')],
    [unit('p2-enemy', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const [dryadint, other] = base.units.filter(item => item.player === 'player1');
const enemy = base.units.find(item => item.player === 'player2')!;

const prepare = () => {
  useGameStore.setState({
    ...base,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      hp: 8,
      maxHp: 8,
      position: item.id === enemy.id ? base.grid[base.grid.length - 1]! : base.grid[0]!,
    })),
    terrain: new Map(),
    whirlwinds: [],
    whirlwindMovement: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
    pendingStep11: null,
    pendingGhostGate: null,
  } as never);
  return useGameStore.getState();
};

// «Призыв Эфира»: выбранный Гексон получает Вихрь с 3 Кристаллами.
let state = prepare();
const hex = state.grid[0]!;
useGameStore.setState({
  selectionStack: [
    makeSelectionRequest({
      kind: 'hex',
      title: 'Призыв Эфира: выберите Гекс',
      options: [{ id: hexKey(hex), label: hexKey(hex) }],
      payload: {
        purpose: 'godHex',
        player: 'player1',
        cardName: 'Призыв Эфира',
        hexKind: 'callAether',
      },
    }),
  ],
} as never);
useGameStore.getState().chooseGodHex(hex);
state = useGameStore.getState();
const whirlwind = state.whirlwinds[0];
if (
  state.whirlwinds.length !== 1 ||
  !whirlwind ||
  hexKey(whirlwind.position) !== hexKey(hexsonOf(hex, state.hexsonCenters)) ||
  whirlwind.etherCrystals !== 3
) {
  throw new Error(
    `«Призыв Эфира» не создал Вихрь с 3 Кристаллами: ${JSON.stringify(state.whirlwinds)}`,
  );
}

// «Ритуал Боли»: только союзные Дриадинты в Гексоне получают 1 урон.
state = prepare();
const dryadintId = state.units.find(item => item.id === dryadint!.id)!.id;
const otherId = state.units.find(item => item.id === other!.id)!.id;
const dryadintPosition = state.units.find(item => item.id === dryadintId)!.position;
useGameStore.setState({
  selectionStack: [
    makeSelectionRequest({
      kind: 'hex',
      title: 'Ритуал Боли: выберите Гекс',
      options: [{ id: hexKey(dryadintPosition), label: hexKey(dryadintPosition) }],
      payload: {
        purpose: 'godHex',
        player: 'player1',
        cardName: 'Ритуал Боли',
        hexKind: 'ritualPain',
      },
    }),
  ],
} as never);
useGameStore.getState().chooseGodHex(dryadintPosition);
state = useGameStore.getState();
const afterDryadint = state.units.find(item => item.id === dryadintId)!;
const afterOther = state.units.find(item => item.id === otherId)!;
if (afterDryadint.hp !== 7) {
  throw new Error(
    `«Ритуал Боли» не нанёс Дриадинту 1 урон: hp=${afterDryadint.hp}`,
  );
}
if (afterOther.hp !== 8) {
  throw new Error(
    `«Ритуал Боли» задел не-Дриадинта: hp=${afterOther.hp}`,
  );
}

console.log('OK: Призыв Эфира и Ритуал Боли разрешаются');
