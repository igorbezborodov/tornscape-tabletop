/**
 * Эффекты Вихря:
 *  - Исследование и Попадание в Вихрь — разные источники: если Миниатюра
 *    исследовала Вихрь и ещё попала в него, эффекты играются оба раза;
 *  - несколько Попаданий в один Вихрь за Активацию (старт и конец Активации)
 *    дают эффект только один раз.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexesOfHexson, hexKey } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { Unit, Whirlwind } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 20,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
    domain: 'torgvar',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const sources = Array.from({ length: 8 }, () => 'source' as const);

const setup = (): {
  target: Whirlwind;
  researcher: Unit;
  inside: { q: number; r: number };
} => {
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const center = [...base.hexsonCenters]
    .map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    })
    .find(hex =>
      hexesOfHexson(hex).some(cell =>
        base.grid.some(item => hexKey(item) === hexKey(cell)),
      ),
    )!;
  const inside = hexesOfHexson(center).find(cell =>
    base.grid.some(item => hexKey(item) === hexKey(cell)),
  )!;
  const target = createWhirlwind(center, {
    etherCrystals: 3,
    domain: 'torgvar',
  });
  const researcher = base.units.find(item => item.player === 'player1')!;
  const enemy = base.units.find(item => item.player === 'player2')!;
  const far = base.grid.find(
    hex => hexKey(hex) !== hexKey(inside) && hexKey(hex) !== hexKey(center),
  )!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === researcher.id
        ? {
            ...item,
            position: inside,
            deployed: true,
            reserve: false,
            hp: 20,
            maxHp: 20,
            timeMarkers: 2,
            activated: false,
            stateMarkers: [],
            statuses: [],
            faithDomains: ['torgvar'],
            domain: 'torgvar',
          }
        : item.id === enemy.id
          ? {
              ...item,
              position: far,
              deployed: true,
              reserve: false,
              hp: 20,
              maxHp: 20,
            }
          : item,
    ),
    terrain: new Map(),
    whirlwinds: [target],
    ethereal: {
      ...emptyEtherealState(),
      deck: sources,
      unreturned: [],
    },
    scenarioMarkers: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    selectionStack: [],
    pendingWhirlwindDomain: null,
    whirlwindDomainOverride: null,
    pendingActionRoll: null,
    logs: [],
    matchFinished: false,
  });
  return { target, researcher: store.getState().units.find(item => item.id === researcher.id)!, inside };
};

const effectBatches = (): number =>
  store
    .getState()
    .logs.filter(entry => entry.text.includes('Карты Эфирных Явлений:')).length;

const drainEthereal = () => {
  for (let step = 0; step < 20; step += 1) {
    if (!store.getState().ethereal.context) return;
    store.getState().resolveNextEthereal();
  }
  if (store.getState().ethereal.context) {
    throw new Error('Карты Эфирных Явлений не разрешились');
  }
};

// 1. Старт и конец Активации в одном Вихре — одно Попадание.
{
  const { target, researcher } = setup();
  store.getState().beginActivation(researcher.id);
  let state = store.getState();
  if (!state.activation?.whirlwindHits?.includes(target.id)) {
    throw new Error('Старт Активации в Вихре не дал Попадания');
  }
  drainEthereal();
  const beforeFinish = effectBatches();
  store.getState().finishActivation();
  state = store.getState();
  if (effectBatches() !== beforeFinish) {
    throw new Error('Повторное Попадание в тот же Вихрь разыграло эффекты ещё раз');
  }
}

// 2. Исследование и Попадание — разные источники, эффекты играются дважды.
{
  const { target, researcher } = setup();
  store.getState().beginActivation(researcher.id);
  drainEthereal();
  const afterStart = effectBatches();
  if (afterStart !== 1) {
    throw new Error(`Ожидался один эффект старта, получено ${afterStart}`);
  }
  const state = store.getState();
  store.getState().selectAction('investigate');
  const afterSelect = store.getState();
  const request = [...afterSelect.selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'investigateWhirlwind');
  if (request) {
    store.getState().chooseInvestigateWhirlwind(target.id);
  }
  const rolling = store.getState();
  if (rolling.pendingActionRoll) {
    store.setState({
      pendingActionRoll: {
        ...rolling.pendingActionRoll,
        dice: [{ id: 'fixed-success', type: 'attack', face: 'success' }],
      },
    });
    store.getState().continueActionRoll();
  }
  const afterInvestigate = effectBatches();
  if (afterInvestigate !== 2) {
    throw new Error(
      `Исследование после Попадания не разыграло второй эффект: ${afterInvestigate}`,
    );
  }
  const finalState = store.getState();
  if (
    (finalState.activation?.whirlwindHits ?? []).filter(
      id => id === target.id,
    ).length !== 1
  ) {
    throw new Error('Исследование ошибочно добавило повторное Попадание');
  }
}

console.log('OK: источники эффектов Вихря');
