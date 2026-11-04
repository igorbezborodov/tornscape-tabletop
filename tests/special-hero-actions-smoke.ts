/**
 * Новые геройские special-действия: «Вдохновение», «Исцеляющий Свет» и
 * «Восстановление» должны иметь обработчики и реальные эффекты.
 */
import heroCards from '../data/hero-cards.json';
import { cardActionToTile } from '../src/lib/rosterRules';
import {
  specialActionAvailable,
  useGameStore,
} from '../src/store/gameStore';
import {
  specialActionCategory,
  specialActionCost,
} from '../src/lib/specialActions';
import type {
  ActionTile,
  RosterUnitInput,
} from '../src/types/game';

const heroAction = (cardName: string, actionName: string): ActionTile => {
  const card = (heroCards as any).units.find(
    (item: any) => item.name === cardName,
  );
  if (!card) throw new Error(`Нет героя ${cardName}`);
  const action = (card.actions ?? []).find(
    (item: any) => item.name === actionName,
  );
  if (!action) throw new Error(`Нет действия ${actionName} у ${cardName}`);
  return cardActionToTile(action);
};

const inspirationBig = heroAction('Ричард Сердце Леогриффа', 'ВДОХНОВЕНИЕ');
const inspirationSmall = heroAction(
  'Ричард Первый Рыцарь',
  'ВДОХНОВЕНИЕ',
);
const healingLight = heroAction(
  'Брэйлон Освещающий Путь',
  'ИСЦЕЛЯЮЩИЙ СВЕТ',
);
const restoration = heroAction(
  'Келлантра, Ярость Леса с Линдвурмом',
  'ВОССТАНОВЛЕНИЕ',
);

if (specialActionCategory(inspirationBig) !== 'inspire') {
  throw new Error('«Вдохновение» не распознано');
}
if (specialActionCategory(healingLight) !== 'heal') {
  throw new Error('«Исцеляющий Свет» не распознан как Лечение');
}
if (specialActionCategory(restoration) !== 'restore') {
  throw new Error('«Восстановление» не распознано');
}
if (specialActionCost(inspirationBig)?.amount !== 3) {
  throw new Error('Неверная стоимость «Вдохновения» (большой Ричард)');
}
if (specialActionCost(inspirationSmall)?.amount !== 2) {
  throw new Error('Неверная стоимость «Вдохновения» (первый рыцарь)');
}
if (specialActionCost(inspirationSmall)?.variable !== undefined) {
  throw new Error('«Вдохновение» не должно быть переменной стоимостью');
}
if (specialActionCategory(healingLight) !== 'heal' || healingLight.range !== 1) {
  throw new Error('«Исцеляющий Свет» должен быть Лечением с дистанцией 1');
}
if (!specialActionCost(restoration)?.variable) {
  throw new Error('«Восстановление» должно иметь стоимость X');
}

const melee: ActionTile = {
  id: 'test-melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const unit = (
  id: string,
  name: string,
  attackTiles: ActionTile[],
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'hero-special',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles,
  points: 30,
  ...extra,
});

// «Вдохновение» большого Ричарда: все союзники, стоимость 3 Веры.
{
  const store = useGameStore;
  store.getState().startGameWithRosters(
    [
      unit('richard', 'Ричард', [inspirationBig, melee], {
        size: 'big',
        maxHp: 15,
        faithDomains: ['torgvar'],
        domain: 'torgvar',
      }),
      unit('ally', 'Союзник', [melee]),
    ],
    [unit('enemy', 'Враг', [melee])],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const richard = base.units.find(item => item.id.includes('richard'))!;
  const ally = base.units.find(item => item.id.includes('ally'))!;
  const enemy = base.units.find(item => item.id.includes('enemy'))!;
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      position:
        item.id === richard.id
          ? base.grid[0]!
          : item.id === ally.id
            ? base.grid[1]!
            : base.grid[2]!,
    })),
    faithByDomain: {
      player1: { torgvar: 3, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 3, player2: 0 },
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const ready = store.getState();
  const richardNow = ready.units.find(item => item.id === richard.id)!;
  if (!specialActionAvailable(ready, richardNow, inspirationBig)) {
    throw new Error('«Вдохновение» недоступно при 3 Вере');
  }
  store.getState().beginActivation(richard.id);
  store.getState().selectAction(inspirationBig.id);
  const after = store.getState();
  const richardAfter = after.units.find(item => item.id === richard.id)!;
  const allyAfter = after.units.find(item => item.id === ally.id)!;
  if (after.faithByDomain.player1.torgvar !== 0) {
    throw new Error('«Вдохновение» не списало 3 Веры');
  }
  if (
    richardAfter.meleeAttackBonus !== 1 ||
    allyAfter.meleeAttackBonus !== 1 ||
    !richardAfter.inspiredUntilTurn ||
    !allyAfter.inspiredUntilTurn
  ) {
    throw new Error('«Вдохновение» не дало бонус всем союзникам');
  }
  if (after.units.find(item => item.id === enemy.id)?.inspiredUntilTurn) {
    throw new Error('«Вдохновение» затронуло врага');
  }
}

// «Исцеляющий Свет» должен лечить союзника через общий обработчик лечения.
{
  const store = useGameStore;
  store.getState().startGameWithRosters(
    [
      unit('breylon', 'Брэйлон', [healingLight, melee]),
      unit('patient', 'Раненый', [melee]),
    ],
    [unit('enemy2', 'Враг', [melee])],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const breylon = base.units.find(item => item.id.includes('breylon'))!;
  const patient = base.units.find(item => item.id.includes('patient'))!;
  const enemy = base.units.find(item => item.id.includes('enemy2'))!;
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      hp: item.id === patient.id ? 4 : item.hp,
      position:
        item.id === breylon.id
          ? base.grid[0]!
          : item.id === patient.id
            ? base.grid[1]!
            : base.grid[2]!,
    })),
    faithByDomain: {
      player1: { torgvar: 1, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const oldRandom = Math.random;
  Math.random = () => 0.1;
  try {
    store.getState().beginActivation(breylon.id);
    store.getState().selectAction(healingLight.id);
    let state = store.getState();
    if (state.pendingAbilityChoice?.id !== 'specialAction') {
      throw new Error('«Исцеляющий Свет» не открыл выбор цели');
    }
    store.getState().resolveAbilityChoice(patient.id);
    state = store.getState();
    if (!state.pendingActionRoll) {
      throw new Error('«Исцеляющий Свет» не открыл бросок');
    }
    store.getState().continueActionRoll();
  } finally {
    Math.random = oldRandom;
  }
  const healed = store.getState().units.find(item => item.id === patient.id)!;
  if (healed.hp <= 4) {
    throw new Error(`«Исцеляющий Свет» не вылечил: ${healed.hp}`);
  }
  if (store.getState().units.find(item => item.id === enemy.id)!.hp !== 10) {
    throw new Error('«Исцеляющий Свет» затронул врага');
  }
}

// «Восстановление»: X Веры списываются, X красных кубиков лечат самого героя.
{
  const store = useGameStore;
  store.getState().startGameWithRosters(
    [
      unit('kellantra', 'Келлантра', [restoration, melee], {
        size: 'big',
        maxHp: 12,
        faithDomains: ['rouna'],
        domain: 'rouna',
      }),
    ],
    [unit('enemy3', 'Враг', [melee])],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const kellantra = base.units.find(item => item.id.includes('kellantra'))!;
  const enemy = base.units.find(item => item.id.includes('enemy3'))!;
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      hp: item.id === kellantra.id ? 5 : item.hp,
      position:
        item.id === kellantra.id ? base.grid[0]! : base.grid[2]!,
    })),
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 3, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 3, player2: 0 },
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const ready = store.getState();
  const kellantraNow = ready.units.find(item => item.id === kellantra.id)!;
  if (!specialActionAvailable(ready, kellantraNow, restoration)) {
    throw new Error('«Восстановление» недоступно раненому герою');
  }
  const oldRandom = Math.random;
  Math.random = () => 0.1;
  try {
    store.getState().beginActivation(kellantra.id);
    store.getState().selectAction(restoration.id);
    const choice = store.getState().pendingAbilityChoice;
    if (!choice?.options.some(option => option.id === 'x:2')) {
      throw new Error('«Восстановление» не предложило X');
    }
    store.getState().resolveAbilityChoice('x:2');
    const rolling = store.getState();
    if (
      !rolling.pendingActionRoll ||
      rolling.pendingActionRoll.dice.length !== 2
    ) {
      throw new Error('«Восстановление» не бросило X красных кубиков');
    }
    if (rolling.faithByDomain.player1.rouna !== 1) {
      throw new Error('«Восстановление» не списало X Веры');
    }
    store.getState().continueActionRoll();
  } finally {
    Math.random = oldRandom;
  }
  const healed = store.getState().units.find(item => item.id === kellantra.id)!;
  if (healed.hp <= 5) {
    throw new Error(`«Восстановление» не вылечило: ${healed.hp}`);
  }
  if (store.getState().units.find(item => item.id === enemy.id)!.hp !== 10) {
    throw new Error('«Восстановление» затронуло врага');
  }
}

console.log('OK: геройские special-действия «Вдохновение», «Исцеляющий Свет» и «Восстановление»');
