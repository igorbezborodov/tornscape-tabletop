import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import {
  emptyEtherealState,
  makeEtherealDraw,
} from '../src/lib/etherealPhenomena';
import { hexDistance } from '../src/lib/hex';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const store = useGameStore;
store.getState().hydrateGame(saved);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1');
const whirlwind = base.whirlwinds[0];
if (!unit || !whirlwind) throw new Error('Фикстура не содержит нужных объектов');

store.setState({
  selectionStack: [],
  ethereal: {
    ...emptyEtherealState(),
    deck: [],
    unreturned: ['portal'],
    draws: [makeEtherealDraw('portal', 'positive')],
    context: {
      unitId: unit.id,
      player: 'player1',
      whirlwindId: whirlwind.id,
      source: 'vortexHit',
      whirlwindPosition: whirlwind.position,
    },
    resolving: true,
  },
});

store.getState().resolveNextEthereal();
const opened = store.getState();
const request = [...opened.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
if (!request) throw new Error('«Портал» не открыл выбор Гекса');

const destinations = request.options
  .map(option => {
    const [q, r] = option.id.split(',').map(Number);
    return { option, q, r };
  })
  .filter(item => Number.isFinite(item.q) && Number.isFinite(item.r));

if (destinations.length === 0) {
  throw new Error('«Портал» не предложил ни одного Гекса');
}

for (const destination of destinations) {
  for (const ww of base.whirlwinds) {
    const distance = hexDistance(
      { q: destination.q, r: destination.r },
      ww.position,
    );
    if (distance <= 1) {
      throw new Error(
        `«Портал» подсветил Гекс ${destination.option.id} внутри Вихря ${ww.id}`,
      );
    }
  }
}

const touchesWhirlwind = destinations.some(destination =>
  base.whirlwinds.some(
    ww =>
      hexDistance(
        { q: destination.q, r: destination.r },
        ww.position,
      ) === 2,
  ),
);
if (!touchesWhirlwind) {
  throw new Error('«Портал» не подсветил ни одного Гекса, смежного с Вихрем');
}

console.log('OK: «Портал» подсвечивает Гексы рядом с Вихрем, а не внутри него');
