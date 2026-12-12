import assert from 'node:assert/strict';
import { summonTemplates } from '../src/lib/summonTemplates';
import { useGameStore as store } from '../src/store/gameStore';

const mounted = {
  ...summonTemplates.kellantra,
  id: 'hero:kellantra_lindwurm',
  name: 'Келлантра с Линдвурмом',
  isLeader: true,
  points: 45,
  maxHp: 12,
  abilities: [{ name: 'ТРАНСФОРМАЦИЯ: КЕЛЛАНТРА, ЯРОСТЬ ЛЕСА', text: '' }],
};
store.getState().startGameWithRosters([mounted], [summonTemplates.kellantra], {
  scenario: 'meetingEngagement',
});
const initial = store.getState();
const units = initial.units.map(unit => ({ ...unit, deployed: true, reserve: false }));
const startPosition = () => store.setState({
  ...initial, units, phase: 'endOfTurn', setupStage: 'complete', turn: 6,
});
const damage = (amount: number) => {
  const target = store.getState().units.find(unit => unit.player === 'player1')!;
  store.setState({ pendingExternalDamage: {
    targetId: target.id, targetName: target.name, sourceName: 'Эфирное Явление',
    kind: 'fixed', damageType: 'ether', amount, attackDice: [], defenseDice: [],
  } });
  store.getState().resolveExternalDamage(null);
};
const checkLoss = (expected: number) => {
  store.getState().finishMatch();
  assert.equal(store.getState().stats.player2.lossesPoints, expected);
};

for (const [hp, expected] of [[5, 0], [4, 0], [3, 22]]) {
  startPosition();
  damage(12 - hp);
  checkLoss(expected);
}
startPosition();
damage(12);
const afterTransform = store.getState();
const onFoot = afterTransform.units.find(unit => unit.player === 'player1')!;
assert.ok(onFoot.transformed);
assert.equal(onFoot.hp, 4);
assert.equal(onFoot.points, 45);
checkLoss(22);

// Снимок прежней версии хранил цену пешей формы равной нулю.
store.getState().hydrateGame({
  ...afterTransform,
  units: afterTransform.units.map(unit => unit.id === onFoot.id ? { ...unit, points: 0 } : unit),
});
assert.equal(store.getState().units.find(unit => unit.id === onFoot.id)?.points, 45);
damage(10);
checkLoss(45);
