/**
 * «Заклятый Враг» проверяет не только ключевые слова, но и состояние цели:
 *  - «Отравленный» — цель с Маркером Отравления;
 *  - «Раненый» — цель с неполным запасом Жизней;
 *  - «Демон» — цель с соответствующим ключевым словом.
 */
import { compileAbilityEffects } from '../src/lib/abilities';
import { effectOperationsFor } from '../src/lib/effectRuntime';
import { attackForecastFor, useGameStore } from '../src/store/gameStore';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type {
  ActionTile,
  StateMarker,
  UnitAbilityInfo,
} from '../src/types/game';

const store = useGameStore;
const unit = (id: string) => ({
  id,
  name: id,
  size: 'infantry' as const,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [] as string[],
  abilities: [] as UnitAbilityInfo[],
  equipment: [],
});

store.getState().startGameWithRosters(
  [unit('vindicator')],
  [unit('target')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(item => item.player === 'player1')!;
const targetBase = base.units.find(item => item.player === 'player2')!;
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const attackTile: ActionTile = {
  id: 'vendetta-strike',
  name: 'Тестовая атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 3, mastery: 1, agility: 0 },
};

const prepare = (options: {
  ability: UnitAbilityInfo;
  markers?: StateMarker[];
  hp?: number;
  keywords?: string[];
}): void => {
  const attacker = {
    ...attackerBase,
    position: center,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    stateMarkers: [],
    statuses: [],
    keywords: [],
    abilities: [options.ability],
    effects: compileAbilityEffects([options.ability]),
    attackTiles: [attackTile],
    equipment: [],
    equipmentBonuses: undefined,
    properties: undefined,
    defenseBonus: 0,
    timeMarkers: 2,
    activated: false,
  };
  const target = {
    ...targetBase,
    position: targetHex,
    deployed: true,
    reserve: false,
    hp: options.hp ?? 10,
    maxHp: 10,
    stateMarkers: options.markers ?? [],
    statuses: [],
    keywords: options.keywords ?? [],
    abilities: [],
    effects: [],
    attackTiles: [],
    equipment: [],
    equipmentBonuses: undefined,
    properties: undefined,
    defensePool: { defense: 1, agility: 0 },
    defenseBonus: 0,
    timeMarkers: 2,
    activated: false,
  };
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === attacker.id
        ? attacker
        : item.id === target.id
          ? target
          : item,
    ),
    terrain: new Map(),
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
      selectedActionId: attackTile.id,
      selectedTargetId: target.id,
      targetConfirmed: true,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
      startPosition: center,
      startOrientation: 0,
    },
    pendingAttackStage: null,
    pendingStep11: null,
    defenseChoice: 'defend',
    matchFinished: false,
  });
};

const attackPool = () => attackForecastFor(store.getState())!.attack;
const poisoned: UnitAbilityInfo = {
  name: 'ЗАКЛЯТЫЙ ВРАГ: ОТРАВЛЕННЫЙ',
  text: 'Совершая Атаку по Миниатюре, имеющей Маркер Отравлен, добавьте +1 красный кубик.',
};
const wounded: UnitAbilityInfo = {
  name: 'ЗАКЛЯТЫЙ ВРАГ: РАНЕНЫЙ',
  text: 'Совершая Атаку по Миниатюре с неполным запасом Жизней, добавьте +1 красный кубик.',
};
const demon: UnitAbilityInfo = {
  name: 'ЗАКЛЯТЫЙ ВРАГ: ДЕМОН',
  text: 'Совершая Атаку по Миниатюре с ключевым словом Демон, добавьте +1 чёрный кубик.',
};

prepare({ ability: poisoned, markers: ['poisoned'] });
let pool = attackPool();
if (pool.attack !== 4) {
  throw new Error(`«Отравленный» не дал +1 кубик Атаки: ${JSON.stringify(pool)}`);
}

prepare({ ability: poisoned, markers: [] });
pool = attackPool();
if (pool.attack !== 3) {
  throw new Error(`«Отравленный» сработал без Маркера: ${JSON.stringify(pool)}`);
}

prepare({ ability: poisoned, markers: ['burning'] });
pool = attackPool();
if (pool.attack !== 3) {
  throw new Error(`«Отравленный» сработал от чужого Маркера: ${JSON.stringify(pool)}`);
}

prepare({ ability: wounded, hp: 7 });
pool = attackPool();
if (pool.attack !== 4) {
  throw new Error(`«Раненый» не дал +1 кубик Атаки: ${JSON.stringify(pool)}`);
}

prepare({ ability: wounded, hp: 10 });
pool = attackPool();
if (pool.attack !== 3) {
  throw new Error(`«Раненый» сработал у цели с полным здоровьем: ${JSON.stringify(pool)}`);
}

prepare({ ability: demon, keywords: ['Демон'] });
pool = attackPool();
if (pool.mastery !== 2) {
  throw new Error(`«Демон» не дал +1 кубик Мастерства: ${JSON.stringify(pool)}`);
}

prepare({ ability: demon, keywords: ['Человек'] });
pool = attackPool();
if (pool.mastery !== 1) {
  throw new Error(`«Демон» сработал от чужого ключевого слова: ${JSON.stringify(pool)}`);
}

// Проверка самого разбора: Маркер должен попасть в условие эффекта.
const effects = compileAbilityEffects([poisoned]);
if (effects[0]?.condition?.stateMarker !== 'poisoned') {
  throw new Error('«Отравленный» не преобразован в условие по Маркеру');
}
const operations = effectOperationsFor(effects, {
  trigger: 'onAttackRoll',
  targetStateMarkers: ['poisoned'],
});
if (!operations.some(operation => operation.op === 'pool' && operation.pool === 'attack')) {
  throw new Error('Условие по Маркеру не добавило операцию атаки');
}

console.log('OK: «Заклятый Враг» учитывает Маркеры, ранение и ключевые слова');
