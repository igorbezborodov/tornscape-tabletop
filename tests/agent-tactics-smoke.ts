import { hexesOfHexson, hexKey } from '../src/lib/hex';
import { leaderPositionScore, deploymentZoneScore } from '../src/agent/deployment';
import { AgentRunner } from '../src/agent/runner';
import { MAX_TURNS, useGameStore } from '../src/store/gameStore';
import {
  salvoRisk, lossPremium, combinedAssault, deploymentSafety, escortValue, squadFirePlan,
  leaderGuard,
  activationCombination,
  leaderDanger,
  battlePlanFor,
  casualtySwing,
  finishValue,
  enemyProfileFor,
  synergyScore,
  threatAt,
  unitSupportValue,
} from '../src/agent/tactics';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const store = useGameStore;
const ranged: ActionTile = {
  id: 'tactics-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 3,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const melee: ActionTile = {
  id: 'tactics-melee',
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
  name: string,
  tiles: ActionTile[],
  options: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'tactics',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points: 40,
  ...options,
});

store.getState().startGameWithRosters(
  [
    unit('p1-melee', 'Мечник', [melee]),
    unit('p1-support', 'Лидер', [melee], {
      isLeader: true,
      abilities: [{ name: 'АУРА БЕССТРАШИЯ', text: '' }],
    }),
  ],
  [unit('p2-shooter', 'Стрелок', [ranged])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const own = base.units.find(item => item.name === 'Мечник')!;
const support = base.units.find(item => item.name === 'Лидер')!;
const shooter = base.units.find(item => item.name === 'Стрелок')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const start = centers[0]!;
const enemyHex = centers.find(
  item => Math.abs(item.q - start.q) + Math.abs(item.r - start.r) === 3,
) ?? centers[1]!;
const openHex = centers[2]!;
const coverHex = centers[3]!;
const terrain = new Map(base.terrain);
terrain.set(`${coverHex.q},${coverHex.r}`, { type: 'ruins', coverBonus: 0 });

store.setState({
  units: base.units.map(item =>
    item.id === own.id
      ? { ...own, position: start, deployed: true, reserve: false }
      : item.id === support.id
        ? { ...support, position: start, deployed: true, reserve: false }
        : item.id === shooter.id
          ? { ...shooter, position: enemyHex, deployed: true, reserve: false }
          : item,
  ),
  terrain,
  setupStage: 'complete',
});

const state = store.getState();
{
  const leader = { ...support, deployed: true, reserve: false };
  const pending = { ...shooter, deployed: false, reserve: false };
  const zones = state.deploymentZones.map(zone => ({ ...zone, player: null }));
  const withRuins = (q: number, r: number) => ({
    ...state, units: [leader, pending], deploymentZones: zones, whirlwinds: [],
    terrain: new Map(hexesOfHexson({ q, r }).map(h => [hexKey(h), { type: 'ruins' as const, coverBonus: 0 }])),
  });
  const upper = withRuins(14, -7);
  const lower = withRuins(6, 5);
  const swapped = { ...upper, units: [
    { ...leader, player: 'player2' as const }, { ...pending, player: 'player1' as const },
  ] };
  if (deploymentZoneScore(upper, 'player1', 'west') <= deploymentZoneScore(upper, 'player1', 'east') ||
      deploymentZoneScore(lower, 'player1', 'east') <= deploymentZoneScore(lower, 'player1', 'west') ||
      deploymentZoneScore(upper, 'player1', 'west') !== deploymentZoneScore(swapped, 'player2', 'west'))
    throw new Error('Сторону нужно выбирать по укрытиям независимо от номера игрока');

  const board = { ...upper, deploymentZones: zones.map(zone => ({
    ...zone, player: zone.id === 'west' ? 'player1' as const : 'player2' as const,
  })) };
  const placed = { ...leader, position: { q: 15, r: -12 }, movement: 3 };
  const fast = leaderPositionScore(board, placed);
  if (!(fast > leaderPositionScore(board, { ...placed, movement: 1 })) ||
      !(fast > leaderPositionScore(board, { ...placed, canStep: false, canRun: false })) ||
      !(fast > leaderPositionScore({ ...board, terrain: new Map() }, placed)) ||
      leaderPositionScore(board, { ...placed, isLeader: false }) !== 0)
    throw new Error('Бонус выхода в укрытие должен учитывать подвижность лидера и ландшафт');
  const hidden = { ...board, units: [leader, { ...pending, position: placed.position }] };
  if (leaderPositionScore(hidden, placed) !== fast)
    throw new Error('Скрытые координаты стрелка не должны влиять на оценку');
}
// Смена преимущества по потерям даёт 6 разницы, гибель лидера — ещё 4.
const close = { ...state, stats: {
  player1: { ...state.stats.player1, lossesPoints: 10, leaderAlive: true },
  player2: { ...state.stats.player2, lossesPoints: 0, leaderAlive: true },
} };
if (casualtySwing(close, { ...own, points: 15, isLeader: true }) !== 10 ||
    casualtySwing(close, { ...own, points: 10, isLeader: false }) !== 3 ||
    casualtySwing(close, { ...own, points: 5, isLeader: false }) !== 0 ||
    casualtySwing(close, { ...shooter, points: 15, isLeader: false }) !== 0) {
  throw new Error('Неверная оценка смены преимущества по потерям или гибели лидера');
}
{
  const actor = state.units.find(u => u.id === own.id)!;
  const leader = state.units.find(u => u.id === support.id)!;
  const gun = { ...state.units.find(u => u.id === shooter.id)!, activated: false,
    attackTiles: [{ ...ranged, range: 10, area: 'region' as const }] };
  const board = { ...state, units: [actor, leader, gun] };
  const near = { ...actor, position: { q: start.q + 1, r: start.r } };
  if (!(salvoRisk(board, near) > 0) || salvoRisk(board, { ...actor, position: openHex }) ||
      salvoRisk({ ...board, units: [actor, leader, { ...gun, activated: true }] }, near) ||
      salvoRisk(state, near)) throw new Error('Неверная оценка совместного попадания в регион');
  if (!(salvoRisk({ ...board, units: [actor, leader, { ...gun,
      attackTiles: [{ ...ranged, area: 'area' }] }] }, near) > 0))
    throw new Error('Не учтено попадание по соседу в одном гексоне');
  const blade = { ...gun, id: 'finisher', position: { q: start.q + 3, r: start.r },
    attackTiles: [{ ...melee, range: 3 }] };
  const exposed = { ...leader, hp: 4 };
  const attack = { ...board, units: [actor, exposed, gun, blade] };
  const line = combinedAssault(attack, exposed);
  if (!line.kill || line.gun !== gun || line.finisher !== blade ||
      combinedAssault({ ...attack, units: [exposed, gun, { ...blade, activated: true }] }, exposed).kill ||
      combinedAssault({ ...attack, units: [exposed,
        { ...gun, attackTiles: [...gun.attackTiles, ...blade.attackTiles] }] }, exposed).kill)
    throw new Error('В связке залпа с добиванием нужны два разных готовых бойца');
  const escort = { ...actor, position: { q: start.q + 2, r: start.r } };
  if (!(escortValue(attack, escort) > 0) || escortValue(attack, near) ||
      !(deploymentSafety(board, escort) > deploymentSafety(board, near)))
    throw new Error('Охрана должна прикрывать лидера вне общего региона залпа');
  for (const inactive of [{ ...gun, deployed: false, reserve: true }, { ...gun, activated: true },
      { ...gun, hp: 0 }, { ...gun, deployed: false, flankReady: true }, { ...gun, deployed: false, ambushReady: true }]) {
    const hidden = { ...board, units: [actor, leader, inactive] };
    if (deploymentSafety(hidden, near) !== 0 || deploymentSafety(hidden, escort) !== 0 ||
        deploymentSafety(hidden, leader) !== 0)
      throw new Error('Недоступная артиллерия не должна влиять на расстановку');
  }
  const pending = { ...board, units: [actor, leader, { ...gun, deployed: false, reserve: false }] };
  if (!(deploymentSafety(pending, escort) > deploymentSafety(pending, near)))
    throw new Error('При закрытой расстановке сохраняем дистанцию против ожидаемой мортиры');
  const sniper = { ...actor, attackTiles: [{ ...ranged, range: 10 }], activated: false };
  const team = squadFirePlan({ ...board, units: [leader, sniper, gun] }, actor.player);
  if (team?.assignments.get(sniper.id) !== gun)
    throw new Error('Свободному стрелку не назначена доступная артиллерия');
  const spent = { ...gun, attackTiles: [{ ...gun.attackTiles[0]!, oneShot: true }],
    stateMarkers: [...gun.stateMarkers, 'discharged' as const] };
  const immune = { ...leader, damageImmunities: ['physical' as const] };
  if (salvoRisk({ ...board, units: [actor, leader, spent] }, near) ||
      salvoRisk({ ...board, units: [actor, immune, gun] }, near) ||
      salvoRisk({ ...board, units: [actor, gun] }, near))
    throw new Error('Нет совместного риска без заряда либо уязвимого союзника');
  if (!(lossPremium(leader, 0.25, 6) > lossPremium(actor, 0.25, 0)) ||
      lossPremium(leader, 0, 6) || lossPremium(leader, 1, 6))
    throw new Error('Доплата за риск должна учитывать неопределённость и цену потери');
}
const profile = enemyProfileFor(state, 'player1');
if (profile.ranged !== 1 || profile.maxRangedRange !== 4) {
  throw new Error('Профиль оппонента не распознал стрелка');
}
const openThreat = threatAt(state, 'player1', state.units.find(item => item.id === own.id)!, openHex);
const coverThreat = threatAt(state, 'player1', state.units.find(item => item.id === own.id)!, coverHex);
if (!(openThreat > coverThreat)) {
  throw new Error(`Укрытие не снижает угрозу: ${openThreat} vs ${coverThreat}`);
}
if (unitSupportValue(state.units.find(item => item.id === support.id)!) <= unitSupportValue(state.units.find(item => item.id === own.id)!)) {
  throw new Error('Лидер-аура не получил ценность поддержки');
}
if (synergyScore(state, 'player1', state.units.find(item => item.id === support.id)!) <= 0) {
  throw new Error('Синергия с союзниками не учтена');
}
const plan = battlePlanFor(state, 'player1');
if (plan.remainingTurns <= 0 || plan.remainingTurns > 6) {
  throw new Error('План не учитывает остаток партии');
}


// Два независимых выстрела по 2 урона. Одним выстрелом лидера не убить.
const leader = { ...support, isLeader: true, activated: true, hp: 4, maxHp: 10,
  deployed: true, reserve: false, position: start, defensePool: { defense: 0, agility: 0 } };
const shot = { ...ranged, damage: 2, pool: { attack: 1, mastery: 0, agility: 0 } };
const sniper = { ...shooter, activated: false, position: enemyHex, deployed: true,
  reserve: false, hp: 1, attackTiles: [shot], defensePool: { defense: 0, agility: 0 } };
const second = { ...sniper, id: 'enemy-2', position: openHex };
const heal: ActionTile = { id: 'rescue', kind: 'special', name: 'ИСЦЕЛЕНИЕ', range: 6,
  timeCost: 1, pool: { attack: 3, mastery: 0, agility: 0 }, description: 'Лечение +1 за каждый успех' };
const medic = { ...own, activated: false, deployed: true, reserve: false,
  position: coverHex, attackTiles: [heal] };
const crisis = { ...state, terrain: new Map(), units: [leader, medic, sniper, second] };
const danger = leaderDanger(crisis, leader);
if (!danger || Math.abs(danger.kill - 4 / 9) > 1e-8 || danger.risk(5) !== 0 || danger.risk(4, sniper) !== 0) {
  throw new Error('Не учтены накопление урона и спасение одной дополнительной жизнью');
}
const spent = { ...crisis, units: [leader, medic, sniper, { ...second, activated: true }] };
if (leaderDanger(spent, leader)) throw new Error('Учтена повторная активация без приказа');
const third = { ...sniper, id: 'enemy-3', position: centers[4]! };
const backup = leaderDanger({ ...crisis, units: [...crisis.units, third] }, leader);
if (!backup || Math.abs(backup.risk(4, sniper) - danger.kill) > 1e-8) {
  throw new Error('Третий стрелок должен заменить выбывшего');
}
const rescue = activationCombination(crisis, 'player1');
if (!rescue?.rescue || rescue.first.support !== 'heal' || rescue.first.target !== leader) {
  throw new Error('Последний союзник должен спасти уже активированного лидера');
}
const defender = { ...medic, attackTiles: [{ ...ranged, range: 8 }] };
const intercept = activationCombination({ ...crisis, units: [leader, defender, sniper, second] }, 'player1');
if (!intercept?.rescue || intercept.first.actor !== defender || intercept.first.target.player !== 'player2') {
  throw new Error('Не запланировано устранение одного из двух нападающих');
}


store.setState({ ...crisis, phase: 'activation', currentPlayer: 'player1',
  activation: null, activeUnitId: null, selectionStack: [], whirlwinds: [],
  smokeCharges: [], poisonClouds: [] });
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 7 },
    player2: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 8 },
  },
});
const originalRandom = Math.random;
try {
  Math.random = () => 0;
  for (let step = 0; step < 12; step++) {
    if (store.getState().units.find(u => u.id === leader.id)!.hp > leader.hp) break;
    if (!runner.step() || store.getState().currentPlayer !== 'player1') break;
  }
} finally {
  Math.random = originalRandom;
}
if (store.getState().units.find(u => u.id === leader.id)!.hp <= leader.hp) {
  throw new Error('План лечения лидера не исполнен');
}

const boss = { ...leader, hp: 3, position: { q: 4, r: 1 } };
const guard = { ...medic, position: { q: 4, r: 3 }, attackTiles: [melee], abilities: [] };
const raider = { ...sniper, position: { q: 8, r: 1 }, hp: 10, movement: 3,
  attackTiles: [{ ...melee, pool: { attack: 3, agility: 0, mastery: 0 } }] };
const guardBoard = { ...crisis, units: [boss, guard, raider], whirlwinds: [], smokeCharges: [] };
const defend = (units: typeof guardBoard.units) => leaderGuard({ ...guardBoard, units }, 'player1');

const block = leaderGuard(guardBoard, 'player1');
if (block?.unitId !== guard.id || block.to.r !== 1 || block.to.q <= 4 || block.to.q >= 8) {
  throw new Error('Союзник не перекрыл кратчайший путь к лидеру');
}
if (defend([boss, guard, { ...raider, movement: 5 }])) {
  throw new Error('Противник может обойти заслон и ударить');
}
if (defend([boss, guard, { ...raider, activated: true }])) {
  throw new Error('Заслон против уже активированного врага');
}
const retreat = defend([{ ...boss, activated: false }, raider]);
if (retreat?.unitId !== boss.id || retreat.actionId !== 'step') {
  throw new Error('Лидер не запланировал заблаговременный отход');
}
const exposed = { ...boss, position: { q: 5, r: 1 } };
const gun = { ...raider, position: { q: 9, r: -3 }, attackTiles: [{ ...ranged, timeCost: 2 }],
  timeMarkers: 0, movement: 0, canRun: false, canStep: false };
const wall = { ...guard, abilities: [{ name: 'ЖИВАЯ СТЕНА', text: '' }] };
const screen = defend([exposed, wall, gun]);
if (screen?.unitId !== guard.id || defend([exposed, guard, gun]) ||
    defend([exposed, wall, { ...gun, abilities: [{ name: 'ВЫСОКИЙ', text: '' }] }])) {
  throw new Error('Прикрытие должно учитывать реальные правила видимости');
}

// Последний ход. Стрелок может перекрыть путь, но тогда не успеет сделать
// двухмаркерный выстрел. При равном счёте добивание меняет победителя.
const marksman = { ...guard, timeMarkers: 0, attackTiles: [{ ...ranged, range: 8, timeCost: 2,
  pool: { attack: 5, mastery: 0, agility: 0 } }] };
const prize = { ...sniper, id: 'prize', hp: 1, activated: true, isLeader: true,
  position: { q: 3, r: 1 } };
const lesser = { ...raider, attackTiles: [melee] };
const last = { ...guardBoard, turn: MAX_TURNS, units: [boss, marksman, lesser, prize] };
const early = { ...last, turn: 1 };
if (finishValue(last, prize) <= finishValue(early, prize)) {
  throw new Error('В концовке не выросла ценность решающего добивания');
}
if (leaderGuard(last, 'player1') || !leaderGuard(early, 'player1') ||
    !leaderGuard({ ...last, units: [boss, guard, lesser, prize] }, 'player1')) {
  throw new Error('Не учтена цена пропущенного добивания при прикрытии лидера');
}

console.log('OK: профиль оппонента, угрозы, укрытия, поддержка и план на партию');
