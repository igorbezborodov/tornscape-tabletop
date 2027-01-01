import { useGameStore } from '../src/store/gameStore';

// Только для синхронных симуляций в Node. Журнал и состояние предыдущей
// партии не должны менять следующую последовательность случайных чисел.
export function beginSimulation(random: () => number) {
  const previous = { random: Math.random, now: Date.now };
  let clock = 1700000000000;
  Math.random = random;
  Date.now = () => clock++;
  try {
    useGameStore.setState(useGameStore.getInitialState(), true);
  } catch (error) {
    restore();
    throw error;
  }
  function restore() {
    Math.random = previous.random;
    Date.now = previous.now;
  }
  return restore;
}
