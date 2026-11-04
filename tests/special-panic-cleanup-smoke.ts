/**
 * «Очищающий свет» и «Месса разрушения»: лечение союзников, стоимость и
 * отсутствие требования врагов для применения.
 */
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const cleanser: ActionTile = {
  id: 'test-cleanser',
  name: 'ОЧИЩАЮЩИЙ СВЕТ',
  kind: 'special',
  timeCost: 1,
  range: 0,
  description:
    'Стоимость: 3 золотых ромба · Все союзники в пределах Гексона теряют Маркеры Состояния. Все враги в пределах Гексона проходят Тест на Панику.',
};
const mass: ActionTile = {
  id: 'test-mass',
  name: 'МЕССА РАЗРУШЕНИЯ',
  kind: 'special',
  timeCost: 1,
  range: 0,
  description:
    'Враги в пределах 2 Гексонов проходят Тест на Панику, Союзники снимают Маркер Паника и Оглушение.',
};
const unit = (
  id: string,
  name: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'panic-cleanup',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 20,
  ...extra,
});

const store = useGameStore;
const setup = (tiles: ActionTile[], marker: 'poisoned' | 'panic') => {
  store.getState().startGameWithRosters(
    [
      unit('actor', 'Актёр', { attackTiles: tiles, faithDomains: ['torgvar'] }),
      unit('patient', 'Раненый'),
    ],
    [unit('enemy', 'Враг')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const actor = base.units.find(item => item.name === 'Актёр')!;
  const patient = base.units.find(item => item.name === 'Раненый')!;
  const enemy = base.units.find(item => item.name === 'Враг')!;
  const center = base.grid.find(hex => base.hexsonCenters.has(`${hex.q},${hex.r}`))!;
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
      position: center,
      stateMarkers: item.id === patient.id ? [marker] : [],
      timeMarkers: 2,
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
  return { actor, patient, enemy };
};

// «Очищающий свет» работает без врагов и списывает 3 золотые Веры.
{
  const { actor, patient, enemy } = setup([cleanser], 'poisoned');
  store.setState(state => ({
    ...state,
    units: state.units.filter(item => item.id !== enemy.id),
  }));
  store.getState().beginActivation(actor.id);
  store.getState().selectAction(cleanser.id);
  const state = store.getState();
  const healed = state.units.find(item => item.id === patient.id)!;
  const caster = state.units.find(item => item.id === actor.id)!;
  if (healed.stateMarkers.includes('poisoned')) {
    throw new Error('«Очищающий свет» не снял маркер с союзника');
  }
  if (state.faithByDomain.player1.torgvar !== 0) {
    throw new Error('«Очищающий свет» не списал 3 Веры');
  }
  if (caster.timeMarkers !== 2) {
    throw new Error(
      `«Очищающий свет» не списал Маркер Времени: ${caster.timeMarkers}; usage=${JSON.stringify(state.activation?.usage)}; logs=${state.logs.map(item => item.text).join(' | ')}`,
    );
  }
}

// «Месса разрушения» чистит союзника вне радиуса врагов.
{
  const { actor, patient } = setup([mass], 'panic');
  const base = store.getState();
  const enemy = base.units.find(item => item.name === 'Враг')!;
  const center = base.grid.find(hex => base.hexsonCenters.has(`${hex.q},${hex.r}`))!;
  const far = base.grid.find(
    hex =>
      base.hexsonCenters.has(`${hex.q},${hex.r}`) &&
      Math.abs(hex.q - center.q) + Math.abs(hex.r - center.r) > 12,
  ) ?? base.grid[base.grid.length - 1]!;
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === patient.id
        ? { ...item, position: far }
        : item,
    ),
  });
  store.getState().beginActivation(actor.id);
  store.getState().selectAction(mass.id);
  const state = store.getState();
  const healed = state.units.find(item => item.id === patient.id)!;
  if (healed.stateMarkers.includes('panic')) {
    throw new Error('«Месса разрушения» не сняла Панику с союзника вне радиуса');
  }
  if (state.units.find(item => item.id === enemy.id)!.hp > 10) {
    throw new Error('«Месса разрушения» не должна лечить врага');
  }
}

console.log('OK: «Очищающий свет» и «Месса разрушения»');
