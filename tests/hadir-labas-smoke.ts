/**
 * «Хадир-Лабас»: в начале Активации миниатюра получает 1 дополнительный
 * Маркер Времени, но общий максимум остаётся 3.
 */
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'hadir-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const unit = (id: string, withHadir: boolean): RosterUnitInput => ({
  id,
  name: withHadir ? 'Хадрам Пустынный Хафазир' : 'Обычный Боец',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: withHadir
    ? [
        {
          name: 'ХАДИР-ЛАБАС',
          text: 'В начале активации получает 1 дополнительный Маркер Времени.',
        },
      ]
    : [],
});

const timeMarkersFor = (withHadir: boolean, startMarkers = 0): number => {
  const store = useGameStore;
  const roster = [unit('subject', withHadir)];
  store.getState().startGameWithRosters(roster, [unit('enemy', false)], {
    scenario: 'meetingEngagement',
    hazard: 'none',
  });
  const base = store.getState();
  const subject = base.units.find(item => item.player === 'player1')!;
  const enemy = base.units.find(item => item.player === 'player2')!;
  const plain = base.grid.find(
    hex => !base.terrain.has(`${hex.q},${hex.r}`),
  )!;
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    units: base.units.map(item => ({
      ...item,
      deployed: item.player === 'player1',
      reserve: false,
      activated: false,
      dead: false,
      hp: item.maxHp,
      position: item.id === subject.id ? plain : { q: 40, r: -40 },
      stateMarkers: [],
      timeMarkers: item.id === subject.id ? startMarkers : 0,
    })),
    activation: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  store.getState().beginActivation(subject.id);
  const state = store.getState();
  const activated = state.units.find(item => item.id === subject.id)!;
  const markerLog = state.logs.find(entry => entry.text.includes('Маркера Времени'));
  if (!markerLog) throw new Error('Нет записи о выдаче Маркеров Времени');
  const mentionsHadir = markerLog.text.includes('Хадир-Лабас');
  if (withHadir && !mentionsHadir) {
    throw new Error('В журнале нет пояснения о бонусе «Хадир-Лабас»');
  }
  if (!withHadir && mentionsHadir) {
    throw new Error('Обычная миниатюра получила пояснение «Хадир-Лабас»');
  }
  return activated.timeMarkers;
};

const withHadir = timeMarkersFor(true);
if (withHadir !== 3) {
  throw new Error(`«Хадир-Лабас» дал ${withHadir} Маркера Времени вместо 3`);
}
const withoutHadir = timeMarkersFor(false);
if (withoutHadir !== 2) {
  throw new Error(`Обычная активация дала ${withoutHadir} Маркера Времени вместо 2`);
}
const capped = timeMarkersFor(true, 3);
if (capped !== 3) {
  throw new Error(`Максимум Маркеров Времени превышен: ${capped}`);
}

console.log('hadir-labas-smoke: ok');
