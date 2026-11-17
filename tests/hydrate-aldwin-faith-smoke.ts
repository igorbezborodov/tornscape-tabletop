/**
 * Старые сохранения Алдвина должны получать все четыре приверженности,
 * даже если в снимке остались только две.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const state = store.getState();
const snapshot = Object.fromEntries(
  Object.entries(state).filter(([, value]) => typeof value !== 'function'),
);
snapshot.units = state.units.map((unit, index) =>
  index === 0
    ? {
        ...unit,
        name: 'Алдвин Мортенсон Искатель Истины',
        faithDomains: ['otraaks', 'rouna'],
      }
    : unit,
);
snapshot.pendingWhirlwindDomain = {
  unitId: state.units[0]!.id,
  unitName: 'Алдвин Мортенсон Искатель Истины',
  domains: ['otraaks', 'rouna'],
};
store.getState().hydrateGame(snapshot);
const aldwin = store
  .getState()
  .units.find(unit => /^Алдвин/i.test(unit.name));
if (!aldwin) throw new Error('Алдвин не найден после загрузки');
const expected = ['torgvar', 'otraaks', 'rouna', 'noktiis'];
if (
  aldwin.faithDomains?.length !== 4 ||
  expected.some(domain => !aldwin.faithDomains?.includes(domain as never))
) {
  throw new Error(
    `После загрузки у Алдвина остались не все домены: ${JSON.stringify(aldwin.faithDomains)}`,
  );
}
const pendingDomain = store.getState().pendingWhirlwindDomain;
if (
  !pendingDomain ||
  pendingDomain.domains.length !== 4 ||
  expected.some(domain => !pendingDomain.domains.includes(domain as never))
) {
  throw new Error(
    `Окно выбора домена не обновилось: ${JSON.stringify(pendingDomain?.domains)}`,
  );
}
console.log('OK hydrate Aldwin faith');
