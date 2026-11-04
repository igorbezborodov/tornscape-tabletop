import { existsSync } from 'node:fs';
import path from 'node:path';
import { useGameStore } from '../src/store/gameStore';
import {
  generateHexsonGrid,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexsonDistance,
} from '../src/lib/hex';
import { prepareScenarioField } from '../src/lib/setup';
import { deathFogRadiusForTurn } from '../src/lib/deathFog';
import type {
  ActionTile,
  HexCoord,
  RosterUnitInput,
  ScenarioMarker,
} from '../src/types/game';

// Сценарий 11 «В Объятия Смерти»: Смертоносный Туман и Эфирная Нежить.

const store = useGameStore;
const grid = generateHexsonGrid(7);
const centers = [...grid.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const field = prepareScenarioField('embraceOfDeath', grid.hexes, centers);
if (field.markers.length !== 1 || field.markers[0]!.kind !== 'undead') {
  throw new Error('Сценарий 11: Эфирная Нежить не расставлена');
}
const initialUndead = field.markers[0]!;
if (
  initialUndead.hp !== 20 ||
  initialUndead.maxHp !== 20 ||
  initialUndead.defense !== 2
) {
  throw new Error(
    `Сценарий 11: неверные параметры Нежити (${initialUndead.hp}/${initialUndead.maxHp}, защита ${initialUndead.defense})`,
  );
}
if (!existsSync(path.resolve('public/scenario/undead.png'))) {
  throw new Error('Сценарий 11: отсутствует токен public/scenario/undead.png');
}
if (!existsSync(path.resolve('public/scenario/marker.png'))) {
  throw new Error('Отсутствует общий токен маркеров public/scenario/marker.png');
}

const expectedFog = [
  [1, 0],
  [2, 1],
  [3, 1],
  [4, 2],
  [5, 2],
  [6, 3],
] as const;
for (const [turn, radius] of expectedFog) {
  if (deathFogRadiusForTurn(turn) !== radius) {
    throw new Error(
      `Сценарий 11: на конец хода ${turn} ожидался радиус Тумана ${radius}`,
    );
  }
}

const melee: ActionTile = {
  id: 'claw-test',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const mental: ActionTile = {
  ...melee,
  id: 'mind-test',
  name: 'МЕНТАЛЬНЫЙ УДАР',
  damageType: 'mental',
};
const unitInput = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'embrace-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 30,
});

const zones = field.zones.map((zone, index) => ({
  ...zone,
  player: (index === 0 ? 'player1' : 'player2') as 'player1' | 'player2',
}));
const edgeHexsons = field.zones.flatMap(zone => zone.hexsons);
const edgeDistance = (point: HexCoord): number =>
  Math.min(...edgeHexsons.map(edge => hexsonDistance(point, edge)));
const centerAt = (minDistance: number, maxDistance: number): HexCoord => {
  const found = centers.find(center => {
    const distance = edgeDistance(center);
    return distance > minDistance && distance <= maxDistance;
  });
  if (!found) {
    throw new Error(
      `Сценарий 11: нет Гексона на дистанции (${minDistance}; ${maxDistance}]`,
    );
  }
  return found;
};

type Prepared = {
  base: ReturnType<typeof store.getState>;
  units: ReturnType<typeof store.getState>['units'];
  marker: ScenarioMarker;
};

const prepare = (): Prepared => {
  store
    .getState()
    .startGameWithRosters(
      [unitInput('p1-a', 'A'), unitInput('p1-b', 'B')],
      [unitInput('p2-c', 'C'), unitInput('p2-d', 'D')],
      { scenario: 'embraceOfDeath', hazard: 'none' },
    );
  const base = store.getState();
  return {
    base,
    units: base.units.map((unit, index) => ({
      ...unit,
      deployed: index < 4,
      reserve: false,
      position: centers[index % centers.length]!,
      hp: 10,
      maxHp: 10,
      dead: false,
      stateMarkers: [],
    })),
    marker: { ...initialUndead },
  };
};

const assign = (
  prepared: Prepared,
  options: {
    turn: number;
    positions: HexCoord[];
    markers: ScenarioMarker[];
    units?: Prepared['units'];
  },
): void => {
  const units = (options.units ?? prepared.units).map((unit, index) => ({
    ...unit,
    position: options.positions[index] ?? unit.position,
  }));
  store.setState({
    ...prepared.base,
    units,
    deploymentZones: zones,
    scenarioMarkers: options.markers,
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    setupStage: 'complete',
    phase: 'endOfTurn',
    turn: options.turn,
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingAbilityChoice: null,
    pendingDisplacement: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
};

const unitHp = (id: string): number =>
  store.getState().units.find(unit => unit.id === id)?.hp ?? -1;
const unitByHexson = (point: HexCoord): string => {
  const unit = store
    .getState()
    .units.find(item => hexKey(item.position) === hexKey(point));
  if (!unit) throw new Error(`Сценарий 11: нет миниатюры в ${hexKey(point)}`);
  return unit.id;
};
const hitIds = (): string[] =>
  store
    .getState()
    .units.filter(unit => unit.deployed && unit.hp < 10)
    .map(unit => unit.id);

// Конец 2-3 ходов: 1 Гексон от длинных краёв, яд и «Отравлен».
{
  const prepared = prepare();
  const positions = [
    centerAt(-1, 0.1),
    centerAt(0.9, 1.1),
    centerAt(1.1, 1.9),
    centerAt(2.1, 2.9),
  ];
  assign(prepared, { turn: 2, positions, markers: [] });
  store.getState().endTurn();
  const expectedHit = [unitByHexson(positions[0]!), unitByHexson(positions[1]!)];
  const expectedSafe = [unitByHexson(positions[2]!), unitByHexson(positions[3]!)];
  if (hitIds().sort().join(',') !== expectedHit.sort().join(',')) {
    throw new Error(
      `Сценарий 11: на конце хода 2 Туман задел не тех: ${hitIds().join(', ')}`,
    );
  }
  for (const id of expectedHit) {
    const unit = store.getState().units.find(item => item.id === id)!;
    if (unit.hp !== 8 || !unit.stateMarkers.includes('poisoned')) {
      throw new Error(
        `Сценарий 11: «${unit.name}» должен получить 2 яда и «Отравлен»`,
      );
    }
  }
  for (const id of expectedSafe) {
    if (unitHp(id) !== 10) {
      throw new Error('Сценарий 11: Туман задел миниатюру вне радиуса');
    }
  }
}

// Конец 4-5 ходов: 2 Гексона от длинных краёв.
{
  const prepared = prepare();
  const positions = [
    centerAt(-1, 0.1),
    centerAt(0.9, 1.1),
    centerAt(1.1, 1.9),
    centerAt(2.1, 2.9),
  ];
  assign(prepared, { turn: 4, positions, markers: [] });
  store.getState().endTurn();
  const expectedHit = [
    unitByHexson(positions[0]!),
    unitByHexson(positions[1]!),
    unitByHexson(positions[2]!),
  ];
  if (hitIds().sort().join(',') !== expectedHit.sort().join(',')) {
    throw new Error(
      `Сценарий 11: на конце хода 4 Туман задел не тех: ${hitIds().join(', ')}`,
    );
  }
  if (unitHp(unitByHexson(positions[3]!)) !== 10) {
    throw new Error('Сценарий 11: на конце хода 4 Туман вышел за радиус 2');
  }
}

// Конец 6 хода: 3 Гексона от длинных краёв — накрывает всё поле.
{
  const prepared = prepare();
  const positions = [
    centerAt(-1, 0.1),
    centerAt(0.9, 1.1),
    centerAt(1.1, 1.9),
    centerAt(2.1, 2.9),
  ];
  assign(prepared, { turn: 6, positions, markers: [] });
  store.getState().endTurn();
  if (hitIds().length !== 4) {
    throw new Error(
      `Сценарий 11: на конце хода 6 Туман должен накрыть всё поле, задето ${hitIds().length}/4`,
    );
  }
}

// Нежить тоже получает урон Тумана у края и без Жизней убирается.
{
  const prepared = prepare();
  // Разводим миниатюры по разным Гексонам с дистанцией 2.3.
  const far = centers.filter(center => Math.abs(edgeDistance(center) - 2.3) < 0.01);
  assign(prepared, {
    turn: 2,
    positions: far.slice(0, 4),
    markers: [{ ...prepared.marker, position: centerAt(-1, 0.1) }],
  });
  store.getState().endTurn();
  const marker = store
    .getState()
    .scenarioMarkers.find(item => item.kind === 'undead');
  if (!marker || marker.hp !== 18) {
    throw new Error('Сценарий 11: Смертоносный Туман не ранил Эфирную Нежить');
  }

  const prepared2 = prepare();
  assign(prepared2, {
    turn: 2,
    positions: far.slice(0, 4),
    markers: [{ ...prepared2.marker, position: centerAt(-1, 0.1), hp: 2 }],
  });
  store.getState().endTurn();
  if (
    store.getState().scenarioMarkers.some(item => item.kind === 'undead')
  ) {
    throw new Error('Сценарий 11: погибшая от Тумана Нежить осталась на поле');
  }
  if (
    store.getState().stats.player1.etherUndeadKills !== 1 ||
    store.getState().stats.player2.etherUndeadKills !== 1
  ) {
    throw new Error(
      'Сценарий 11: при равном нулевом уроне убийство Нежити Туманом должно дать по 1 зачёту',
    );
  }
}

// В конце хода Нежить бежит к ближайшей миниатюре и атакует.
{
  const prepared = prepare();
  const marker = prepared.marker;
  const target = grid.hexes.find(
    hex => hexDistance(hex, marker.position) === 5,
  )!;
  const units = prepared.units.map((unit, index) => ({
    ...unit,
    deployed: index === 0,
    reserve: index !== 0,
    position: index === 0 ? target : centers[index]!,
    hp: 100,
    maxHp: 100,
  }));
  assign(prepared, {
    turn: 1,
    positions: units.map(unit => unit.position),
    markers: [marker],
    units,
  });
  store.getState().endTurn();
  const moved = store
    .getState()
    .scenarioMarkers.find(item => item.kind === 'undead')!;
  if (hexDistance(moved.position, target) > 1) {
    throw new Error(
      `Сценарий 11: Нежить не добежала до цели (${hexKey(moved.position)} вместо соседнего Гекса)`,
    );
  }
  const logs = store.getState().logs.map(entry => entry.text);
  if (!logs.some(text => text.includes('Эфирная Нежить атакует'))) {
    throw new Error('Сценарий 11: Нежить не провела Удар Когтями');
  }
  if (!logs.some(text => text.includes('ядовитого урона'))) {
    throw new Error('Сценарий 11: Удар Когтями не помечен как ядовитый');
  }
}

// При равной дистанции цель выбирается случайно (бросок Инициативы).
{
  const prepared = prepare();
  const marker = prepared.marker;
  const adjacent = hexNeighbors(marker.position).filter(hex =>
    grid.hexes.some(item => hexKey(item) === hexKey(hex)),
  );
  const first = adjacent[0]!;
  const second = adjacent[1]!;
  const units = prepared.units.map((unit, index) => ({
    ...unit,
    deployed: index < 2,
    reserve: index >= 2,
    position: index === 0 ? first : index === 1 ? second : centers[index]!,
    hp: 100,
    maxHp: 100,
  }));
  const run = (random: number): string => {
    const oldRandom = Math.random;
    Math.random = () => random;
    try {
      assign(prepared, {
        turn: 1,
        positions: units.map(unit => unit.position),
        markers: [marker],
        units,
      });
      store.getState().endTurn();
      return (
        store
          .getState()
          .logs.map(entry => entry.text)
          .find(text => text.includes('Эфирная Нежить атакует')) ?? ''
      );
    } finally {
      Math.random = oldRandom;
    }
  };
  const firstPick = run(0);
  const secondPick = run(0.999);
  if (!firstPick.includes('«A»') || !secondPick.includes('«B»')) {
    throw new Error(
      `Сценарий 11: равная дистанция не разыгрывается случайно (${firstPick} / ${secondPick})`,
    );
  }
}

// Эфирная Нежить игнорирует Ментальный урон.
{
  const prepared = prepare();
  const marker = prepared.marker;
  const neighbor = hexNeighbors(marker.position).find(hex =>
    grid.hexes.some(item => hexKey(item) === hexKey(hex)),
  )!;
  const attacker = {
    ...prepared.units[0]!,
    deployed: true,
    reserve: false,
    position: neighbor,
    hp: 10,
    maxHp: 10,
    attackTiles: [mental],
  };
  store.setState({
    ...prepared.base,
    units: [attacker],
    deploymentZones: zones,
    scenarioMarkers: [marker],
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    turn: 1,
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  store.getState().beginActivation(attacker.id);
  store.getState().selectAction(mental.id);
  store.getState().selectAttackTarget(marker.id);
  store.getState().confirmAttack(marker.id);
  store.getState().confirmAttack(marker.id);
  const hp = store
    .getState()
    .scenarioMarkers.find(item => item.kind === 'undead')?.hp;
  if (hp !== 20) {
    throw new Error(
      `Сценарий 11: Ментальный урон снял Жизни Нежити (${hp}/20)`,
    );
  }
  if (
    !store
      .getState()
      .logs.some(entry => entry.text.includes('игнорирует Ментальный урон'))
  ) {
    throw new Error(
      `Сценарий 11: нет сообщения об иммунитете к Ментальному урону (${store
        .getState()
        .logs.map(entry => entry.text)
        .join(' | ')})`,
    );
  }
}

console.log(
  'OK: Сценарий 11 — Туман по ходам, яд, Эфирная Нежить, Удар Когтями и иммунитет',
);
