import { autoBuildRoster, type AutoRosterCatalog } from '../src/lib/autoRoster';
import { SCENARIO_LIST } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';
import type { HeroDetailDto } from '../src/lib/api';

const base = 'http://localhost:3001';
const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json() as Promise<T>;
};
const details = new Map<string, Promise<HeroDetailDto>>();
const loadHero = (slug: string): Promise<HeroDetailDto> => {
  const cached = details.get(slug);
  if (cached) return cached;
  const request = get<HeroDetailDto>(`/api/heroes/${encodeURIComponent(slug)}`);
  details.set(slug, request);
  return request;
};
const catalog: AutoRosterCatalog = {
  listDomains: () => get('/api/domains'),
  listFactions: slug => get(`/api/factions${slug ? `?domainSlug=${encodeURIComponent(slug)}` : ''}`),
  listHeroes: slug => get(`/api/heroes${slug ? `?factionSlug=${encodeURIComponent(slug)}` : ''}`),
  loadHero,
};
const heroes = await catalog.listHeroes();
let failures = 0;
let total = 0;
const run = async (label: string, options: Parameters<typeof autoBuildRoster>[0]) => {
  total++;
  try {
    const result = await autoBuildRoster(options);
    if (result.problems.length > 0) {
      failures++;
      console.log('FAIL', label, result.problems.join(' | '));
    }
  } catch (error) {
    failures++;
    console.log('ERROR', label, error instanceof Error ? error.message : error);
  }
};
for (const hero of heroes) {
  for (const points of [200, 300, 400]) {
    await run(`${hero.factionSlug}/${hero.slug}/${points}`, {
      mode: 'auto',
      formatPoints: points,
      catalog,
      heroSlug: hero.slug,
    });
  }
}
const scenarioHero = heroes[0];
if (scenarioHero) {
  const hazards: HazardTerrainChoice[] = ['none', 'flame', 'swamp', 'quicksand'];
  for (const scenario of SCENARIO_LIST) {
    for (const hazard of hazards) {
      await run(`${scenario.id}/${hazard}`, {
        mode: 'auto',
        formatPoints: 300,
        catalog,
        heroSlug: scenarioHero.slug,
        scenario: scenario.id,
        hazard,
      });
    }
  }
}
console.log(`Audit: ${total - failures}/${total} rosters valid (${heroes.length} heroes, ${SCENARIO_LIST.length} scenarios).`);
if (failures > 0) process.exit(1);
