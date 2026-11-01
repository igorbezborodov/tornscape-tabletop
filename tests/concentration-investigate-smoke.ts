import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexNeighbors } from '../src/lib/hex';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const store = useGameStore;

const investigateOnce = (concentration: number) => {
  store.getState().hydrateGame(saved);
  const base = store.getState();
  const unit = base.units.find(item => item.player === 'player1')!;
  const whirlwind = base.whirlwinds[0]!;
  const near = hexNeighbors(whirlwind.position)[0]!;
  store.setState({
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: unit.id,
    investigateWhirlwindId: whirlwind.id,
    selectionStack: [],
    pendingActionRoll: null,
    pendingWhirlwindDomain: null,
    pendingFaithAction: null,
    pendingAbilityChoice: null,
    ethereal: emptyEtherealState(),
    units: base.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            position: near,
            deployed: true,
            hp: 8,
            timeMarkers: 3,
            concentration,
            activated: true,
            stateMarkers: [],
            statuses: [],
          }
        : item,
    ),
    activation: {
      unitId: unit.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      targetConfirmed: false,
      counterOptions: [],
      pendingCounters: [],
      timeMarkers: 3,
      maxTimeMarkers: 3,
    },
  });
  store.getState().selectAction('test-investigate');
  return store.getState();
};

const without = investigateOnce(0);
const withoutDice = without.pendingActionRoll?.dice.filter(
  die => die.type === 'attack',
).length;
if (withoutDice !== 2) {
  throw new Error(`Исследование без Концентрации бросило ${withoutDice} кубиков, ожидалось 2`);
}

const withBonus = investigateOnce(1);
const withDice = withBonus.pendingActionRoll?.dice.filter(
  die => die.type === 'attack',
).length;
if (withDice !== 3) {
  throw new Error(`Исследование с Концентрацией бросило ${withDice} кубиков, ожидалось 3`);
}
if (!withBonus.logs.some(entry => /Концентрация/.test(entry.text))) {
  throw new Error('Концентрация не отмечена в журнале Исследования');
}

withBonus.continueActionRoll();
const resolved = store.getState();
const resolvedUnit = resolved.units.find(item => item.name === 'Игрок 1');
if (!resolvedUnit || resolvedUnit.concentration !== 0) {
  throw new Error('Концентрация не сброшена после Исследования');
}

console.log('OK: Концентрация добавляет кубик к Исследованию и сбрасывается');
