import {
  advanceStagedAttack,
  beginStagedAttack,
  resolveAttack,
  type AttackContext,
} from '../src/lib/combat';
import { cardActionToTile } from '../src/lib/rosterRules';
import type { ActionTile, DieResult } from '../src/types/game';

const sword: ActionTile = {
  id: 'test-parry-sword',
  name: 'Парирующий меч',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  parry: true,
};
const dice: DieResult[] = [
  { id: 'd1', type: 'attack', face: 'success' },
  { id: 'd2', type: 'attack', face: 'blank' },
];
const context: AttackContext = {
  action: sword,
  kind: 'melee',
  initialAttackDice: dice,
  parry: true,
  defender: {
    name: 'Защитник',
    size: 'infantry',
    defensePool: { defense: 0, agility: 0 },
    maxHp: 5,
  },
};

const parsedParry = cardActionToTile({
  id: 'parsed-parry',
  source: 'front',
  row: 1,
  sortOrder: 1,
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: ['Парирование'],
  text: null,
});
if (!parsedParry.parry) {
  throw new Error('Свойство «Парирование» не разобрано из карточки');
}
const parsedFirstStrike = cardActionToTile({
  id: 'parsed-first-strike',
  source: 'front',
  row: 1,
  sortOrder: 1,
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: ['Первый удар'],
  text: null,
});
if (!parsedFirstStrike.firstStrike) {
  throw new Error('Свойство «Первый удар» не разобрано из карточки');
}

const staged = beginStagedAttack(context, 'Защитник');
const afterAgility = advanceStagedAttack(staged, { skipAgility: true });
const resolve = resolveAttack(context, 'Защитник');
console.log(
  'parry steps',
  afterAgility.state.steps.map(step => step.title),
  resolve.steps.map(step => step.title),
);
if (!afterAgility.state.steps.some(step => step.title === 'Парирование')) {
  throw new Error('Парирование не сработало в пошаговой атаке');
}
if (!resolve.steps.some(step => step.title === 'Парирование')) {
  throw new Error('Парирование не сработало во Встречной Атаке');
}

const noParry = resolveAttack({ ...context, parry: false }, 'Защитник');
if (noParry.steps.some(step => step.title === 'Парирование')) {
  throw new Error('Парирование сработало без флага');
}

console.log('OK parry');
