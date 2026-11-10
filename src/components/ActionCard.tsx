import {
  ACTION_LABEL,
  DAMAGE_TYPE_LABEL,
  DOMAIN_LABEL,
  type ActionTile,
  type Unit,
} from '../types/game';
import { isAttackAction } from '../lib/actions';
import { specialActionRangeUsesHexsons } from '../lib/specialActions';
import {
  ACTION_KIND_ICON,
  DAMAGE_TYPE_STYLE,
  actionTags,
  formatDicePoolDetailed,
  formatRangeDistance,
} from '../lib/actionPresentation';
import DicePool from './DicePool';

type ActionCardProps = {
  tile: ActionTile;
  unit?: Unit;
  enabled: boolean;
  selected: boolean;
  disabledReason?: string;
  onSelect: () => void;
};

const chipStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '1px 6px',
  borderRadius: 999,
  background: '#24384d',
  border: '1px solid #3e5a74',
  fontSize: 11,
  lineHeight: 1.5,
  whiteSpace: 'nowrap' as const,
};

const ActionCard = ({
  tile,
  unit,
  enabled,
  selected,
  disabledReason,
  onSelect,
}: ActionCardProps) => {
  const attack = isAttackAction(tile);
  const damageStyle = DAMAGE_TYPE_STYLE[tile.damageType ?? 'physical'];
  const tags = actionTags(tile);
  const poolText = formatDicePoolDetailed(tile.pool);
  const rangeText = formatRangeDistance(
    tile.range,
    tile.kind,
    unit?.size,
    specialActionRangeUsesHexsons(tile),
  );
  return (
    <button
      type="button"
      disabled={!enabled}
      onClick={onSelect}
      title={tile.description ?? ACTION_LABEL[tile.kind]}
      style={{
        width: '100%',
        textAlign: 'left',
        padding: '9px 10px',
        borderRadius: 7,
        border: selected ? '1px solid #c9a227' : '1px solid #55708a',
        background: selected ? '#3d4a2f' : enabled ? '#33506d' : '#243141',
        color: enabled ? '#fff' : '#8a9aaa',
        cursor: enabled ? 'pointer' : 'not-allowed',
        opacity: enabled ? 1 : 0.72,
        display: 'flex',
        flexDirection: 'column',
        gap: 5,
      }}
    >
      <span
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 6,
          width: '100%',
          flexWrap: 'wrap',
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 14 }}>
          {ACTION_KIND_ICON[tile.kind]}
        </span>
        <b style={{ fontSize: 14 }}>{tile.name}</b>
        <span style={{ fontSize: 11, opacity: 0.8 }}>
          {ACTION_LABEL[tile.kind]} · ◆{tile.timeCost}
        </span>
      </span>

      {attack ? (
        <>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              flexWrap: 'wrap',
              fontSize: 12,
            }}
          >
            <DicePool pool={tile.pool ?? {}} size={10} />
            {poolText && <span style={{ opacity: 0.9 }}>{poolText}</span>}
          </span>
          <span style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {tile.noDamageAttack ? (
              <span style={{ ...chipStyle, color: '#cbd5df' }}>Без урона</span>
            ) : (
              <span
                style={{
                  ...chipStyle,
                  color: damageStyle.color,
                  background: damageStyle.background,
                  borderColor: damageStyle.color,
                }}
              >
                <span aria-hidden="true">{damageStyle.icon}</span>
                Урон {tile.damage ?? 0} ·{' '}
                {DAMAGE_TYPE_LABEL[tile.damageType ?? 'physical']}
              </span>
            )}
            {rangeText && <span style={chipStyle}>Дист. {rangeText}</span>}
          </span>
        </>
      ) : (
        <>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              flexWrap: 'wrap',
              fontSize: 12,
            }}
          >
            {poolText ? (
              <>
                <DicePool pool={tile.pool ?? {}} size={10} />
                <span style={{ opacity: 0.85 }}>Пул: {poolText}</span>
              </>
            ) : tile.reaction || tile.kind === 'defend' ? null : (
              <span style={{ opacity: 0.7 }}>Бросок не требуется</span>
            )}
          </span>
          <span
            style={{
              display: 'flex',
              gap: 5,
              flexWrap: 'wrap',
              fontSize: 12,
            }}
          >
            {rangeText && <span style={chipStyle}>Дист. {rangeText}</span>}
            {tile.description && (
              <span style={{ opacity: 0.8, lineHeight: 1.35 }}>
                {tile.description}
              </span>
            )}
          </span>
        </>
      )}

      {(tags.length > 0 || tile.faithCost) && (
        <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {tile.faithCost && (
            <span
              style={{
                ...chipStyle,
                color: '#f0d9a0',
                borderColor: '#8a6a3a',
              }}
            >
              Вера {DOMAIN_LABEL[tile.faithCost.domain]}: {tile.faithCost.amount}
            </span>
          )}
          {tags.map(tag => (
            <span key={tag} style={chipStyle}>
              {tag}
            </span>
          ))}
        </span>
      )}

      {!enabled && disabledReason && (
        <span
          style={{
            fontSize: 11,
            color: '#e0a0a0',
            lineHeight: 1.3,
          }}
        >
          {disabledReason}
        </span>
      )}
    </button>
  );
};

export default ActionCard;
