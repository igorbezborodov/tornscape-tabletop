/** Глубокая Вода: проверка Уклонения, смещение следа и гибель при провале. */
import { hexDistance, hexKey, hexNeighbors, hexsonNeighbors } from '../src/lib/hex';
import { footprintAt } from '../src/lib/footprint';
import { useGameStore } from '../src/store/gameStore';
import type { MiniSize, RosterUnitInput, Unit } from '../src/types/game';

const build = (size: MiniSize, tag: string): RosterUnitInput => ({
  id: `p1-${tag}`, slug: `p1-${tag}`, name: `Пловец ${tag}`,
  factionSlug: 'test', size, maxHp: 10, movement: 3, runMovement: 6,
  defensePool: { defense: 1, agility: 2 }, attackTiles: [], points: 50,
});
const enemy = (): RosterUnitInput => ({
  id: 'p2-enemy', slug: 'p2-enemy', name: 'Враг', factionSlug: 'test',
  size: 'infantry', maxHp: 10, movement: 3, runMovement: 6,
  defensePool: { defense: 1, agility: 1 }, attackTiles: [], points: 50,
});
const store = useGameStore;
const run = (
  size: MiniSize,
  random: number,
  fillNeighbors: boolean,
): { unit: Unit; logs: string[]; state: ReturnType<typeof store.getState> } => {
  store.getState().startGameWithRosters(
    [build(size, 'a')],
    [enemy()],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const subjectBase = base.units.find(unit => unit.player === 'player1')!;
  const enemyUnit = base.units.find(unit => unit.player === 'player2')!;
  const center =
    size === 'big' || size === 'huge'
      ? [...base.hexsonCenters]
          .map(key => {
            const [q, r] = key.split(',').map(Number);
            return { q, r };
          })
          .find(hex =>
            hexsonNeighbors(hex).some(next => base.hexsonCenters.has(hexKey(next))),
          )!
      : base.grid[0]!;
  const occupied = fillNeighbors
    ? hexNeighbors(center).filter(hex =>
        base.grid.some(cell => hexKey(cell) === hexKey(hex)),
      )
    : [];
  const subjectTemplate = { ...subjectBase, position: center };
  const footprint = footprintAt(subjectTemplate, center, base.hexsonCenters);
  const terrain = new Map(
    footprint.hexes.map(hex => [hexKey(hex), { type: 'deepWater' as const, coverBonus: 0 }]),
  );
  const units = base.units.map(unit => {
    if (unit.id === subjectBase.id) {
      return {
        ...unit, position: center, deployed: true, reserve: false,
        hp: 10, maxHp: 10, timeMarkers: 2, activated: false,
        stateMarkers: [], statuses: [], keywords: [], abilities: [],
        faithDomains: [], attackTiles: [], equipment: [],
      };
    }
    return {
      ...unit, position: { q: 40, r: -40 }, deployed: true, reserve: false,
      hp: 10, maxHp: 10, stateMarkers: [], statuses: [],
    };
  });
  // Заполняем соседние Гексы союзными миниатюрами-пустышками.
  const blockers = occupied.map((hex, index) => ({
    ...enemyUnit,
    id: `p1-block-${index}`,
    name: `Блок ${index}`,
    player: 'player1' as const,
    position: hex,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    stateMarkers: [],
    statuses: [],
    keywords: [],
    abilities: [],
  }));
  store.setState({
    ...base,
    units: [...units, ...blockers],
    terrain,
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  const originalRandom = Math.random;
  Math.random = () => random;
  try {
    store.getState().beginActivation(subjectBase.id);
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  return {
    unit: state.units.find(unit => unit.id === subjectBase.id)!,
    logs: state.logs.map(entry => entry.text),
    state,
  };
};

const infantry = run('infantry', 0, false);
if (infantry.unit.hp <= 0) throw new Error('Пехота погибла при успешной проверке');
if (hexDistance(infantry.unit.position, { q: 0, r: 0 }) === Number.NaN) {
  throw new Error('Некорректная позиция после смещения');
}
if (!infantry.logs.some(text => text.includes('Глубокая Вода') && text.includes('перемещается'))) {
  throw new Error('Нет записи о смещении из Глубокой Воды');
}
const big = run('big', 0, false);
if (big.unit.hp <= 0) throw new Error('Большая миниатюра погибла при успехе');
if (!big.logs.some(text => text.includes('2🌀'))) {
  throw new Error('Для Большой миниатюры не брошено 2 Кубика Ловкости');
}
const failed = run('infantry', 0.9, false);
if (failed.unit.hp > 0) throw new Error('При провале проверки миниатюра не погибла');
const blocked = run('infantry', 0, true);
if (blocked.unit.hp <= 0) throw new Error('При занятых соседях миниатюра погибла');
if (!blocked.logs.some(text => text.includes('не может сместиться'))) {
  throw new Error('Нет записи о невозможности смещения');
}

console.log('deep-water-smoke: ok');
