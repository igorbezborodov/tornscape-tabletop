import { useGameStore } from '../src/store/gameStore';
import {
  HEXSON_DIRS,
  hexKey,
  hexesOfHexson,
} from '../src/lib/hex';
import {
  whirlwindDirectionIndex,
  whirlwindSymbolPairFor,
} from '../src/lib/whirlwinds';
import type { DieFace, DieResult, HexCoord, Whirlwind } from '../src/types/game';

const store = useGameStore;
const die = (face: DieFace): DieResult => ({
  id: `test-${face}`,
  type: 'attack',
  face,
});
const blanks = [die('blank'), die('blank')];
const pairBlankBlank = whirlwindSymbolPairFor(blanks);

const samePair = (a: DieFace, b: DieFace) => {
  const first = whirlwindSymbolPairFor([die(a), die(b)]);
  const second = whirlwindSymbolPairFor([die(b), die(a)]);
  if (first.key !== second.key || first.offset !== second.offset) {
    throw new Error(`Пара ${a}+${b} зависит от порядка кубиков`);
  }
  return first;
};
const pairs = [
  samePair('success', 'success'),
  samePair('success', 'blank'),
  samePair('blank', 'blank'),
  samePair('critical', 'blank'),
  samePair('critical', 'critical'),
  samePair('critical', 'success'),
];
if (new Set(pairs.map(pair => pair.offset)).size !== 6) {
  throw new Error('Пары символов не образуют шесть разных сторон');
}
console.log('Пары символов:', pairs.map(pair => pair.label).join(' | '));

const successPair = pairs[0];
const directions = [0, 1, 2, 3, 4, 5].map(orientation =>
  whirlwindDirectionIndex(orientation, successPair),
);
if (new Set(directions).size !== 6) {
  throw new Error('Ориентация Вихря не сдвигает сторону «Успех + Успех»');
}
const blankPair = pairs[2];
const shifted = whirlwindDirectionIndex(0, blankPair);
const expectedShift = (whirlwindDirectionIndex(0, successPair) + 4) % 6;
if (shifted !== expectedShift) {
  throw new Error('Сторона «Ничего + Ничего» должна быть через две стороны');
}
console.log('Ориентация и пары символов: OK');

const makeWhirlwind = (
  id: string,
  orientation: number,
  position: HexCoord = { q: 0, r: 0 },
  extra: Partial<Whirlwind> = {},
): Whirlwind => ({
  id,
  position,
  etherCrystals: 3,
  allegiance: null,
  domain: null,
  orientation,
  ...extra,
});

const findSafeSetup = () => {
  const state = store.getState();
  const centers = state.hexsonCenters;
  for (let orientation = 0; orientation < 6; orientation += 1) {
    const direction = whirlwindDirectionIndex(orientation, pairBlankBlank);
    const destination = {
      q: HEXSON_DIRS[direction].q,
      r: HEXSON_DIRS[direction].r,
    };
    if (centers.has(hexKey(destination))) {
      return { orientation, direction, destination };
    }
  }
  throw new Error('Не найден безопасный стартовый Гексон для теста');
};

const startMovement = (whirlwinds: Whirlwind[], options: {
  scenario?: 'meetingEngagement' | 'etherealMaelstrom';
  maxHp?: number;
  initiativeWinner?: 'player1' | 'player2';
  terrainCoverAt?: HexCoord;
} = {}) => {
  store.getState().startGameWithRosters([], [], {
    scenario: options.scenario ?? 'meetingEngagement',
  });
  const terrain = new Map();
  if (options.terrainCoverAt) {
    for (const hex of hexesOfHexson(options.terrainCoverAt)) {
      terrain.set(hexKey(hex), { type: 'ruins', coverBonus: 0 });
    }
  }
  store.setState({
    phase: 'whirlwindMovement',
    whirlwinds,
    terrain,
    firstFinishedPlayer: 'player1',
    initiativeWinner: options.initiativeWinner ?? 'player1',
    currentPlayer: 'player1',
    whirlwindMovement: null,
    selectionStack: [],
    activation: null,
  });
  store.getState().startWhirlwindMovement();
};

const withBlankRoll = <T,>(run: () => T): T => {
  const originalRandom = Math.random;
  Math.random = () => 0.9;
  try {
    return run();
  } finally {
    Math.random = originalRandom;
  }
};

// 1. Движение на 1 Гексон и поворот после него.
const safe = findSafeSetup();
startMovement([makeWhirlwind('ww-test', safe.orientation)]);
let movement = store.getState().whirlwindMovement;
if (!movement || movement.activePlayer !== 'player1') {
  throw new Error('Фаза V должна начинаться с первого завершившего Активации');
}
if (movement.remainingIds.length !== 1) {
  throw new Error('В очереди Фазы V должен быть один Вихрь');
}
store.getState().selectWhirlwindForMovement('ww-test');
withBlankRoll(() => store.getState().rollWhirlwindMovement());
movement = store.getState().whirlwindMovement;
if (!movement?.pending) throw new Error('После броска нужен выбор поворота');
if (movement.pending.pair.key !== 'blankBlank') {
  throw new Error('Бросок 2 пустых кубиков должен дать пару «Ничего + Ничего»');
}
if (movement.pending.directionIndex !== safe.direction) {
  throw new Error('Направление движения не совпало с парой символов');
}
if (movement.pending.blockedBy !== null) {
  throw new Error('Свободный Гексон не должен блокировать движение');
}
const moved = store.getState().whirlwinds[0];
if (hexKey(moved.position) !== hexKey(safe.destination)) {
  throw new Error('Вихрь не переместился на 1 Гексон');
}
store.getState().rotateWhirlwindAfterMove(4);
if (store.getState().phase !== 'endOfTurn') {
  throw new Error('После последнего поворота Фаза V должна завершиться');
}
if (store.getState().whirlwinds[0]?.orientation !== 4) {
  throw new Error('Поворот Вихря не сохранился');
}
if (store.getState().whirlwindMovement) {
  throw new Error('Состояние Фазы V должно очищаться');
}
console.log('Движение и поворот: OK');

// 2. Объёмный Ландшафт блокирует движение, но поворот доступен.
startMovement([makeWhirlwind('ww-cover', safe.orientation)], {
  terrainCoverAt: safe.destination,
});
store.getState().selectWhirlwindForMovement('ww-cover');
withBlankRoll(() => store.getState().rollWhirlwindMovement());
movement = store.getState().whirlwindMovement;
if (movement?.pending?.blockedBy !== 'cover') {
  throw new Error('Объёмный Ландшафт должен блокировать Вихрь');
}
if (hexKey(store.getState().whirlwinds[0].position) !== '0,0') {
  throw new Error('Вихрь не должен входить в Объёмный Ландшафт');
}
store.getState().rotateWhirlwindAfterMove(2);
console.log('Блокировка Объёмным Ландшафтом: OK');

// 2б. Другой Вихрь блокирует движение.
startMovement([
  makeWhirlwind('ww-blocked', safe.orientation),
  makeWhirlwind('ww-blocker', 0, safe.destination),
]);
store.getState().selectWhirlwindForMovement('ww-blocked');
withBlankRoll(() => store.getState().rollWhirlwindMovement());
movement = store.getState().whirlwindMovement;
if (movement?.pending?.blockedBy !== 'whirlwind') {
  throw new Error('Другой Эфирный Вихрь должен блокировать движение');
}
store.getState().rotateWhirlwindAfterMove(safe.orientation);
console.log('Блокировка другим Вихрем: OK');

// 3. Игроки ходят по очереди; выбор Вихря обязателен.
const first = makeWhirlwind('ww-first', safe.orientation, { q: 0, r: 0 }, {
  skipNextMove: true,
});
const second = makeWhirlwind('ww-second', safe.orientation, { q: 6, r: 0 }, {
  skipNextMove: true,
});
startMovement([first, second]);
movement = store.getState().whirlwindMovement;
if (!movement || movement.remainingIds.length !== 2) {
  throw new Error('В Фазе V должны быть оба Вихря');
}
store.getState().rollWhirlwindMovement();
if (store.getState().whirlwindMovement?.pending) {
  throw new Error('Без выбора Вихря бросок не должен выполняться');
}
store.getState().selectWhirlwindForMovement(movement.remainingIds[0]);
withBlankRoll(() => store.getState().rollWhirlwindMovement());
store.getState().rotateWhirlwindAfterMove(
  store.getState().whirlwinds.find(item => item.id === movement.remainingIds[0])
    ?.orientation ?? 2,
);
movement = store.getState().whirlwindMovement;
if (!movement || movement.activePlayer !== 'player2') {
  throw new Error('После хода первого игрока должен ходить второй');
}
if (movement.remainingIds.length !== 1) {
  throw new Error('После хода одного Вихря должен остаться один');
}
store.getState().selectWhirlwindForMovement(movement.remainingIds[0]);
withBlankRoll(() => store.getState().rollWhirlwindMovement());
store.getState().rotateWhirlwindAfterMove(2);
if (store.getState().phase !== 'endOfTurn') {
  throw new Error('После двух Вихрей Фаза V должна завершиться');
}
console.log('Поочерёдные ходы игроков: OK');

// 4. Эфирный Смерч двигается дважды: победитель Инициативы и оппонент.
const maelstromSetup = (() => {
  const state = store.getState();
  const centers = state.hexsonCenters;
  for (let orientation = 0; orientation < 6; orientation += 1) {
    const direction = whirlwindDirectionIndex(orientation, pairBlankBlank);
    const destination = {
      q: HEXSON_DIRS[direction].q,
      r: HEXSON_DIRS[direction].r,
    };
    if (centers.has(hexKey(destination))) {
      return { orientation, destination };
    }
  }
  throw new Error('Не найдено место для Эфирного Смерча');
})();
startMovement(
  [
    makeWhirlwind(
      'ww-maelstrom',
      maelstromSetup.orientation,
      { q: 0, r: 0 },
      { isMaelstrom: true, initial: true },
    ),
  ],
  { scenario: 'etherealMaelstrom', initiativeWinner: 'player2' },
);
movement = store.getState().whirlwindMovement;
if (!movement || movement.activePlayer !== 'player2') {
  throw new Error('Смерч должен начинать с победителя Инициативы');
}
if (movement.remainingIds.length !== 2) {
  throw new Error('У Эфирного Смерча должно быть два движения');
}
for (let step = 0; step < 2; step += 1) {
  movement = store.getState().whirlwindMovement;
  if (!movement) throw new Error('Фаза V завершилась слишком рано');
  const expectedPlayer = step === 0 ? 'player2' : 'player1';
  if (movement.activePlayer !== expectedPlayer) {
    throw new Error(
      `Ожидался ход ${expectedPlayer}, получен ${movement.activePlayer}`,
    );
  }
  store.getState().selectWhirlwindForMovement(movement.remainingIds[0]);
  withBlankRoll(() => store.getState().rollWhirlwindMovement());
  const pending = store.getState().whirlwindMovement?.pending;
  if (!pending) throw new Error('Смерч не сделал бросок');
  store.getState().rotateWhirlwindAfterMove(
    store.getState().whirlwinds[0]?.orientation ?? 2,
  );
}
if (store.getState().phase !== 'endOfTurn') {
  throw new Error('После двух движений Смерча Фаза V должна завершиться');
}
console.log('Эфирный Смерч: два движения: OK');

console.log('OK whirlwind phase');
