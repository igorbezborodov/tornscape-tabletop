import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);
const units = saved.units as Array<{ id: string; player: string }>;
const attacker = units.find(unit => unit.player === 'player1')!;
const defender = units.find(unit => unit.player === 'player2')!;
saved.pendingAttack = {
  attackerId: `${attacker.id}-doppelganger`,
  targetId: defender.id,
  attackerName: 'Копия «Игрок 1»',
  targetName: 'Игрок 2',
  result: {
    summary: 'Атака копии',
    steps: [],
    attackDice: [],
    defenseDice: [],
    damageToDefender: 0,
    damageToAttacker: 0,
  },
} as never;
saved.pendingAttackStage = { phase: 'comparison' } as never;
saved.ethereal = {
  ...saved.ethereal,
  copyActivation: null,
  pendingAttack: null,
};

useGameStore.getState().hydrateGame(saved);
const after = useGameStore.getState();
if (after.pendingAttack || after.pendingAttackStage) {
  throw new Error('Загрузка оставила окно атаки исчезнувшей копии');
}
if (!after.logs.some(entry => /Кристального Двойника/.test(entry.text))) {
  throw new Error('Загрузка не записала снятие окна копии');
}

console.log('OK: окно атаки исчезнувшей копии снимается при загрузке');
