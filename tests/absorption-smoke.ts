import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState, makeEtherealDraw } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { hexsonDistance } from '../src/lib/hex';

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
const far = base.grid.find(h => hexsonDistance(h, ww.position) > 2) ?? { q: 0, r: 0 };

const setup = (bearerPosition: { q: number; r: number }, equipmentPresent = true, card: 'wandering_fire' | 'air_circulation' = 'wandering_fire') => {
  const all = store.getState();
  const units = all.units.map(u =>
    u.id === unit.id
      ? {
          ...u,
          position: bearerPosition,
          deployed: true,
          reserve: false,
          activated: false,
          hp: 8,
          maxHp: 8,
          stateMarkers: [],
          statuses: [],
          timeMarkers: 0,
          equipment: equipmentPresent
            ? [{ slug: 'absorption_sphere', name: 'Сфера Поглощения', points: 2, effectText: 'Отменить негативный эффект Вихря.', discarded: false }]
            : [],
        }
      : { ...u, position: far, deployed: true, reserve: false, hp: 8, maxHp: 8 },
  );
  store.setState({
    units,
    whirlwinds: base.whirlwinds,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: unit.player,
    activeUnitId: null,
    activation: null,
    ethereal: {
      ...emptyEtherealState(),
      deck: [],
      unreturned: [],
      draws: [makeEtherealDraw(card, 'negative')],
      context: {
        unitId: unit.id,
        player: unit.player,
        whirlwindId: ww.id,
        whirlwindPosition: ww.position,
        source: 'researchSuccess',
        domain: 'torgvar',
        activeUnitId: undefined,
      },
      resolving: true,
    },
    pendingWhirlwindDomain: null,
    pendingEtherealReactivation: null,
    selectionStack: [],
    stats: { player1: { ...base.stats.player1 }, player2: { ...base.stats.player2 } },
    faithMarkers: { player1: 0, player2: 0 },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    matchFinished: false,
  });
};

const getUnit = () => store.getState().units.find(u => u.id === unit.id)!;
const sphereDiscarded = () => getUnit().equipment?.find(e => e.slug === 'absorption_sphere')?.discarded === true;

// 1) Prompt appears, no effect yet.
setup(ww.position);
store.getState().resolveNextEthereal();
let s = store.getState();
const req = [...s.selectionStack].reverse().find(r => r.payload?.purpose === 'ethereal');
if (!req || req.payload.stage !== 'absorption') throw new Error('absorption prompt missing');
const hpBefore = getUnit().hp;
console.log('prompt options:', req.options.map(o => o.label).join(' | '), 'hp', hpBefore);
if (hpBefore !== 8) throw new Error('effect applied before choice');

// 2) Decline -> effect applies, sphere remains.
s.chooseEtherealOption('decline');
s = store.getState();
console.log('after decline hp', getUnit().hp, 'discarded', sphereDiscarded(), 'context', Boolean(s.ethereal.context));
if (getUnit().hp !== 7) throw new Error('decline did not apply effect');
if (sphereDiscarded()) throw new Error('sphere consumed on decline');

// 3) Accept -> effect canceled, sphere discarded.
setup(ww.position);
store.getState().resolveNextEthereal();
s.chooseEtherealOption(unit.id);
s = store.getState();
console.log('after absorb hp', getUnit().hp, 'discarded', sphereDiscarded(), 'context', Boolean(s.ethereal.context));
if (getUnit().hp !== 8) throw new Error('effect applied despite absorption');
if (!sphereDiscarded()) throw new Error('sphere not discarded');

// 4) Out of range -> no prompt, effect applies.
setup(far, true, 'air_circulation');
store.getState().resolveNextEthereal();
s = store.getState();
console.log('out of range hp', getUnit().hp, 'prompt', s.selectionStack.some(r => r.payload?.purpose === 'ethereal'), 'context', Boolean(s.ethereal.context));
if (getUnit().hp !== 6) throw new Error('out of range effect not applied');
if (s.selectionStack.some(r => r.payload?.purpose === 'ethereal')) throw new Error('unexpected prompt out of range');
console.log('OK absorption sphere');
