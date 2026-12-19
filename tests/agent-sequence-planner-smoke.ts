/**
 * Полный перебор атак: за один бюджет Маркеров Времени план добивает
 * несколько целей, а урон учитывает арку Защиты Большой миниатюры —
 * след и ориентация меняют ожидаемый результат удара.
 */
import {
  activationBudget,
  describeSequencePlan,
  enemyThreat,
  replyLaw,
  expectedDamageOf,
  planAttackSequence,
} from '../src/agent/sequence';
import {
  exchangeValue as expectedLoss, fieldCell, riskWeight, lossWeightFor, enemyProfileFor, activationCombination, agentRoute, counterRisk, freeAttackRisk, positionRisk, squadFirePlan, tradeValue,
} from '../src/agent/tactics';
import { combineDamage, forecast, damageLaw } from '../src/agent/odds';
import { lookaheadBonus } from '../src/agent/evaluate';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { hexKey, hexNeighbors, hexsonNeighbors, hexsonStepDistance } from '../src/lib/hex';
import { defenseArcFor } from '../src/lib/technique';
import { MAX_TURNS, useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'planner-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
  hp = 10,
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'planner-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: player === 'player1'
    ? [melee, { ...melee, id: 'fast', name: 'Быстрый удар', fastAttack: true }]
    : [melee],
  points: 50,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-attacker', 'player1')],
    [unit('p2-first', 'player2'), unit('p2-second', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const valid = new Set(base.grid.map(hexKey));
const center = base.grid.find(
  hex =>
    hexNeighbors(hex).filter(neighbor => valid.has(hexKey(neighbor))).length >=
    3,
)!;
if (!center) throw new Error('Не найден Гекс с тремя соседями');
const around = hexNeighbors(center).filter(hex => valid.has(hexKey(hex)));
const attackerBase = base.units.find(item => item.player === 'player1')!;
const enemies = base.units.filter(item => item.player === 'player2');

const withUnits = (hp: number) =>
  useGameStore.setState({
    ...base,
    units: base.units.map(item => {
      const enemyIndex = enemies.findIndex(enemy => enemy.id === item.id);
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: enemyIndex >= 0 ? hp : 10,
        maxHp: 10,
        timeMarkers: 3,
        position:
          enemyIndex === 0
            ? around[0]!
            : enemyIndex === 1
              ? around[1]!
              : center,
      };
    }),
    terrain: new Map(),
    smokeCharges: [],
    whirlwinds: [],
    poisonClouds: [],
  } as never);

withUnits(2);
const state = useGameStore.getState();
const attacker = state.units.find(item => item.id === attackerBase.id)!;
const plan = planAttackSequence(
  state,
  attacker,
  attacker.position,
  attacker.timeMarkers,
);
if (plan.kills < 2) {
  throw new Error(
    `План не добил две цели за 3 Маркера Времени: ${JSON.stringify(plan)}`,
  );
}
if (plan.attackValue <= 0) {
  throw new Error('План не оценил добивания положительно');
}
if (plan.sequence.length < 2) {
  throw new Error('План не сохранил порядок ударов для отладки');
}
if (!describeSequencePlan(state, plan).includes('Целей с шансом добивания ≥50%: 2')) {
  throw new Error('Отладочный разбор плана не показывает добитые цели');
}

const single = { ...attacker, attackTiles: [melee] };
const singleState = { ...state, units: [single, ...state.units.filter(u => u.player === 'player2')] };
const once = planAttackSequence(singleState, single, center, 3);
if (once.kills !== 1 || once.sequence.length !== 1) {
  throw new Error('План повторил обычную атаку за одну активацию');
}
if (new Set(plan.sequence.map(step => step.tileId)).size !== 2) {
  throw new Error('Для второго добивания нужна отдельная быстрая атака');
}
const slow = { ...melee, id: 'slow', name: 'Мощный удар', damage: 6, timeCost: 2 };
const expensive = { ...melee, id: 'costly', name: 'Долгий удар', damage: 12, timeCost: 3 };
const mixed = { ...single, attackTiles: [expensive, slow, melee], timeMarkers: 0 };
const budget = activationBudget(mixed);
const affordable = planAttackSequence({ ...singleState }, mixed, center, budget);
if (budget !== 2 || affordable.sequence.some(step => step.tileId === 'costly') ||
    affordable.sequence.length !== 1) {
  throw new Error('Планировка не учитывает бюджет или лимит обычных атак');
}
const priority = planAttackSequence({ ...singleState }, mixed, center, 1, { firstTileId: melee.id });
if (priority.sequence[0]?.tileId !== melee.id) {
  throw new Error('Потеряна доступная атака с меньшим уроном');
}
const victim = state.units.find(item => item.id === enemies[0]!.id)!;
const closeTo = (actual: number, expected: number) => {
  if (Math.abs(actual - expected) > 1e-9 || !Number.isFinite(actual)) {
    throw new Error(`Ожидалось ${expected}, получено ${actual}`);
  }
};
const law = damageLaw(state, single, victim, melee);
closeTo(forecast(law, 3).kill, 4 / 9);
closeTo(forecast(law, 2).kill, 8 / 9);
closeTo(forecast(law, 2).dealt, 16 / 9);
closeTo(forecast(combineDamage(law, law), 5).kill, 16 / 27);
const oneDie = { ...melee, pool: { attack: 1, mastery: 0, agility: 0 } };
const defended = { ...victim, defensePool: { defense: 1, agility: 0 } };
// Обычный успех проходит при пустой защите, крит — при любой, кроме критической.
closeTo(forecast(damageLaw(state, single, defended, oneDie), 2).kill, 14 / 36);
closeTo(forecast(damageLaw(state, single, defended, { ...oneDie, relic: true }), 2).kill, 15 / 36);
closeTo(forecast(damageLaw(state, single, victim, {
  ...oneDie, pool: { ...oneDie.pool, mastery: 1 },
}), 4).kill, 2 / 9);
closeTo(forecast(damageLaw(state, single, victim, {
  ...oneDie, pool: { ...oneDie.pool, agility: 1 },
}), 2).kill, 20 / 27);
const risky = { ...oneDie, id: 'risky', damage: 4 };
const chooser = { ...single, attackTiles: [risky, melee] };
// Средний урон одинаковый, против 2 жизней надёжнее два кубика, против 3 — один.
for (const hp of [2, 3]) {
  const board = { ...state, units: [chooser, { ...victim, hp }] };
  const first = planAttackSequence(board, chooser, center, 1).sequence[0];
  if (first?.tileId !== (hp === 2 ? melee.id : risky.id)) {
    throw new Error('Планировщик не различает разброс при равном среднем уроне');
  }
  closeTo(first.killChance, hp === 2 ? 8 / 9 : 2 / 3);
}
const unspent = { ...single, timeMarkers: 0, activated: false };
const risk = enemyThreat(state, unspent, victim);
const duplicate = { ...unspent, attackTiles: [melee, { ...melee, id: 'alternative' }] };
if (enemyThreat(state, { ...unspent, isItem: true }, victim) !== 0 ||
    risk <= 0 || risk !== enemyThreat(state, duplicate, victim) ||
    enemyThreat(state, { ...unspent, attackTiles: [expensive] }, victim) !== 0) {
  throw new Error('Угроза суммирует альтернативные или недоступные атаки');
}
const activationPriority = (hp: number) => lookaheadBonus(
  { ...singleState, units: singleState.units.map(unit =>
    unit.id === single.id ? { ...unit, hp } : unit,
  ) },
  { id: 'priority', kind: 'activationSelect', player: 'player1', title: '', options: [], required: true },
  { type: 'beginActivation', unitId: single.id }, 'hard', 'balanced',
);
if (activationPriority(1) <= activationPriority(10)) {
  throw new Error('Бот откладывает полезную активацию под угрозой добивания');
}
const reaction = { ...melee, id: 'reaction', reaction: true };
const reactOnly = { ...single, attackTiles: [reaction] };
if (planAttackSequence({ ...singleState }, reactOnly, center, 3).sequence.length) {
  throw new Error('План использует реакцию как обычную атаку');
}

// Арка Защиты Большой миниатюры: сзади защиты 0, спереди 3.
// Позиции берём по центрам Гексонов: у Гексов они «слипаются» в один
// центр, и направление удара не меняется.
const defender = state.units.find(item => item.id === enemies[0]!.id)!;
const parseCenter = (key: string) => {
  const [q, r] = key.split(',').map(Number);
  return { q: q!, r: r! };
};
const hexsonCenterKey = [...state.hexsonCenters].find(key => {
  const hex = parseCenter(key);
  return (
    hexsonNeighbors(hex).filter(neighbor =>
      state.hexsonCenters.has(hexKey(neighbor)),
    ).length >= 6
  );
});
if (!hexsonCenterKey) {
  throw new Error('Не найден Гексон с шестью соседями');
}
const hexsonCenter = parseCenter(hexsonCenterKey);
const hexsonAround = hexsonNeighbors(hexsonCenter).filter(neighbor =>
  state.hexsonCenters.has(hexKey(neighbor)),
);
const threeAway = [...state.hexsonCenters].map(parseCenter)
  .find(hex => hexsonStepDistance(hexsonCenter, hex) === 3)!;
const shooter = {
  ...unspent, position: hexsonCenter, movement: 2,
  attackTiles: [{ ...melee, kind: 'rangedAttack' as const, range: 1 }],
};
const distant = { ...victim, position: threeAway };
if (!threeAway || enemyThreat(state, shooter, distant) !== 0 ||
    enemyThreat(state, { ...shooter, movement: 7 }, distant) <= 0) {
  throw new Error('Возможность выстрела после Шага рассчитана в неверных единицах');
}
// Для добивания нужны два разных стрелка. Вторая плитка одного не даёт второй выстрел.
const firing = { ...shooter, attackTiles: [{ ...shooter.attackTiles[0]!, range: 4 }] };
const wing = { ...firing, id: 'wing', position: hexsonAround[1]! };
const exposed = { ...victim, id: 'exposed', hp: 5, maxHp: 10, position: threeAway };
const rival = { ...victim, id: 'rival', hp: 10, maxHp: 10, position: hexsonAround[0]!,
  attackTiles: firing.attackTiles };
const together = squadFirePlan({ ...state, units: [firing, wing, exposed, rival] }, 'player1');
if (together?.assignments.get(firing.id) !== exposed || together.assignments.get(wing.id) !== exposed) {
  throw new Error('Стрелки разделили огонь, хотя для добивания нужны оба');
}
closeTo(together.killChance, 16 / 27);
const formation = (extra: typeof rival) => enemyProfileFor({
  ...state, units: [wing, firing, exposed, rival, extra],
}, 'player1').formation;
if (formation({ ...rival, id: 'extra' }) !== 'ranged' ||
    formation({ ...rival, id: 'extra', attackTiles: [melee] }) !== 'assault' ||
    formation({ ...rival, id: 'extra', dead: true }) !== 'mixed' ||
    formation({ ...rival, id: 'extra', reserve: true }) !== 'mixed') {
  throw new Error('Профиль противника не соответствует действующим бойцам');
}
const nearPrize = { ...rival, hp: 2, points: 120, activated: true };
const closeFighter = { ...unspent, id: 'close', position: hexNeighbors(nearPrize.position)[0]! };
const mixedFire = squadFirePlan({ ...state, units: [wing, firing, closeFighter, nearPrize, exposed] }, 'player1');
if (mixedFire?.assignments.get(wing.id) !== exposed || mixedFire.assignments.get(firing.id) !== exposed) {
  throw new Error('Оба выстрела нужны дальней цели, ближнюю уже добивает союзник');
}
const farPrize = { ...exposed, hp: 2, points: 30, activated: true };
const sniper = { ...wing, timeMarkers: 2 };
const splitBoard = { ...state, units: [shooter, sniper, nearPrize, farPrize] };
const split = squadFirePlan(splitBoard, 'player1');
if (split?.assignments.get(sniper.id) !== farPrize || split.assignments.get(shooter.id) !== nearPrize) {
  throw new Error('Стрелку с малой дальностью не оставили его единственную цель');
}
if (tradeValue(nearPrize, 2) <= tradeValue(farPrize, 2) ||
    tradeValue(nearPrize, 1) <= tradeValue(farPrize, 1) ||
    tradeValue(nearPrize, 2) !== tradeValue(nearPrize, 10)) {
  throw new Error('Оценка размена не учла стоимость или засчитала лишний урон');
}
const covered = squadFirePlan({ ...state, units: [firing, wing, rival] }, 'player1');
if (!covered?.coveredByPartner.get(wing.id)?.has(rival) ||
    !covered.coveredByPartner.get(firing.id)?.has(rival) ||
    squadFirePlan({ ...state, units: [firing, { ...wing, activated: true }, rival] }, 'player1')
      ?.coveredByPartner.get(firing.id)?.has(rival)) {
  throw new Error('Взаимное прикрытие рассчитывает на недоступный выстрел');
}
const afterLoss = squadFirePlan({ ...state, units: [shooter, sniper, nearPrize, { ...farPrize, dead: true }] }, 'player1');
if (afterLoss?.target.id !== nearPrize.id || [...afterLoss.assignments.values()].includes(farPrize)) {
  throw new Error('Огонь не перенесён с выбывшей цели');
}
if (!covered?.cover.get(wing.id)?.has(rival) || !covered.cover.get(firing.id)?.has(rival) ||
    split.cover.get(wing.id)?.has(nearPrize)) throw new Error('Неверные угрозы для взаимного прикрытия');
if (!together?.lethal || together.target.id !== exposed.id || together.shooters.size !== 2) {
  throw new Error('Отряд не сосредоточил два доступных выстрела на общей цели');
}
for (const unavailable of [
  { ...wing, activated: true },
  { ...wing, attackTiles: [{ ...wing.attackTiles[0]!, reaction: true }] },
  { ...wing, attackTiles: [{ ...wing.attackTiles[0]!, timeCost: 4 }] },
]) {
  const alone = squadFirePlan({ ...state, units: [
    { ...firing, attackTiles: [...firing.attackTiles, { ...firing.attackTiles[0]!, id: 'alt' }] },
    unavailable, exposed,
  ] }, 'player1');
  if (!alone || alone.lethal || alone.contributors.size !== 1 || alone.shooters.has(wing.id)) {
    throw new Error('План рассчитывает на недоступный второй выстрел');
  }
}
const engaged = { ...exposed, position: hexsonNeighbors(hexsonCenter)[0]! };
const guard = { ...single, position: threeAway };
const contact = { ...firing, position: hexNeighbors(engaged.position)[0]! };
const rescue = squadFirePlan({ ...state, units: [contact, guard, engaged] }, 'player1');
if (rescue?.interceptor?.id !== engaged.id) {
  throw new Error('Боец не заметил противника рядом со своим стрелком');
}
// Противник ещё не в контакте, но ему хватает времени на Шаг и удар.
const closing = { ...engaged, activated: false, timeMarkers: 0 };
const fragile = { ...firing, hp: 1 };
// Первый стрелок погибнет от ответа. Если оставить его на потом, добивания не будет.
const spent = { ...exposed, activated: true };
const exchange = { ...state, units: [wing, fragile, spent, rival] };
const combo = activationCombination(exchange, 'player1');
const exchangeAtCost = (own: number, enemy: number) => activationCombination({
  ...exchange, units: [wing, { ...fragile, points: own }, { ...spent, points: enemy }, rival],
}, 'player1')!.value;
if (exchangeAtCost(120, 50) >= exchangeAtCost(30, 50) ||
    exchangeAtCost(50, 120) <= exchangeAtCost(50, 30)) {
  throw new Error('Выгодность связки должна зависеть от цены обеих потерь');
}
if (combo?.first.actor !== fragile || combo.advantage <= 0 || combo.first.target !== spent ||
    combo.reply?.actor !== rival || combo.reply.target !== fragile ||
    combo.next?.actor !== wing || combo.next.target !== spent) {
  throw new Error('Порядок активаций не сохраняет добивание после ответа противника');
}
// Два ответа должны принадлежать разным доступным противникам.
const secondEnemy = { ...rival, id: 'second-enemy', position: hexsonAround[2]! };
const doubleBoard = { ...exchange, units: [...exchange.units, secondEnemy] };
const double = activationCombination(doubleBoard, 'player1');
if (!double?.reply || !double.secondReply || double.reply.actor === double.secondReply.actor ||
    double.secondReply.actor.activated || combo.secondReply) {
  throw new Error('Второй ответ должен расходовать отдельную доступную активацию');
}
if (double.reply.target === fragile && double.secondReply.target === fragile) {
  throw new Error('Второй ответ повторно уничтожает уже выбывшую цель');
}
if (riskWeight(0, 1) !== 1 || riskWeight(3, 1) <= riskWeight(3, 4) ||
    riskWeight(-3, 1) >= riskWeight(-3, 4)) {
  throw new Error('Разница ПО и остаток ходов не меняют оценку риска');
}
const end = { ...doubleBoard, turn: MAX_TURNS, stats: { ...doubleBoard.stats,
  player2: { ...doubleBoard.stats.player2, leaderAlive: false },
  player1: { ...doubleBoard.stats.player1, leaderAlive: true },
} };
if (lossWeightFor(end, 'player1') <= 1 || lossWeightFor(end, 'player2') >= 1) {
  throw new Error('Оценка риска не учитывает сторону игрока');
}
const field = fieldCell(doubleBoard, firing, firing.position);
if (field.attackers !== 2 || field.nextAttack <= 0 ||
    fieldCell(doubleBoard, firing, firing.position) !== field ||
    fieldCell(end, firing, firing.position).nextAttack !== 0 ||
    fieldCell(exchange, firing, firing.position).attackers !== 1) {
  throw new Error('Карта не пересчитала угрозы или планирует атаку после конца партии');
}
// Промах и смертельный удар равновероятны. Второй удар полезен только после промаха.
const coin = [0.5, 0.5];
const loss = expectedLoss(fragile, coin, 4);
const both = expectedLoss(fragile, combineDamage(coin, coin), 4);
if (Math.abs(both - 1.5 * loss) > 1e-8 || loss <= 0) {
  throw new Error('При повторном ударе дважды начислена гибель одной цели');
}
const replyDice = replyLaw(exchange, rival, fragile);
if (Math.abs(forecast(replyDice, Infinity).dealt - enemyThreat(exchange, rival, fragile)) > 1e-8 ||
    Math.abs(replyDice.reduce((sum, p) => sum + p, 0) - 1) > 1e-8) {
  throw new Error('Распределение ответа не соответствует вероятности выхода на атаку');
}
const initiative = (unitId: string) => lookaheadBonus(exchange,
  { id: 'pair', kind: 'activationSelect', player: 'player1', title: '', options: [], required: true },
  { type: 'beginActivation', unitId }, 'hard', 'balanced');
if (initiative(fragile.id) <= initiative(wing.id) + 2.5) {
  throw new Error('План не повлиял на выбор первой активации сверх обычной срочности');
}
const pair = [wing, fragile].map(unit => ({ ...unit, coActivationGroupId: 'pair' }));
const grouped = activationCombination({ ...exchange, pendingActivationGroupId: 'pair',
  units: [...pair, exposed, rival] }, 'player1');
if (!grouped?.next || grouped.reply || grouped.advantage !== 0 || grouped.next.actor === grouped.first.actor) {
  throw new Error('Противник вклинился в совместную активацию');
}
const recon = activationCombination({ ...exchange, cardEffects: [{
  id: 'recon', cardName: 'Разведка', cardSlug: 'reconnaissance', player: 'player2',
  duration: 'activation', trigger: 'activationEnd',
}] }, 'player1');
if (!recon?.next || recon.reply) throw new Error('Потеряна активация после Разведки');
const fallback = { ...wing, id: 'fallback', position: hexsonAround[2]! };
const forced = { ...wing, temporaryActivationGroupId: 'last-member' };
const replace = activationCombination({ ...exchange, pendingActivationGroupId: 'last-member',
  units: [forced, fragile, fallback, spent, rival] }, 'player1');
if (replace?.first.actor !== forced || replace.reply?.target !== fragile || replace.next?.actor !== fallback) {
  throw new Error('Выбывшего участника связки не заменил доступный союзник');
}
const woundedRival = { ...rival, hp: 2 };
const prevent = activationCombination({ ...exchange, units: [wing, fragile, spent, woundedRival] }, 'player1');
if (prevent?.first.target !== woundedRival || prevent.reply?.actor === woundedRival ||
    prevent.next?.target !== spent) {
  throw new Error('Уничтоженная цель отвечает или повторно выбрана для атаки');
}
if (activationCombination({ ...exchange, units: [{ ...wing, activated: true }, fragile, rival] }, 'player1')) {
  throw new Error('Один оставшийся боец не может активироваться дважды');
}
// Шаг сокращает дистанцию до удара. На дорогую атаку после него времени нет.
const runner = { ...unspent, position: hexsonCenter, movement: 3 };
const stand = { ...rival, hp: 5, activated: true };
const approach = activationCombination({ ...state, units: [wing, runner, stand] }, 'player1');
const stepHit = [approach?.first, approach?.next].find(hit => hit?.actor === runner);
if (stepHit?.move?.id !== 'step' || !expectedDamageOf(state,
    { ...runner, position: stepHit.move.to }, stand, melee)) {
  throw new Error('В связке нет Шага с выходом на дистанцию удара');
}
for (const unavailable of [{ ...runner, attackTiles: [slow] }, { ...runner, canStep: false }]) {
  if (activationCombination({ ...state, units: [wing, unavailable, stand] }, 'player1')) {
    throw new Error('Бот запланировал недоступную атаку после движения');
  }
}
const charge = { ...runner, timeMarkers: 1, attackTiles: [], cardActions: true,
  specialAttackTiles: [{ ...melee, id: 'follow-run', requiresRunAction: true }] };
const sprint = activationCombination({ ...state, units: [wing, charge, stand] }, 'player1');
if (![sprint?.first, sprint?.next].some(hit => hit?.move?.id === 'run' && hit.tileId === 'follow-run')) {
  throw new Error('Потеряна специальная атака после Бега');
}
const inspire: ActionTile = { id: 'song', kind: 'special', name: 'Вдохновение', range: 1, timeCost: 1 };
const musician = { ...wing, attackTiles: [inspire], canStep: false, canRun: false };
const songState = { ...state, units: [musician, firing, { ...stand, hp: 4 }] };
const song = activationCombination(songState, 'player1');
if (song?.first.support !== 'inspire' || song.next?.actor !== firing || song.next.damage < 4) {
  throw new Error('Вдохновение не открыло добивание стрелком');
}
const advanceTarget = { ...spent, hp: 4 };
const chooseFirst = (board: typeof state) => createHeuristicPolicy(11, undefined, 'hard', 'balanced')({
  state: board, observation: observationFor(board, 'player1'),
  prompt: { id: 'support', kind: 'activationSelect', player: 'player1', title: '', options: [], required: true },
  commands: board.units.filter(unit => unit.player === 'player1').map(unit =>
    ({ type: 'beginActivation' as const, unitId: unit.id })),
})?.command;
const lead = chooseFirst(songState);
if (lead?.type !== 'beginActivation' || lead.unitId !== musician.id) {
  throw new Error('Hard не выбрал Вдохновение перед добивающим выстрелом');
}
const archer = { ...shooter, movement: 6 };
const rangedSong = activationCombination({ ...state, units: [musician, archer, advanceTarget] }, 'player1');
if (rangedSong?.first.support !== 'inspire' || rangedSong.next?.move?.id !== 'step' ||
    rangedSong.next.damage < advanceTarget.hp) {
  throw new Error('После Вдохновения стрелок не вышел на дистанцию выстрела');
}
const heal: ActionTile = { ...inspire, id: 'heal', name: 'Исцеление',
  pool: { attack: 3, mastery: 0, agility: 0 } };
const healer = { ...wing, movement: 3, attackTiles: [heal], defenseBonus: 2 };
const patient = { ...fragile, hp: 2 };
const healingState = { ...state, units: [healer, patient, rival] };
const rescueShot = activationCombination(healingState, 'player1');
if (rescueShot?.first.support !== 'heal' || rescueShot.first.move?.id !== 'step' ||
    rescueShot.first.target !== patient || rescueShot.reply?.target !== patient ||
    rescueShot.next?.actor !== patient) {
  throw new Error('Лекарь не подошёл для спасения следующего стрелка');
}
const save = chooseFirst(healingState);
if (save?.type !== 'beginActivation' || save.unitId !== healer.id) {
  throw new Error('Hard не выбрал спасение следующего стрелка');
}
const actingHealer = { ...healer, timeMarkers: 2 };
const aiming: typeof state = { ...splitBoard, activeUnitId: sniper.id, activation: {
  unitId: sniper.id, usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
  selectedActionId: sniper.attackTiles[0]!.id, reachable: [], targetIds: [nearPrize.id, farPrize.id],
  selectedTargetId: null, hazardsTriggered: [], counterOptions: [], pendingCounters: [],
} };
for (const selection of [true, false]) {
  const chosen = createHeuristicPolicy(11, undefined, 'hard', 'balanced')({
    state: aiming, observation: observationFor(aiming, 'player1'),
    prompt: { id: 'split', kind: selection ? 'selection' : 'attackTarget', player: 'player1',
      title: '', options: [], required: true, payload: { purpose: 'attackTarget' } },
    commands: [nearPrize, farPrize].map(target => selection
      ? { type: 'promptOption' as const, optionId: target.id }
      : { type: 'selectAttackTarget' as const, targetId: target.id }),
  })?.command;
  const chosenId = chosen?.type === 'selectAttackTarget' ? chosen.targetId :
    chosen?.type === 'promptOption' ? chosen.optionId : undefined;
  if (chosenId !== farPrize.id) throw new Error('Hard дублирует выстрел и упускает второе добивание');
}
const walking: typeof state = {
  ...healingState, activeUnitId: healer.id, units: [actingHealer, patient, rival],
  activation: {
    unitId: healer.id, selectedActionId: 'step', reachable: [rescueShot.first.move.to],
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    targetIds: [], hazardsTriggered: [], selectedTargetId: null, counterOptions: [], pendingCounters: [],
  },
};
const walkingPlan = activationCombination(walking, 'player1');
if (walkingPlan?.first.move?.to !== rescueShot.first.move.to ||
    activationCombination({ ...walking, activation: { ...walking.activation!, reachable: [] } }, 'player1')) {
  throw new Error('План не учитывает фактически доступные клетки выбранного Шага');
}
const afterStep = { ...walking, units: [
  { ...actingHealer, position: rescueShot.first.move.to, timeMarkers: 1 }, patient, rival,
], activation: { ...walking.activation!, selectedActionId: null, reachable: [],
  usage: { actionIds: ['step'], attackUsed: false, timeSpent: 1 } } };
const treatment = activationCombination(afterStep, 'player1');
if (treatment?.first.tileId !== heal.id || treatment.first.move || treatment.first.target !== patient) {
  throw new Error('После Шага потеряна цель лечения');
}
// Два пути одинаковой длины, только один из них провоцирует удар.
const origin = { q: 0, r: 0 };
const mid = { q: 1, r: 0 };
const goal = { q: 2, r: -1 };
const walker = { ...runner, position: origin, movement: 3, timeMarkers: 2 };
const sentry = { ...closing, position: { q: 1, r: 1 }, attackTiles: [melee] };
const passage = { ...walking, units: [walker, sentry], activeUnitId: walker.id,
  activation: { ...walking.activation!, unitId: walker.id, reachable: [goal] } };
const direct = [origin, mid, goal];
const riskOnExit = freeAttackRisk(passage, walker, direct, 'step');
const bypass = agentRoute(passage, goal);
if (riskOnExit <= 0 || !bypass || bypass.risk !== 0 ||
    freeAttackRisk(passage, walker, [origin, mid], 'step') !== 0 ||
    freeAttackRisk(passage, walker, direct, 'leap') !== 0 ||
    freeAttackRisk({ ...passage, units: [walker, { ...sentry, freeAttacksUsed: [walker.id] }] },
      walker, direct, 'step') !== 0) {
  throw new Error('Путь должен обходить Гекс, выход из которого провоцирует свободную атаку');
}
const contactWalker = { ...walker, position: mid };
if (counterRisk(passage, contactWalker, melee) <= 0 ||
    counterRisk(passage, contactWalker, firing.attackTiles[0]!) !== 0 ||
    counterRisk({ ...passage, units: [walker, { ...sentry, activated: true }] }, contactWalker, melee) !== 0) {
  throw new Error('Неверная оценка встречной атаки после подхода');
}
// Противник тратит активацию либо на встречный удар, либо на обычную атаку.
const exchangeValue = (noCounter: boolean) => {
  const left = { ...contactWalker, equipmentBonuses: { ...contactWalker.equipmentBonuses, noCounter } };
  const right = { ...left, id: 'right', position: { q: 2, r: 0 } };
  return activationCombination({ ...state, units: [left, right, { ...sentry, hp: 10 }] }, 'player1');
};
const withCounter = exchangeValue(false);
const withoutCounter = exchangeValue(true);
if (!withCounter?.reply || !withoutCounter?.reply || !withCounter.first.counters?.size ||
    Math.abs(withCounter.value - withoutCounter.value) > 0.001) {
  throw new Error('Встречный удар и обычная активация одного бойца посчитаны дважды');
}
const order: ActionTile = { ...inspire, id: 'order', name: 'Приказ!', description: 'Стоимость Веры: X' };
const officer = { ...musician, attackTiles: [order], domain: 'torgvar' as const };
const veteran = { ...firing, activated: true, hp: 2 };
const orders = { ...state, units: [officer, veteran, rival], faithByDomain: {
  ...state.faithByDomain, player1: { ...state.faithByDomain.player1, torgvar: 2 },
} };
const ordered = activationCombination(orders, 'player1');
if (ordered?.first.support !== 'order' || ordered.first.cost !== 2 || ordered.reply ||
    ordered.next?.actor !== veteran || activationCombination({ ...orders,
      units: [officer, { ...veteran, hp: 3 }, rival] }, 'player1') ||
    activationCombination({ ...orders,
      units: [officer, { ...veteran, reactivations: 1 }, rival] }, 'player1')) {
  throw new Error('Приказ должен учитывать Веру, очередь и лимит реактиваций');
}
const cruel = { ...officer, attackTiles: [{ ...inspire, name: 'Жестокий приказ' }] };
const incubus = { ...veteran, name: 'Инкуб' };
const repeat = activationCombination({ ...state, units: [cruel, incubus, rival] }, 'player1');
if (repeat?.first.support !== 'reactivate' || repeat.first.prepared?.hp !== 1 || repeat.reply ||
    activationCombination({ ...state, units: [cruel, { ...incubus, hp: 1 }, rival] }, 'player1')) {
  throw new Error('Повторная активация не учитывает цену Жестокого приказа');
}
const loader = { ...musician, attackTiles: [{ ...inspire, name: 'Перезарядить', range: 4 }] };
const empty = { ...firing, stateMarkers: ['discharged' as const, 'poisoned' as const],
  attackTiles: [{ ...firing.attackTiles[0]!, oneShot: true }] };
const reload = activationCombination({ ...state, units: [loader, empty, spent] }, 'player1');
if (reload?.first.support !== 'cleanse' || reload.next?.actor !== empty ||
    reload.first.prepared?.stateMarkers.join() !== 'poisoned' || empty.stateMarkers.length !== 2) {
  throw new Error('Перезарядка не открыла доступный выстрел или сняла лишний маркер');
}
const aid = { ...loader, attackTiles: [{ ...inspire, name: 'Помощь', range: 4 }] };
const sick = { ...firing, stateMarkers: ['bleeding' as const, 'poisoned' as const] };
const relief = activationCombination({ ...state, units: [aid, sick, spent] }, 'player1');
if (relief?.first.support !== 'cleanse' || relief.first.prepared?.stateMarkers.length !== 0 ||
    relief.next?.actor !== sick) throw new Error('Помощь не сняла кровотечение и отравление');
const givingOrder = { ...orders, activeUnitId: officer.id,
  units: [{ ...officer, timeMarkers: 2 }, veteran, rival],
  activation: { ...walking.activation!, unitId: officer.id, reachable: [], selectedActionId: null } };
const orderDecision = createHeuristicPolicy(11, undefined, 'hard', 'balanced')({
  state: givingOrder, observation: observationFor(givingOrder, 'player1'),
  prompt: { id: 'command', kind: 'actionSelect', player: 'player1', title: '', options: [], required: true },
  commands: [{ type: 'selectAction', actionId: order.id }, { type: 'finishActivation' }],
})?.command;
if (orderDecision?.type !== 'selectAction' || orderDecision.actionId !== order.id) {
  throw new Error('Hard завершил активацию вместо приказа уже ходившему союзнику');
}
const advance = { ...state, units: [fragile, guard, closing, rival] };
const cover = squadFirePlan(advance, 'player1');
if (cover?.protectedShooter?.id !== fragile.id || cover.guard?.id !== guard.id ||
    cover.target.id !== closing.id) {
  throw new Error('Нет прикрытия стрелка до опасного сближения');
}
for (const safe of [
  { ...closing, activated: true },
  { ...closing, statuses: ['entangled' as const] },
  { ...closing, attackTiles: [slow] },
]) {
  const quiet = { ...state, units: [fragile, guard, safe] };
  if (squadFirePlan(quiet, 'player1')?.interceptor ||
      positionRisk(quiet, 'player1', fragile, fragile.position).attackers) {
    throw new Error('Бот ждёт сближения без доступного перемещения и удара');
  }
}
const second = { ...closing, id: 'second', position: hexsonAround[2]! };
const surrounded = { ...state, units: [fragile, closing, second] };
if (positionRisk(surrounded, 'player1', fragile, fragile.position).attackers !== 2) {
  throw new Error('Не учтена угроза с двух направлений');
}
// Недоступный стрелок-лидер вновь становится приоритетным, когда открывается выстрел.
const leader = { ...rival, isLeader: true, position: threeAway };
const decoy = { ...closing, hp: 7, activated: false, canRun: false, canStep: false };
const switchPlan = (unit: typeof shooter) =>
  squadFirePlan({ ...state, units: [unit, { ...guard, activated: true }, decoy, leader] }, 'player1');
if (switchPlan(shooter)?.target.id !== decoy.id || switchPlan(firing)?.target.id !== leader.id) {
  throw new Error('Общая цель не пересмотрена после изменения дальности');
}
const arcTile = { ...melee, range: 3 };
let bigOrientation = 0;
let arcs: Array<{
  position: (typeof hexsonAround)[number];
  arc: ReturnType<typeof defenseArcFor>;
}> = [];
for (let orientation = 0; orientation < 6; orientation += 1) {
  const candidate = hexsonAround.map(position => ({
    position,
    arc: defenseArcFor(
      {
        ...defender,
        size: 'big' as const,
        orientation,
        defenseArcs: { front: 3, left: 2, right: 2, rear: 0 },
        position: hexsonCenter,
      },
      { ...attacker, position },
      state.hexsonCenters,
    ),
  }));
  if (
    candidate.some(entry => entry.arc === 'front') &&
    candidate.some(entry => entry.arc === 'rear')
  ) {
    arcs = candidate;
    bigOrientation = orientation;
    break;
  }
}
const bigDefender = {
  ...defender,
  size: 'big' as const,
  orientation: bigOrientation,
  defenseArcs: { front: 3, left: 2, right: 2, rear: 0 },
};
const front = arcs.find(entry => entry.arc === 'front');
const rear = arcs.find(entry => entry.arc === 'rear');
if (!front || !rear) {
  throw new Error('Не удалось найти переднюю и заднюю арки вокруг цели');
}
const frontDamage = expectedDamageOf(
  state,
  { ...attacker, position: front.position },
  { ...bigDefender, position: hexsonCenter },
  arcTile,
);
const rearDamage = expectedDamageOf(
  state,
  { ...attacker, position: rear.position },
  { ...bigDefender, position: hexsonCenter },
  arcTile,
);
if (!(rearDamage > frontDamage)) {
  throw new Error(
    `Удар в заднюю арку не сильнее передней: спереди ${frontDamage}, сзади ${rearDamage}`,
  );
}

console.log('OK: план добивает цели и учитывает арки Защиты');
