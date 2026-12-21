import { minHexDistanceBetween, unitFootprint } from './footprint';
import type { ActionTile, Unit } from '../types/game';

export const foodAction = (tile: ActionTile) =>
  tile.kind === 'itemAction' && /ЗАПАС ЕДЫ|НАСЫТИТЬ ОРДУ/i.test(tile.name);

export const foodOptions = (state: { units: Unit[]; hexsonCenters: Set<string> }, actor: Unit, tile: ActionTile) => {
  const levy = /НАСЫТИТЬ ОРДУ/i.test(tile.name);
  const level = Number(tile.name.match(/УРОВЕНЬ\s*(\d+)/i)?.[1] ?? 0);
  const source = unitFootprint(actor, state.hexsonCenters);
  const allies = state.units.filter(u => u.id !== actor.id && u.player === actor.player &&
    u.deployed && !u.reserve && !u.isItem && !u.dead && u.hp > 0 &&
    u.keywords?.some(k => /Брумгар/i.test(k)) &&
    minHexDistanceBetween(source, unitFootprint(u, state.hexsonCenters)) <= (tile.range || 3));
  if (levy) return [[actor, ...allies]];
  if (!level) return [[actor]];
  const targets = [actor, ...allies];
  const options = targets.map(u => [u]);
  if (level >= 2) {
    for (let i = 0; i < targets.length; i++) {
      for (const other of targets.slice(i + 1)) options.push([targets[i]!, other]);
    }
  }
  return options;
};
