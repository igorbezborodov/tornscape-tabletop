import type { Unit } from '../types/game';
import { machineFrontAngle } from '../lib/technique';

// В координатах SVG положительные углы идут по часовой стрелке.
// Правая арка соответствует направлению orientation + 2 в defenseArcFor.
const sectors = [
  ['front', 0, 60, '#ff4343'],
  ['right', -90, 30, '#6dd9ff'],
  ['rear', 180, 60, '#ffbf54'],
  ['left', 90, 30, '#6dd9ff'],
] as const;

export function MachineArcs({ unit, x, y, radius, counterRotation }: {
  unit: Unit; x: number; y: number; radius: number; counterRotation: number;
}) {
  const angle = machineFrontAngle(unit);
  const arcs = unit.defenseArcs;
  if (angle === null || !arcs) return null;
  const front = angle - counterRotation;
  const label = `Сектор ${(unit.orientation ?? 0) + 1}/6. Защита спереди ${arcs.front}, справа ${arcs.right}, сзади ${arcs.rear}, слева ${arcs.left}`;
  return (
    <g pointerEvents="none" transform={`translate(${x} ${y}) scale(${radius / 100})`}
       role="img" aria-label={label}>
      <title>{label}</title>
      {sectors.map(([arc, offset, half, color]) => {
        const a = (half - 2) * Math.PI / 180;
        const dx = 94 * Math.cos(a);
        const dy = 94 * Math.sin(a);
        const degrees = front + offset;
        return (
          <g key={arc} transform={`rotate(${degrees})`}>
            <path d={`M${dx} ${-dy} A94 94 0 0 1 ${dx} ${dy}`}
              fill="none" stroke="#101827" strokeWidth="12" />
            <path d={`M${dx} ${-dy} A94 94 0 0 1 ${dx} ${dy}`}
              fill="none" stroke={color} strokeWidth="7" />
            {arc === 'front' && (
              <path d="M37 -6 H57 V-16 L79 0 57 16 V6 H37 Z"
                fill="#ff2020" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
            )}
            <circle cx="94" r="13" fill="#101827" stroke={color} strokeWidth="2.5" />
            <text transform={`translate(94 0) rotate(${-degrees})`}
              textAnchor="middle" y="7" fontSize="20" fontWeight="bold" fill="#fff">
              {arcs[arc]}
            </text>
          </g>
        );
      })}
    </g>
  );
}
