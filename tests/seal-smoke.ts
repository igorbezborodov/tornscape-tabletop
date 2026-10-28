import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexKey, hexNeighbors, hexsonDistance } from '../src/lib/hex';

const store = useGameStore;
const build = (tag: string, names: string[] = ['Лидер', 'Воин']): RosterSelection => {
  const s = createEmptySelection(300);
  names.forEach((name, i) => s.units.push({ unitId: `${tag}-${i}`, slug: `${tag}-${i}`, name: `${name} ${tag}`, points: 100, limit: 1, weight: i, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-${i}` }));
  s.heroName = `${names[0]} ${tag}`;
  return s;
};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1', ['Лидер', 'Кефер'])), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const p1 = base.units.filter(u => u.player === 'player1');
const actor = p1[0]!;
const kefer = p1[1]!;
const bearer = base.units.find(u => u.player === 'player2')!;
const vortexes = base.whirlwinds.map(w => w.position);
const farHex = base.grid.find(h => vortexes.every(v => Math.max(Math.abs(h.q - v.q), Math.abs(h.r - v.r), Math.abs(h.q + h.r - v.q - v.r)) > 3));
if (!farHex) throw new Error('no far hex');
const nearHex = base.grid.find(h => hexsonDistance(h, farHex) === 2) ?? hexNeighbors(farHex)[0] ?? farHex;
const setup = (seedStock: boolean) => {
  const st = store.getState();
  const units = st.units.map(u => {
    if (u.id === actor.id) {
      return {
        ...u,
        position: farHex,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 10,
        maxHp: 10,
        stateMarkers: [],
        statuses: [],
        timeMarkers: 0,
        domain: 'rouna' as const,
        faithDomains: ['rouna' as const],
        equipment: seedStock
          ? [{ slug: 'seed_stock', name: 'Запас Семян', points: 1, discarded: false, action: { id: 'equip:seed_stock', name: 'Запас Семян', kind: 'equipment', timeCost: 1, range: 1, faithCost: { domain: 'rouna', amount: 1 } } }]
          : [],
        attackTiles: seedStock
          ? [...u.attackTiles.filter(tile => !tile.id.startsWith('equip:')), { id: 'equip:seed_stock', name: 'Запас Семян', kind: 'equipment', timeCost: 1, range: 1, faithCost: { domain: 'rouna', amount: 1 } }]
          : u.attackTiles.filter(tile => !tile.id.startsWith('equip:')),
      };
    }
    if (u.id === kefer.id) {
      return { ...u, name: 'Кефер', position: farHex, deployed: true, reserve: false, activated: true, hp: 10, maxHp: 10 };
    }
    if (u.id === bearer.id) {
      return {
        ...u,
        position: nearHex,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 10,
        maxHp: 10,
        equipment: [{ slug: 'seal_of_the_eradication_of_heresy', name: 'Печать Искоренения Ереси', points: 5, discarded: false }],
      };
    }
    return { ...u, position: nearHex, deployed: true, reserve: false, hp: 10, maxHp: 10 };
  });
  store.setState({
    units,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingFaithAction: null,
    sealResumeKey: null,
    pendingWhirlwindDomain: null,
    ethereal: { ...st.ethereal, deck: st.ethereal.deck, unreturned: [], draws: [], context: null, resolving: false },
    faithMarkers: { player1: 3, player2: 0 },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 2, noktiis: 2 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    matchFinished: false,
  });
  store.getState().beginActivation(actor.id);
};

const unitById = (id: string) => store.getState().units.find(u => u.id === id)!;
const sealDiscarded = () => unitById(bearer.id).equipment?.find(e => e.slug === 'seal_of_the_eradication_of_heresy')?.discarded === true;

// Seed Stock: accept seal, no summon, costs paid.
setup(true);
store.getState().selectAction('equip:seed_stock');
let s = store.getState();
console.log('actor tiles', unitById(actor.id).attackTiles.map(t => t.id), 'time', unitById(actor.id).timeMarkers, 'rouna', s.faithByDomain.player1.rouna);
console.log('seed pending', s.pendingFaithAction?.actionName, 'bearers', s.pendingFaithAction?.bearerIds, 'units', s.units.length);
console.log(s.logs.slice(0, 6).map(l => l.text).join(' | '));
if (!s.pendingFaithAction) throw new Error('seed seal prompt missing');
const beforeCount = s.units.length;
s.resolveFaithActionCancellation(bearer.id);
s = store.getState();
console.log('seed accepted: units', s.units.length, 'time', unitById(actor.id).timeMarkers, 'rouna', s.faithByDomain.player1.rouna, 'seal', sealDiscarded());
if (s.units.length !== beforeCount) throw new Error('seed summoned despite seal');
if (sealDiscarded() !== true) throw new Error('seal not discarded');
if (unitById(actor.id).timeMarkers !== 1) throw new Error('time cost not paid');
if (s.faithByDomain.player1.rouna !== 1) throw new Error('faith cost not paid');
if (!s.activation?.usage.actionIds.includes('equip:seed_stock')) throw new Error('action not marked used');

// Seed Stock: decline, summon, seal stays.
setup(true);
store.getState().selectAction('equip:seed_stock');
s = store.getState();
if (!s.pendingFaithAction) throw new Error('seed decline prompt missing');
s.resolveFaithActionCancellation('decline');
s = store.getState();
console.log('seed declined: units', s.units.length, 'seal', sealDiscarded(), 'time', unitById(actor.id).timeMarkers);
if (s.units.length <= beforeCount) throw new Error('seed not summoned on decline');
if (sealDiscarded()) throw new Error('seal consumed on decline');
if (unitById(actor.id).timeMarkers !== 1) throw new Error('time cost not paid on decline');

// Signal Device: accept seal, no reactivation, costs paid.
setup(false);
const st = store.getState();
store.setState({
  units: st.units.map(u => u.id === actor.id ? { ...u, timeMarkers: 3, equipment: [{ slug: 'signal_device', name: 'Сигнальный Прибор', points: 2, discarded: false, action: { id: 'equip:signal_device', name: 'Сигнальный Прибор', kind: 'equipment', timeCost: 3, range: 1, faithCost: { domain: 'noktiis', amount: 2 } } }], attackTiles: [...u.attackTiles.filter(tile => !tile.id.startsWith('equip:')), { id: 'equip:signal_device', name: 'Сигнальный Прибор', kind: 'equipment', timeCost: 3, range: 1, faithCost: { domain: 'noktiis', amount: 2 } }] } : u),
});
store.getState().selectAction('equip:signal_device');
s = store.getState();
console.log('signal pending', s.pendingFaithAction?.actionName, 'bearers', s.pendingFaithAction?.bearerIds);
if (!s.pendingFaithAction) throw new Error('signal seal prompt missing');
s.resolveFaithActionCancellation(bearer.id);
s = store.getState();
console.log('signal accepted: kefer activated', unitById(kefer.id).activated, 'noktiis', s.faithByDomain.player1.noktiis, 'seal', sealDiscarded());
if (unitById(kefer.id).activated !== true) throw new Error('signal reactivated despite seal');
if (s.faithByDomain.player1.noktiis !== 0) throw new Error('signal faith not paid');
console.log('OK seal of eradication');

// Signal Device: decline, Kefer reactivates, seal stays.
setup(false);
const st2 = store.getState();
store.setState({
  units: st2.units.map(u => u.id === actor.id
    ? { ...u, timeMarkers: 3, equipment: [{ slug: 'signal_device', name: 'Сигнальный Прибор', points: 2, discarded: false, action: { id: 'equip:signal_device', name: 'Сигнальный Прибор', kind: 'equipment', timeCost: 3, range: 1, faithCost: { domain: 'noktiis', amount: 2 } } }], attackTiles: [...u.attackTiles.filter(tile => !tile.id.startsWith('equip:')), { id: 'equip:signal_device', name: 'Сигнальный Прибор', kind: 'equipment', timeCost: 3, range: 1, faithCost: { domain: 'noktiis', amount: 2 } }] }
    : u.id === kefer.id ? { ...u, name: 'Кефер', activated: true, timeMarkers: 0 } : u),
});
store.getState().selectAction('equip:signal_device');
s = store.getState();
if (!s.pendingFaithAction) throw new Error('signal decline prompt missing');
s.resolveFaithActionCancellation('decline');
s = store.getState();
console.log('signal declined: kefer activated', unitById(kefer.id).activated, 'time', unitById(kefer.id).timeMarkers, 'seal', sealDiscarded());
if (unitById(kefer.id).activated !== false) throw new Error('signal not reactivated on decline');
if (unitById(kefer.id).timeMarkers !== 1) throw new Error('signal reactivation time wrong');
if (sealDiscarded()) throw new Error('seal consumed on signal decline');
console.log('OK signal decline');
