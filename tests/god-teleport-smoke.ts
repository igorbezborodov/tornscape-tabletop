/**
 * «Телепорт»: выбор должен включать все Гексы в пределах 1 Гексона,
 * а для Большой миниатюры — центры Гексонов в пределах 1 Гексона.
 */
import { hexKey, hexsonDistance, hexsonOf } from '../src/lib/hex';
import { emptyStats } from '../src/lib/scenarios';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const store = useGameStore;

const teleport: GodCardInput = {
  slug: 'teleport',
  name: 'Телепорт',
  faithCost: 3,
  domains: ['creation'],
  tags: ['Торгвар'],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Переместить Союзную Пехотную или Большую Миниатюру в пределах 1 Гексона от изначальной позиции.',
};

const unit = (
  id: string,
  name: string,
  size: 'infantry' | 'big',
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'teleport-test',
  size,
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 30,
});

const setup = (targetSize: 'infantry' | 'big') => {
  store.getState().startGameWithRosters(
    [
      unit('p1-target', 'Цель', targetSize),
      unit('p1-other', 'Другой союзник', 'infantry'),
    ],
    [unit('p2-enemy', 'Враг', 'infantry')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const target = base.units.find(item => item.name === 'Цель')!;
  const other = base.units.find(item => item.name === 'Другой союзник')!;
  const enemy = base.units.find(item => item.name === 'Враг')!;
  const center = [...base.hexsonCenters]
    .map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    })
    .find(
      hex =>
        hexsonDistance(hex, { q: 8, r: -5 }) > 4 &&
        hexsonDistance(hex, { q: 0, r: 0 }) > 2,
    )!;
  const far = [...base.hexsonCenters]
    .map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    })
    .find(hex => hexsonDistance(hex, center) > 5)!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === target.id
        ? {
            ...item,
            position: center,
            orientation: 0,
            deployed: true,
            reserve: false,
            activated: false,
            hp: 8,
            maxHp: 8,
            stateMarkers: [],
            statuses: [],
          }
        : item.id === other.id
          ? {
              ...item,
              position: far,
              deployed: true,
              reserve: false,
              hp: 8,
              maxHp: 8,
            }
          : {
              ...item,
              position: far,
              deployed: true,
              reserve: false,
              hp: 8,
              maxHp: 8,
            },
    ),
    terrain: new Map(),
    whirlwinds: [],
    smokeCharges: [],
    scenarioMarkers: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingGodCard: teleport,
    pendingGodCardPlayer: 'player1',
    resolvingGodCardPlayer: 'player1',
    godHand: { player1: [teleport], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    godStack: [],
    godReactionWindow: null,
    faithByDomain: {
      player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
      player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    },
    faithMarkers: { player1: 36, player2: 36 },
    crystals: { player1: 0, player2: 0 },
    selectionStack: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    logs: [],
    matchFinished: false,
  });
  store.getState().playGodCard(target.id);
  const state = store.getState();
  const request = [...state.selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'godHex');
  return { state, request, target, center };
};

// 1. Пехотная цель: не только шесть соседних Гексов, а весь 1 Гексон.
{
  const { request, center, state } = setup('infantry');
  if (!request) throw new Error('«Телепорт» не открыл выбор Гекса');
  const options = request.options
    .map(option => {
      const [q, r] = option.id.split(',').map(Number);
      return { q, r };
    })
    .filter(hex => Number.isFinite(hex.q) && Number.isFinite(hex.r));
  if (options.length <= 6) {
    throw new Error(
      `«Телепорт» дал только ${options.length} вариантов вместо области 1 Гексона`,
    );
  }
  for (const option of options) {
    if (
      hexsonDistance(
        hexsonOf(option, state.hexsonCenters),
        hexsonOf(center, state.hexsonCenters),
      ) > 1
    ) {
      throw new Error(`Вариант ${hexKey(option)} вне 1 Гексона`);
    }
  }
}

// 2. Большая цель: варианты — центры Гексонов, а не отдельные Гексы.
{
  const { request, state } = setup('big');
  if (!request) throw new Error('«Телепорт» для Большой цели не открыл выбор');
  const options = request.options.map(option => {
    const [q, r] = option.id.split(',').map(Number);
    return { q, r };
  });
  if (options.length === 0) {
    throw new Error('«Телепорт» для Большой цели не дал вариантов');
  }
  for (const option of options) {
    if (!state.hexsonCenters.has(hexKey(option))) {
      throw new Error(`Большая цель получила нецентр Гексона ${hexKey(option)}`);
    }
  }
}

console.log('OK: «Телепорт» — область 1 Гексона');
