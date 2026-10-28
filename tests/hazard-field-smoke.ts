import { useGameStore } from '../src/store/gameStore';
import type { HazardTerrainChoice } from '../src/lib/setup';

const store = useGameStore;
const hazardCounts = (choice: HazardTerrainChoice) => {
  store.getState().startGameWithRosters([], [], {
    scenario: 'meetingEngagement',
    hazard: choice,
  });
  const terrain = store.getState().terrain;
  return {
    flame: [...terrain.values()].filter(item => item.type === 'flame').length,
    swamp: [...terrain.values()].filter(item => item.type === 'swamp').length,
    quicksand: [...terrain.values()].filter(item => item.type === 'quicksand').length,
  };
};
const none = hazardCounts('none');
const flame = hazardCounts('flame');
const swamp = hazardCounts('swamp');
const quicksand = hazardCounts('quicksand');
console.log('hazard fields', { none, flame, swamp, quicksand });
if (none.flame + none.swamp + none.quicksand !== 0) {
  throw new Error('Поле без Опасного Ландшафта содержит опасные гексы');
}
if (flame.flame === 0) throw new Error('Пламенная Земля не расставлена');
if (swamp.swamp === 0) throw new Error('Губительная Топь не расставлена');
if (quicksand.quicksand === 0) throw new Error('Зыбучие Пески не расставлены');
if (
  flame.swamp + flame.quicksand + swamp.flame + swamp.quicksand +
  quicksand.flame + quicksand.swamp !== 0
) {
  throw new Error('Выбранное поле содержит чужой вид Опасного Ландшафта');
}
console.log('OK hazard field choice');
