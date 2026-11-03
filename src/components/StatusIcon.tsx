import type { MiniStatus, StateMarker } from '../types/game';
import {
  MINI_STATUS_LABEL,
  STATE_MARKER_ICON,
  STATE_MARKER_LABEL,
} from '../types/game';
import { MINI_STATUS_IMAGE, STATE_MARKER_IMAGE } from '../lib/statusIcons';

const iconStyle = (size: number) => ({
  width: size,
  height: size,
  objectFit: 'cover' as const,
  borderRadius: 3,
  verticalAlign: 'middle' as const,
  flex: 'none',
});

export const StateMarkerIcon = ({
  marker,
  size = 20,
}: {
  marker: StateMarker;
  size?: number;
}) => {
  const src = STATE_MARKER_IMAGE[marker];
  if (!src) {
    return (
      <span title={STATE_MARKER_LABEL[marker]}>
        {STATE_MARKER_ICON[marker]}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={STATE_MARKER_LABEL[marker]}
      title={STATE_MARKER_LABEL[marker]}
      style={iconStyle(size)}
    />
  );
};

export const MiniStatusIcon = ({
  status,
  size = 20,
  showLabel = false,
}: {
  status: MiniStatus;
  size?: number;
  showLabel?: boolean;
}) => {
  const src = MINI_STATUS_IMAGE[status];
  const label = MINI_STATUS_LABEL[status];
  if (!src) return <span>{label}</span>;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        verticalAlign: 'middle',
      }}
    >
      <img src={src} alt={label} title={label} style={iconStyle(size)} />
      {showLabel ? <span>{label}</span> : null}
    </span>
  );
};
