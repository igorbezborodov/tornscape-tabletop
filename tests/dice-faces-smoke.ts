import { DIE_FACES } from '../src/lib/dice';
import type { DieFace } from '../src/types/game';

const count = (faces: DieFace[], face: DieFace): number =>
  faces.filter(item => item === face).length;

const expected = {
  attack: { success: 3, critical: 1, blank: 2 },
  defense: { success: 2, critical: 1, blank: 3 },
  agility: { success: 2, critical: 0, blank: 4 },
  mastery: { success: 2, critical: 0, blank: 4 },
} as const;

for (const [type, faces] of Object.entries(DIE_FACES)) {
  const target = expected[type as keyof typeof expected];
  if (
    faces.length !== 6 ||
    count(faces, 'success') !== target.success ||
    count(faces, 'critical') !== target.critical ||
    count(faces, 'blank') !== target.blank
  ) {
    throw new Error(`Неверное распределение граней кубика ${type}`);
  }
}

console.log('OK: распределение граней кубиков');
