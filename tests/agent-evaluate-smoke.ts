import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import {
  evaluatePosition,
  expectedAttackValue,
  profileBonus,
} from '../src/agent/evaluate';
import type { ActionTile } from '../src/types/game';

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
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const state = store.getState();
const p1 = state.units.find(unit => unit.player === 'player1')!;
const p2 = state.units.find(unit => unit.player === 'player2')!;
const position = evaluatePosition(store.getState(), 'player1');
if (
  typeof position.vp !== 'number' ||
  position.material < 0 ||
  !Number.isFinite(position.total)
) {
  throw new Error('Оценка позиции не рассчитана');
}
const tile: ActionTile = {
  id: 'evaluate-attack',
  name: 'Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const value = expectedAttackValue(store.getState(), p1, p2, tile);
if (!(value > 0)) throw new Error('Ожидаемая ценность атаки не рассчитана');
const aggressive = profileBonus(
  {
    id: 'p',
    kind: 'attackTarget',
    player: 'player1',
    title: 'Цель',
    options: [],
    required: true,
  },
  { type: 'selectAttackTarget', targetId: p2.id },
  'aggressive',
);
if (!(aggressive > 0)) {
  throw new Error('Профиль aggressive не усиливает атаку');
}

console.log('OK: оценка позиции, урона и профиля');
