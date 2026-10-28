import { createEmptySelection, expandUnitsForBattle, cardActionToTile, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { actionsFor } from '../src/lib/actions';
import { hexsonDistance } from '../src/lib/hex';
import type { ActionTile } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  s.units.push({ unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 120, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0` });
  s.heroName = `Лидер ${tag}`;
  return s;
};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const actor = base.units.find(u => u.player === 'player1')!;
const enemy = base.units.find(u => u.player === 'player2')!;
console.log('whirlwinds', base.whirlwinds);
const farHex = base.grid.find(h => base.whirlwinds.every(w => hexsonDistance(h, w.position) > 1.5))!;
const nearHex = base.grid.find(h => hexsonDistance(h, farHex) === 1 && base.whirlwinds.every(w => hexsonDistance(h, w.position) > 1.5))!;
const enemyFarHex = base.grid.find(h => hexsonDistance(h, farHex) > 2 && base.whirlwinds.every(w => hexsonDistance(h, w.position) > 1.5))!;

const burrow: ActionTile = { id: 'burrow', name: 'УЙТИ ПОД ЗЕМЛЮ', kind: 'burrow', timeCost: 2, range: 0 };
const surface: ActionTile = { id: 'surface', name: 'ВЫЙТИ НА ПОВЕРХНОСТЬ', kind: 'surface', timeCost: 1, range: 3 };
const concentrate: ActionTile = { id: 'concentrate', name: 'КОНЦЕНТРАЦИЯ', kind: 'concentrate', timeCost: 1, range: 0 };

// Card parsing.
const parsedBurrow = cardActionToTile({ id: 'b', name: 'УЙТИ ПОД ЗЕМЛЮ', kind: 'action', timeCost: 2, range: null, damage: null, damageType: null, pool: { attack: 0, mastery: 0, agility: 0 }, properties: [], text: '' } as any);
const parsedSurface = cardActionToTile({ id: 's', name: 'ВЫЙТИ НА ПОВЕРХНОСТЬ', kind: 'action', timeCost: 1, range: 3, damage: null, damageType: null, pool: { attack: 0, mastery: 0, agility: 0 }, properties: [], text: '' } as any);
console.log('parsed kinds', parsedBurrow.kind, parsedSurface.kind);
if (parsedBurrow.kind !== 'burrow' || parsedSurface.kind !== 'surface') throw new Error('action parsing failed');

const equipMark = (u: typeof actor) => ({ ...u, equipment: [{ slug: 'mark_wild_rage', name: 'Метка Дикой Ярости', points: 2, discarded: false }] });
const actorWithTiles = { ...equipMark(actor), position: farHex, deployed: true, reserve: false, activated: false, hp: 10, maxHp: 10, stateMarkers: [], statuses: [], timeMarkers: 0, attackTiles: [...actor.attackTiles, burrow, surface, concentrate] };
const surfaceTile = actionsFor(actorWithTiles).find(t => t.id === 'surface');
console.log('surface range with mark', surfaceTile?.range);
if (surfaceTile?.range !== 4) throw new Error('mark did not increase surface range');

console.log('actor size', actor.size, 'enemy size', enemy.size, 'far', farHex, 'near', nearHex);
const setup = (enemyPos: { q: number; r: number }) => {
  store.setState({
    units: store.getState().units.map(u => {
      if (u.id === actor.id) return actorWithTiles;
      if (u.id === enemy.id) return { ...u, position: enemyPos, deployed: true, reserve: false, activated: false, hp: 10, maxHp: 10 };
      return { ...u, position: farHex, deployed: true, reserve: false, hp: 10, maxHp: 10 };
    }),
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: null, activation: null, pendingFaithAction: null, pendingSurface: null,
    pendingWhirlwindDomain: null, ethereal: { ...store.getState().ethereal, draws: [], context: null, unreturned: [], resolving: false },
    matchFinished: false,
  });
  store.getState().beginActivation(actor.id);
};
const unit = () => store.getState().units.find(u => u.id === actor.id)!;

// Burrow -> underground, activation ends.
setup(enemyFarHex);
store.getState().selectAction('burrow');
let s = store.getState();
console.log('burrow:', unit().underground, 'activation', Boolean(s.activation), 'origin', unit().burrowOrigin);
if (!unit().underground) throw new Error('unit did not burrow');
if (s.activation) throw new Error('activation did not end after burrow');

// Next activation: only surface is allowed.
store.setState({
  units: store.getState().units.map(u => u.id === actor.id ? { ...u, activated: false, timeMarkers: 0 } : u),
  phase: 'activation', currentPlayer: 'player1', activation: null, activeUnitId: null,
});
store.getState().beginActivation(actor.id);
store.getState().selectAction('concentrate');
s = store.getState();
if (!s.logs[0]?.text.includes('Выйти на поверхность')) throw new Error('surface not enforced');
store.getState().selectAction('surface');
s = store.getState();
console.log('surface options', s.pendingSurface?.options.length, 'maxRange', Math.max(...(s.pendingSurface?.options ?? []).map(h => hexsonDistance(h, unit().burrowOrigin!))));
if (!s.pendingSurface) throw new Error('surface options missing');
const destination = s.pendingSurface.options.find(h => hexsonDistance(h, unit().burrowOrigin!) === 4);
if (!destination) throw new Error('surface range 4 missing');
s.resolveSurfacePlacement(destination);
s = store.getState();
console.log('surfaced:', unit().underground, 'time', unit().timeMarkers, 'pos', unit().position);
if (unit().underground) throw new Error('unit still underground');
if (unit().timeMarkers !== 1) throw new Error('surface time cost wrong');

// Battle Madness: non-melee blocked while enemy is in melee range.
setup(nearHex);
store.getState().selectAction('concentrate');
s = store.getState();
console.log('after concentrate', s.logs[0]?.text);
store.getState().selectAction('step');
s = store.getState();
console.log('battle madness log', s.logs[0]?.text);
if (!s.logs[0]?.text.includes('Боевое Безумие')) throw new Error('battle madness not enforced');
console.log('OK wild rage');
