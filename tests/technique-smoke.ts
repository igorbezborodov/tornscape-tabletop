/**
 * «Техника»: игнорирует 1 некритический урон, иммунна к ментальному,
 * Кровотечению и Отравлению, не получает Панику, а против Оглушения,
 * Горения и Замедления бросает 1 Кубик Защиты.
 */
import { resolveAttack, type AttackContext } from '../src/lib/combat';
import { unitProperties } from '../src/lib/effects';
import { addStateMarker } from '../src/lib/stateMarkers';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
store.getState().startGameWithRosters(
  [{ id: 'tech', name: 'Техника', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 2, agility: 0 }, attackTiles: [], points: 50, isLeader: true }],
  [{ id: 'enemy', name: 'Враг', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 2, agility: 0 }, attackTiles: [], points: 50, isLeader: true }],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState().units.find(unit => unit.player === 'player1')!;
const techniqueUnit: Unit = {
  ...base,
  technique: true,
  abilities: [{ name: 'ТЕХНИКА', text: 'Техника.' }],
  keywords: [],
  size: 'infantry',
  hp: 10,
  maxHp: 10,
  defensePool: { defense: 2, agility: 0 },
  stateMarkers: [],
  statuses: [],
};

const properties = unitProperties(techniqueUnit);
if (!properties.immunities.includes('mental')) {
  throw new Error('«Техника» не получила иммунитет к ментальным источникам');
}
for (const marker of ['bleeding', 'poisoned', 'panic'] as const) {
  const result = addStateMarker(techniqueUnit, marker);
  if (result.applied) throw new Error(`«Техника» получила Маркер «${marker}»`);
}
const originalRandom = Math.random;
try {
  Math.random = () => 0; // Кубик Защиты: критический успех
  for (const marker of ['stunned', 'burning', 'slowed'] as const) {
    const result = addStateMarker(techniqueUnit, marker);
    if (result.applied) {
      throw new Error(`«Техника» не отменила Маркер «${marker}» при успехе Защиты`);
    }
  }
  Math.random = () => 0.9; // Кубик Защиты: пустая грань
  for (const marker of ['stunned', 'burning', 'slowed'] as const) {
    const result = addStateMarker(techniqueUnit, marker);
    if (!result.applied) {
      throw new Error(`«Техника» не получила Маркер «${marker}» при провале Защиты`);
    }
  }
} finally {
  Math.random = originalRandom;
}

const action = (overrides: Partial<ActionTile> = {}): ActionTile => ({
  id: 'technique-test', name: 'Тест', kind: 'meleeAttack', timeCost: 1,
  range: 1, damage: 1, damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 }, ...overrides,
});
const context = (overrides: Partial<AttackContext['defender']> = {}, tile = action()): AttackContext => ({
  action: tile,
  kind: 'melee',
  defender: {
    name: 'Техника',
    size: 'infantry',
    defensePool: { defense: 0, agility: 0 },
    maxHp: 10,
    technique: true,
    properties,
    ...overrides,
  },
});
const originalRandomForAttack = Math.random;
Math.random = () => 0.3; // красный кубик: обычный успех, без крита
try {
  const light = resolveAttack(context(), 'Техника');
  if (light.damageToDefender !== 0) {
    throw new Error(`«Техника» не проигнорировала 1 урон: ${light.damageToDefender}`);
  }
  const mental = resolveAttack(
    context({ technique: false }, action({ damage: 3, damageType: 'mental' })),
    'Техника',
  );
  if (mental.damageToDefender !== 0) {
    throw new Error(`«Техника» получила ментальный урон: ${mental.damageToDefender}`);
  }
} finally {
  Math.random = originalRandomForAttack;
}

console.log('technique-smoke: ok');
