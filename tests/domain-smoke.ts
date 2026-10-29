import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';

const store = useGameStore;
const buildRoster = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  [{ name: 'Лидер', p: 120 }].forEach((x, i) => s.units.push({ unitId: `${tag}-${i}`, slug: `${tag}-${i}`, name: `${x.name} ${tag}`, points: x.p, limit: 1, weight: i, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `option-${tag}-${i}` }));
  s.heroName = `Лидер ${tag}`;
  return s;
};
const p1 = expandUnitsForBattle(buildRoster('p1'));
const p2 = expandUnitsForBattle(buildRoster('p2'));
store.getState().startGameWithRosters(p1, p2, { scenario: 'meetingEngagement' });
const base = store.getState();
const ww = base.whirlwinds[0]!;
const unit = base.units.find(u => u.player === 'player1')!;
store.setState({
  units: base.units.map(u => u.id === unit.id ? { ...u, position: ww.position, deployed: true, reserve: false, activated: false, hp: u.maxHp, stateMarkers: [], statuses: [], timeMarkers: 0, faithDomains: ['torgvar', 'rouna'], domain: 'torgvar' } : u),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: unit.player,
  activeUnitId: null,
  activation: null,
  ethereal: emptyEtherealState(),
  pendingWhirlwindDomain: null,
  whirlwindDomainOverride: null,
  pendingEtherealReactivation: null,
  matchFinished: false,
});
store.getState().beginActivation(unit.id);
let s = store.getState();
console.log('pending after begin:', s.pendingWhirlwindDomain?.domains, 'draws', s.ethereal.draws.length, 'override', s.whirlwindDomainOverride);
if (!s.pendingWhirlwindDomain) throw new Error('no domain prompt');
if (s.ethereal.draws.length !== 0) throw new Error('cards drawn before domain choice');
s.chooseWhirlwindDomain('rouna');
s = store.getState();
console.log('override after choose:', s.whirlwindDomainOverride, 'pending', s.pendingWhirlwindDomain);
console.log('vortex domain:', s.whirlwinds.find(w => w.id === ww.id)?.domain);
console.log('ethereal draws:', s.ethereal.draws.length, 'context domain:', s.ethereal.context?.domain);
for (let guard = 0; guard < 100; guard += 1) {
  const cur = store.getState();
  const req = [...cur.selectionStack].reverse().find(r => r.payload?.purpose === 'ethereal');
  if (req) { cur.chooseEtherealOption(req.options[0]!.id); continue; }
  // Кристальный Двойник ждёт защиты цели или завершения временной Активации.
  if (cur.ethereal.pendingAttack) { cur.resolveEtherealCopyAttack('defend'); continue; }
  if (cur.ethereal.copyActivation) { cur.finishActivation(); continue; }
  if (cur.ethereal.context) {
    throw new Error(
      `stuck ethereal: pending=${Boolean(cur.ethereal.pendingAttack)} copy=${Boolean(cur.ethereal.copyActivation)} stack=${cur.selectionStack.map(r => r.payload?.purpose ?? r.kind).join(',')}`,
    );
  }
  break;
}
s = store.getState();
const domain = s.whirlwinds.find(w => w.id === ww.id)?.domain;
if (domain && !['rouna', 'noktiis'].includes(domain)) throw new Error(`wrong stabilized domain ${domain}`);
console.log('OK multi-domain interaction');
console.log(s.logs.filter(l => l.step === 'Эфирные Явления').slice(0, 5).map(l => l.text).join('\n'));
