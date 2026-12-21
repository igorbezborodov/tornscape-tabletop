/** Первый выбор в контрольных позициях. Не измеряет частоту в полной партии. */
import { readFileSync } from 'node:fs';
import { cardCombatStats, deriveCombatStats, faithDomainsOf, specialAttackTilesFor } from '../src/lib/rosterRules';
import { cardSlugForUnit } from '../src/lib/cardAliases';
import { reactionChoicesFor, useGameStore as store } from '../src/store/gameStore';
import { AgentRunner } from '../src/agent/runner';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { parseUnitProperties } from '../src/lib/effects';
import { compileAbilityEffects, officerKeywords } from '../src/lib/abilities';
import { specialActionCategory } from '../src/lib/specialActions';
import { createSeededRandom } from '../src/agent/policy/random';
import { unitFootprint, footprintsOverlap, unitsAdjacent, attackDistance } from '../src/lib/footprint';
import type { RosterUnitInput, Unit } from '../src/types/game';

const load = (name: string) => JSON.parse(readFileSync('data/' + name + '.json', 'utf8'));
type Card = Parameters<typeof cardCombatStats>[0] & {
  slug: string; name: string; keywords: string[]; abilities: {name: string; text: string}[];
};
const cards: Card[] = [...load('unit-cards').units, ...load('hero-cards').units];
const factions = new Map<string, Set<string>>();
for (const domain of load('torn-catalog').domains) for (const f of domain.factions) {
  for (const hero of f.heroes) for (const item of [hero, ...hero.units]) {
    const slug = cardSlugForUnit(item.techName);
    if (!factions.has(slug)) factions.set(slug, new Set());
    factions.get(slug)!.add(f.name);
  }
}
function roster(c: Card, id: string): RosterUnitInput {
  const actions = c.actions!.map((a, i) => ({ ...a, id: c.slug + '-action-' + i }));
  const stats = cardCombatStats({ ...c, actions }, deriveCombatStats(20))!;
  return { ...stats, id, slug: c.slug, name: c.name, points: 20,
    keywords: c.keywords, abilities: c.abilities, faithDomains: faithDomainsOf(c.faith),
    specialAttackTiles: specialAttackTilesFor(c.slug, c.abilities) };
}
const musketeer = roster(cards.find(c => c.slug === 'guardsman_musketeer')!, 'gun');
const config = { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 4 } as const;
const onlyAbilities = process.argv.includes('--abilities');
const shard = Number(process.argv[2] ?? 0);
const abilityDetails = (card: Card) => card.abilities.map(a => ({
  name: a.name, compiled: compileAbilityEffects([a]).length,
  properties: Object.entries(parseUnitProperties([a.name]))
    .filter(([,v]) => !Array.isArray(v) || v.length > 0).map(([k]) => k),
  granted: specialAttackTilesFor(card.slug, [a]).map(t => t.name),
  officer: officerKeywords([a]),
}));
const total = Number(process.argv[3] ?? 1);
for (const [index, card] of cards.entries()) {
  if (onlyAbilities) {
    console.log(JSON.stringify({ card: card.slug, abilities: abilityDetails(card) }));
    continue;
  }
  if (index % total !== shard) continue;
  const input = roster(card, 'subject');
  const results = [];
  const names = input.attackTiles.map(t => t.name).join(' ');
  const partner = /ЖЕСТОКИЙ ПРИКАЗ/.test(names) ? 'inkubus_sword' :
    /РЕМОНТ МАШИН|МАСТЕР КОНТРОЛЯ/.test(names) ? 'hadir_shadar_swords' :
    /ПОРТАЛЬНЫЙ КАМЕНЬ/.test(names) ? 'imp_sword' :
    /НЕ-ЖИЗНИ/.test(names) ? 'untoten_1' : 'guardsman_musketeer';
  const scenarios = ['near', 'range', 'support', 'reactNear', 'reactRange', 'objective', 'marker'];
  if (input.attackTiles.some(t => ['special','summon','leap','burrow','surface','rush'].includes(t.kind))) {
    scenarios.push('prepared');
  }
  if (input.attackTiles.some(t => t.kind === 'reaction')) scenarios.push('reactWounded');
  const item = card.keywords.includes('Предмет');
  if (item) scenarios.splice(0, scenarios.length, 'carrier');
  for (const scenario of scenarios) {
    const filter = process.argv.find(arg => arg.startsWith('--scenario='))?.split('=')[1];
    if (filter && scenario !== filter) continue;
    Math.random = createSeededRandom(17);
    const react = scenario.startsWith('react');
    const near = scenario === 'near' || scenario === 'reactNear';
    const prepared = scenario === 'prepared';
    const support = scenario === 'support' || prepared;
    const patient = roster(cards.find(c => c.slug === partner)!, 'patient');
    const carrier = card.slug.startsWith('boiler') ? 'hogrim_daichin_spear' : 'ekzoknight_spear';
    const own = item ? [roster(cards.find(c => c.slug === carrier)!, 'carrier'), input] : support ? [input, prepared ? patient : { ...musketeer, id: 'patient' }] : [input];
    store.getState().startGameWithRosters(own, [musketeer], { scenario: 'meetingEngagement', hazard: 'none' });
    const initial = store.getState();
    const centers = initial.hexsonCenters;
    const middle = initial.grid.filter(h => centers.has(h.q + ',' + h.r))
      .sort((a,b) => Math.abs(a.q) + Math.abs(a.r) - Math.abs(b.q) - Math.abs(b.r))[0]!;
    const units = initial.units.map(u => ({ ...u, deployed: true, reserve: false, activated: false,
      position: middle }));
    const subject: Unit = units[0]!;
    const foe = units[units.length - 1]!;
    if (scenario === 'objective' && subject.size === 'infantry') {
      // Встать у края Гексона в одном Гексе от границы Вихря.
      subject.position = { q: middle.q, r: middle.r + 1 };
    }
    const place = (unit: Unit, adjacent: boolean, sign: number) => {
      const options = [...initial.grid].sort((a,b) => sign * (b.q - a.q));
      for (const position of options) {
        const candidate = { ...unit, position };
        if (units.some(u => u !== unit && footprintsOverlap(unitFootprint(u, centers), unitFootprint(candidate, centers)))) continue;
        if (adjacent ? unitsAdjacent(subject, candidate, centers) :
            attackDistance(subject, candidate, centers, 'ranged') === 2) {
          unit.position = position;
          return;
        }
      }
      throw Error('Нет позиции для ' + card.slug);
    };
    place(foe, near, 1);
    if (item) {
      const equipment: Unit = units[1]!;
      place(equipment, true, -1);
      if (!card.slug.startsWith('boiler')) equipment.boundToUnitId = subject.id;
      subject.hp = Math.max(1, subject.hp - 2);
    }
    if (support) {
      const ally = units[1]!;
      place(ally, true, -1);
      ally.hp = 1;
      ally.stateMarkers = prepared ? [] : ['poisoned'];
      ally.activated = true;
      subject.hp = Math.max(1, subject.hp - 2);
    }
    if (prepared && /ПЕРЕЗАРЯДИТЬ|ВЗЯТЬ КАМЕНЬ/.test(names)) subject.stateMarkers = ['discharged'];
    if (prepared && /ВЫЙТИ НА ПОВЕРХНОСТЬ/.test(names)) subject.underground = true;
    if (prepared && /УДАР С НЕБЕС/.test(names)) subject.airborne = true;
    if (scenario === 'reactWounded') subject.hp = 1;
    const active = react ? foe : subject;
    const pools = { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 };
    store.setState({ setupStage: 'complete', phase: 'activation', currentPlayer: active.player,
      units, activation: null, terrain: new Map(), whirlwinds: [], poisonClouds: [], smokeCharges: [],
      godHand: { player1: [], player2: [] }, matchFinished: false, selectionStack: [],
      faithByDomain: { player1: { ...pools }, player2: { ...pools } } });
    if (scenario === 'objective' || scenario === 'marker') {
      const position = { q: subject.position.q + 1, r: subject.position.r };
      const vortex = { q: middle.q + 1, r: middle.r + 2 };
      store.setState({
        scenarioMarkers: [{ id: 'goal', kind: 'portable', owner: null, carrierUnitId: null, position }],
        whirlwinds: [{ id: 'vortex', position: vortex, etherCrystals: 2, domain: null, allegiance: null }],
        smokeCharges: [{ id: 'smoke', owner: 'player2', position: foe.position, createdTurn: initial.turn }],
      });
    }
    store.getState().beginActivation(active.id);
    const runner = new AgentRunner({ controllers: { player1: config, player2: config } });
    if (!react) {
      // Завершаем обязательные выборы начала активации, не подменяя выбор действия.
      for (let i = 0; i < 10; i++) {
        const s = store.getState();
        if (s.activation?.unitId !== subject.id || promptFor(s)?.kind === 'actionSelect') break;
        if (!runner.step()) break;
      }
    }
    if (react) {
      const shot = foe.attackTiles.find(t => t.kind === (near ? 'meleeAttack' : 'rangedAttack'))!;
      store.setState({
        deploymentZones: initial.deploymentZones.map(z => ({
          ...z, player: z.id === 'east' ? subject.player : foe.player,
        })),
        activation: { ...store.getState().activation!, selectedActionId: shot.id,
        selectedTargetId: subject.id, targetIds: [subject.id], targetConfirmed: false } });
    }
    const state = store.getState();
    const prompt = promptFor(state);
    if (!react && state.activation?.unitId !== subject.id) {
      results.push({ scenario, legal: [], chosen: null, prompt: 'inactive' });
      continue;
    }
    const legal = react ? reactionChoicesFor(state).find(c => c.unitId === subject.id)?.tiles.map(t => t.id) ?? []
      : prompt ? legalCommandsFor(state, prompt.player).flatMap(c => c.type === 'selectAction' ? [c.actionId] : []) : [];
    let command = runner.step()?.command;
    if (react && command?.type === 'setDefenseChoice') command = runner.step()?.command;
    let chosen = command?.type === 'selectAction' ? command.actionId :
      command?.type === 'declareReaction' ? command.tileId ?? subject.attackTiles.find(t => t.kind === 'defend')?.id : null;
    if (item) {
      const mapped = legal.find(id => id.startsWith('item-boiler:') || id.startsWith('item-lightning:'));
      const printed = input.attackTiles.find(t => /ОПУСТОШИТЬ|УДАР МОЛНИИ/.test(t.name));
      if (mapped && printed) {
        legal.push(printed.id);
        if (chosen === mapped) chosen = printed.id;
      }
    }
    const follow: string[] = [];
    if (!react && !item) {
      for (let i = 0; i < 30; i++) {
        const s = store.getState();
        if (s.activation?.unitId !== subject.id || s.matchFinished) break;
        const next = runner.step()?.command;
        if (!next) break;
        if (next.type === 'selectAction') follow.push(next.actionId);
      }
    }
    results.push({ scenario, legal, chosen, follow, command: command?.type, prompt: prompt?.kind });
  }
  console.log(JSON.stringify({ card: card.slug, name: card.name, factions: [...(factions.get(card.slug) ?? [])],
    tiles: input.attackTiles.map(t => ({ id: t.id, name: t.name, kind: t.kind,
      reaction: t.reaction, category: t.kind === 'special' ? specialActionCategory(t) : undefined })),
    abilities: abilityDetails(card),
    partner, results }));
}
