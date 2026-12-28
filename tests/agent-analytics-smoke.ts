import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeJournals,
  readJournals,
  type JournalLike,
} from '../scripts/agent-analytics';
import {
  priceAdjustedUnitPriorBonus,
  unitPriorBonus,
  unitPriorFor,
} from '../src/lib/agentPriors';

const journal = (
  id: string,
  version: 1 | 2,
  winner: 'player1' | 'player2' | 'draw',
  events: JournalLike['events'],
): JournalLike => ({
  version,
  id,
  scenario: 'meetingEngagement',
  hazard: 'flame',
  players: {
    player1: {
      units: [
        {
          id: 'life-hero',
          slug: 'life-hero',
          name: 'Лидер Жизни',
          factionSlug: 'life',
          points: 100,
        },
      ],
    },
    player2: {
      units: [
        {
          id: 'death-hero',
          slug: 'death-hero',
          name: 'Лидер Смерти',
          factionSlug: 'death',
          points: 90,
        },
      ],
    },
  },
  score: {
    player1: winner === 'player1' ? 5 : 2,
    player2: winner === 'player2' ? 5 : 2,
    winner,
  },
  events,
});

const attackEvents: JournalLike['events'] = [
  {
    type: 'setup',
    data: { stage: 'attacker', attacker: 'player1' },
  },
  {
    type: 'attack',
    actor: { id: 'p1-0', name: 'Лидер Жизни', player: 'player1' },
    target: { id: 'p2-0', name: 'Лидер Смерти', player: 'player2' },
    data: { damage: 3 },
  },
  {
    type: 'death',
    actor: { id: 'p1-0', name: 'Лидер Жизни', player: 'player1' },
    target: { id: 'p2-0', name: 'Лидер Смерти', player: 'player2' },
  },
  {
    type: 'action',
    actor: { id: 'p1-0', name: 'Лидер Жизни', player: 'player1' },
    data: { action: 'step' },
  },
  {
    type: 'move',
    actor: { id: 'p1-0', name: 'Лидер Жизни', player: 'player1' },
  },
];

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'tornscape-analytics-'));
await fs.writeFile(
  path.join(temp, 'win.json'),
  JSON.stringify(journal('win', 2, 'player1', attackEvents)),
  'utf8',
);
await fs.writeFile(
  path.join(temp, 'loss.json'),
  JSON.stringify(journal('loss', 2, 'player2', [
    { type: 'setup', data: { stage: 'attacker', attacker: 'player1' } },
  ])),
  'utf8',
);
await fs.writeFile(
  path.join(temp, 'legacy.json'),
  JSON.stringify(journal('legacy', 1, 'draw', undefined)),
  'utf8',
);
await fs.writeFile(path.join(temp, 'broken.json'), '{not json', 'utf8');

const read = await readJournals(temp);
if (read.journals.length !== 3 || read.skipped !== 1) {
  throw new Error(
    `Неверное чтение журналов: ${read.journals.length}, пропущено ${read.skipped}`,
  );
}
const priors = analyzeJournals(read.journals, temp);
if (priors.global.battles !== 3) {
  throw new Error(`Ожидалось 3 партии, получено ${priors.global.battles}`);
}
if (
  priors.global.player1Wins !== 1 ||
  priors.global.player2Wins !== 1 ||
  priors.global.draws !== 1
) {
  throw new Error('Неверно посчитаны победы и ничьи');
}
if (priors.source.legacy !== 1) {
  throw new Error('Старый журнал без events не учтён как legacy');
}
if (
  priors.scenarios.meetingEngagement?.battles !== 3 ||
  priors.hazards.flame?.battles !== 3
) {
  throw new Error('Не посчитаны сценарий или ландшафт');
}
if (
  priors.factions.life?.battles !== 3 ||
  priors.factions.death?.battles !== 3
) {
  throw new Error('Не посчитаны фракции');
}
const lifeUnit = unitPriorFor(
  priors,
  'Лидер Жизни',
  'life',
  'life-hero',
  'life-hero',
);
if (
  !lifeUnit ||
  lifeUnit.battles !== 3 ||
  lifeUnit.damageDealt !== 3 ||
  lifeUnit.kills !== 1 ||
  lifeUnit.actions !== 1 ||
  lifeUnit.moves !== 1 ||
  lifeUnit.points !== 100 ||
  lifeUnit.pointsSamples !== 3
) {
  throw new Error(`Неверная статистика юнита: ${JSON.stringify(lifeUnit)}`);
}
if (lifeUnit.winRate < 0 || lifeUnit.winRate > 1 || lifeUnit.confidence < 0) {
  throw new Error('Винрейт или уверенность вне диапазона');
}
if (!priors.catalog.fingerprint) {
  throw new Error('Не построен отпечаток цен каталога');
}
const baseBonus = unitPriorBonus(lifeUnit);
const rebalancedBonus = priceAdjustedUnitPriorBonus(lifeUnit, 200);
if (Math.abs(rebalancedBonus) >= Math.abs(baseBonus)) {
  throw new Error('Подорожание юнита не снизило приор');
}
if (priors.firstPlayer.knownBattles !== 2) {
  throw new Error('Не посчитано преимущество первого игрока');
}

// Пустая папка не должна приводить к ошибке.
const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'tornscape-empty-'));
const emptyRead = await readJournals(empty);
const emptyPriors = analyzeJournals(emptyRead.journals, empty);
if (emptyRead.journals.length !== 0 || emptyPriors.global.battles !== 0) {
  throw new Error('Пустая папка обработана неверно');
}

await fs.rm(temp, { recursive: true, force: true });
await fs.rm(empty, { recursive: true, force: true });
console.log('OK: аналитика журналов, legacy и пустая папка');

const repeat = journal('pair', 2, 'player1', []);
repeat.players!.player1!.units = ['sword', 'bow', 'sword'].map(slug => ({
  name: slug, slug, factionSlug: 'life',
}));
const joint = analyzeJournals([repeat]).unitPairs;
if (joint?.['life:bow|sword']?.wins !== 1 || joint['life:bow|sword'].battles !== 1 ||
    Object.keys(joint).length !== 1) throw new Error('Пара должна учитываться один раз за партию');
