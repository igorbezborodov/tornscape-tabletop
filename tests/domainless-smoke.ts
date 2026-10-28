import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  s.units.push({ unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 120, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0` });
  s.heroName = `Лидер ${tag}`;
  return s;
};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const ww = base.whirlwinds[0]!;
const unit = base.units.find(u => u.player === 'player1')!;
store.setState({
  units: base.units.map(u => u.id === unit.id ? { ...u, position: ww.position, deployed: true, reserve: false, activated: false, hp: u.maxHp, stateMarkers: [], statuses: [], timeMarkers: 0, faithDomains: [], domain: 'torgvar' } : u),
  whirlwinds: base.whirlwinds.map(w => w.id === ww.id ? { ...w, domain: null } : w),
  setupStage: 'complete', phase: 'activation', currentPlayer: unit.player, activeUnitId: null, activation: null,
  ethereal: emptyEtherealState(), pendingWhirlwindDomain: null, whirlwindDomainOverride: null, pendingEtherealReactivation: null, matchFinished: false,
});
store.getState().beginActivation(unit.id);
let s = store.getState();
for (let i = 0; i < 20; i++) {
  const req = [...s.selectionStack].reverse().find(r => r.payload?.purpose === 'ethereal');
  if (req) { s.chooseEtherealOption(req.options[0]!.id); s = store.getState(); continue; }
  break;
}
const after = s.whirlwinds.find(w => w.id === ww.id)?.domain;
console.log('pending', s.pendingWhirlwindDomain, 'vortex domain', after);
console.log('stabilization logs:', s.logs.filter(l => l.text.includes('Стабилизация')).map(l => l.text));
if (after !== null) throw new Error('domainless unit stabilized vortex');
if (s.whirlwinds.find(w => w.id === ww.id)?.allegiance) throw new Error('vortex allegiance changed');
console.log('OK: vortex stayed neutral');
