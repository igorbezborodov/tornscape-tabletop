/**
 * Защищающийся должен получать окна Карт Богов не только «перед Защитой»,
 * но и после бросков Кубиков Защиты («Контрудар»), а также перед Защитой
 * союзника («Проворство», «Чемпион Смерти»).
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  attackTiles: [],
  points: 50,
});

const card = (
  slug: string,
  name: string,
  faithCost: number,
  domain: 'creation' | 'life' | 'death',
  conditionText: string,
  effectText: string,
): GodCardInput => ({
  slug,
  name,
  faithCost,
  domains: [domain],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText,
  effectText,
  imageUrl: null,
});

const counterattack = card(
  'counterattack',
  'Контрудар',
  2,
  'creation',
  'После совершения бросков кубиков Защиты.',
  'Успехи Кубиков Защиты считаются Критическими.',
);
const agility = card(
  'agility',
  'Проворство',
  2,
  'life',
  'Перед совершением броска кубиков для определения успеха Действия или Защиты союзной Миниатюрой.',
  '+3 зелёный кубик.',
);
const championOfDeath = card(
  'champion_of_death',
  'Чемпион Смерти',
  1,
  'death',
  'Перед совершением броска кубиков Союзной Миниатюрой.',
  '+1 красный, +1 чёрный, +1 зелёный кубик.',
);
const willOfLight = card(
  'will_of_light',
  'Воля Света',
  2,
  'creation',
  'Перед совершением броска кубиков Защиты.',
  'Миниатюра получает +2 от Атак с Видом Урона: Огонь, Холод, Электричество и Яд до конца Активации.',
);

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-defender', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

const stateFor = (
  phase: 'comparison' | 'attackerReroll',
  handCard: GodCardInput,
  domain: 'torgvar' | 'rouna' | 'noktiis',
  faith: number,
) => ({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 6,
    maxHp: 6,
  })),
  setupStage: 'complete' as const,
  phase: 'activation' as const,
  currentPlayer: 'player1' as const,
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [handCard] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: {
      torgvar: domain === 'torgvar' ? faith : 0,
      otraaks: 0,
      rouna: domain === 'rouna' ? faith : 0,
      noktiis: domain === 'noktiis' ? faith : 0,
    },
  },
  faithMarkers: { player1: 0, player2: faith },
  pendingAttackStage: {
    ctx: {
      action: {
        id: 'test-attack',
        name: 'Удар',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 2,
        pool: { attack: 3, mastery: 0, agility: 0 },
      },
      kind: 'melee',
      defender: {
        name: defender.name,
        size: defender.size,
        defensePool: defender.defensePool,
      },
    },
    targetName: defender.name,
    steps: [],
    attackDice: [
      { id: 'die-1', type: 'attack', face: 'success' },
      { id: 'die-2', type: 'attack', face: 'success' },
    ],
    defenseDice: [
      { id: 'def-1', type: 'defense', face: 'success' },
      { id: 'def-2', type: 'defense', face: 'blank' },
    ],
    phase,
    attackerId: attacker.id,
    targetId: defender.id,
  } as never,
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  godStack: [],
  logs: [],
  matchFinished: false,
} as never);

// 1. «Контрудар»: окно после бросков Кубиков Защиты.
useGameStore.setState(stateFor('comparison', counterattack, 'torgvar', 2));
useGameStore.getState().continueAttack(false);
let state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  !/Перед получением урона/.test(state.godReactionWindow.title)
) {
  throw new Error(
    `Окно «Контрудара» не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
const counterStatus = state.godCardStatus('counterattack');
if (!counterStatus.allowed) {
  throw new Error(`«Контрудар» заблокирован в окне: ${counterStatus.reason}`);
}
useGameStore.getState().prepareGodCard('counterattack');
useGameStore.getState().playGodCard();
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
state = useGameStore.getState();
if (!state.pendingAttackStage?.ctx.defenseSuccessesAsCriticals) {
  throw new Error('«Контрудар» не отметил успехи Защиты как критические');
}

// 2. «Проворство»: окно перед Защитой союзника.
useGameStore.setState(stateFor('attackerReroll', agility, 'rouna', 2));
useGameStore.getState().continueAttack(false);
state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  !/Перед Броском Защиты/.test(state.godReactionWindow.title)
) {
  throw new Error(
    `Окно «Проворства» не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
const agilityStatus = state.godCardStatus('agility');
if (!agilityStatus.allowed) {
  throw new Error(`«Проворство» заблокировано в окне: ${agilityStatus.reason}`);
}

// 3. «Чемпион Смерти»: то же окно перед Защитой союзника.
useGameStore.setState(
  stateFor('attackerReroll', championOfDeath, 'noktiis', 1),
);
useGameStore.getState().continueAttack(false);
state = useGameStore.getState();
if (state.godReactionWindow?.player !== 'player2') {
  throw new Error('Окно «Чемпиона Смерти» не открылось');
}
const championStatus = state.godCardStatus('champion_of_death');
if (!championStatus.allowed) {
  throw new Error(
    `«Чемпион Смерти» заблокирован в окне: ${championStatus.reason}`,
  );
}

// 4. «Воля Света» применяет +2 Защиты против стихий.
useGameStore.setState(stateFor('attackerReroll', willOfLight, 'torgvar', 3));
useGameStore.getState().continueAttack(false);
state = useGameStore.getState();
if (state.godReactionWindow?.player !== 'player2') {
  throw new Error('Окно «Воли Света» не открылось');
}
useGameStore.getState().prepareGodCard('will_of_light');
useGameStore.getState().playGodCard(defender.id);
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
state = useGameStore.getState();
const warded = state.units.find(item => item.id === defender.id);
if (
  !warded ||
  warded.defenseBonusVsType?.fire !== 2 ||
  warded.defenseBonusVsType?.cold !== 2 ||
  warded.defenseBonusVsType?.electric !== 2 ||
  warded.defenseBonusVsType?.poison !== 2
) {
  throw new Error(
    '«Воля Света» не дала +2 против стихий: ' +
      JSON.stringify(warded?.defenseBonusVsType),
  );
}

console.log('OK: окна после Защиты и перед Защитой союзника работают');
