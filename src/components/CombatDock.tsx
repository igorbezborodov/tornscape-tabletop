import DicePool from './DicePool';
import {
  ACTION_LABEL,
  DAMAGE_TYPE_LABEL,
  type ActionTile,
  type HexCoord,
  type PlayerId,
  type Unit,
} from '../types/game';
import {
  ACTION_KIND_ICON,
  DAMAGE_TYPE_STYLE,
  actionTags,
  formatDicePool,
  formatDicePoolDetailed,
  formatRangeDistance,
} from '../lib/actionPresentation';
import type { AttackForecast } from '../store/gameStore';
import { specialActionRangeUsesHexsons } from '../lib/specialActions';

type CombatDockProps = {
  tile: ActionTile;
  attacker?: Unit;
  target: Unit;
  targetConfirmed: boolean;
  regionSelection?: {
    orientation: number;
    confirmed: boolean;
    secondaryCount: number;
  };
  areaHexsonSelection?: {
    options: HexCoord[];
    selected?: HexCoord;
    confirmed: boolean;
  };
  counterOptions?: Array<{
    unitId: string;
    name: string;
    tiles: Array<{ id: string; name: string; description?: string }>;
  }>;
  reactionChoices?: Array<{
    unitId: string;
    name: string;
    player: PlayerId;
    tiles: Array<{ id: string; name: string; description?: string }>;
  }>;
  pendingCounterIds?: Set<string>;
  counterDefenseChoice?: 'defend' | 'evasion';
  /** Имя атакующего, отвечающего на Встречные Атаки. */
  counterDefenseOwner?: string;
  /** Ответ на Встречную Атаку выбирает бот — кнопки недоступны. */
  counterDefenseLocked?: boolean;
  onDeclareReaction?: (
    unitId: string,
    reaction: 'counterAttack' | 'action',
    tileId: string,
  ) => void;
  onCounterDefenseChoice?: (choice: 'defend' | 'evasion') => void;
  forecast: AttackForecast | null;
  defenseChoice: 'defend' | 'evasion';
  defenderIsBot: boolean;
  secondaryCount: number;
  onDefenseChoice: (choice: 'defend' | 'evasion') => void;
  onRotateRegion: (delta: number) => void;
  onConfirmRegion: () => void;
  onSelectAreaHexson: (hex: HexCoord) => void;
  onConfirm: () => void;
  onOpenLog: () => void;
};

const chipStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 7px',
  borderRadius: 999,
  border: '1px solid #4b647d',
  background: '#223549',
  fontSize: 11,
  whiteSpace: 'nowrap' as const,
};

const CombatDock = ({
  tile,
  attacker,
  target,
  targetConfirmed,
  regionSelection,
  areaHexsonSelection,
  counterOptions = [],
  reactionChoices = [],
  pendingCounterIds,
  counterDefenseChoice,
  counterDefenseOwner,
  counterDefenseLocked = false,
  onDeclareReaction,
  onCounterDefenseChoice,
  forecast,
  defenseChoice,
  defenderIsBot,
  secondaryCount,
  onDefenseChoice,
  onRotateRegion,
  onConfirmRegion,
  onSelectAreaHexson,
  onConfirm,
  onOpenLog,
}: CombatDockProps) => {
  const damageStyle = DAMAGE_TYPE_STYLE[tile.damageType ?? 'physical'];
  const tags = actionTags(tile);
  const needsRegion = Boolean(regionSelection && !regionSelection.confirmed);
  const needsAreaHexson = Boolean(
    areaHexsonSelection && !areaHexsonSelection.confirmed,
  );
  const needsChoice = needsRegion || needsAreaHexson;
  const pendingCounters = pendingCounterIds ?? new Set<string>();
  const rangeText = formatRangeDistance(
    tile.range,
    tile.kind,
    attacker?.size,
    specialActionRangeUsesHexsons(tile),
  );
  const shownAttack = forecast
    ? forecast.attack
    : tile.pool ?? { attack: 0, mastery: 0, agility: 0 };
  const attackBase = forecast?.attackBase ??
    tile.pool ?? { attack: 0, mastery: 0, agility: 0 };
  const attackChanged =
    shownAttack.attack !== (attackBase.attack ?? 0) ||
    shownAttack.mastery !== (attackBase.mastery ?? 0) ||
    shownAttack.agility !== (attackBase.agility ?? 0);
  return (
    <div
      style={{
        marginTop: 8,
        marginBottom: 0,
        flexShrink: 0,
        padding: '10px 12px',
        borderRadius: 8,
        border: '1px solid #c9a227',
        background: 'linear-gradient(180deg, #2f2a1e 0%, #1f2d3d 100%)',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        fontSize: 13,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 10,
          alignItems: 'baseline',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontWeight: 'bold', fontSize: 14 }}>
          <span aria-hidden="true" style={{ marginRight: 5 }}>
            {ACTION_KIND_ICON[tile.kind]}
          </span>
          {tile.name}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ opacity: 0.8, fontSize: 11 }}>
            Панель атаки · Шаг 6: Бросок Защиты
          </span>
          <button
            type="button"
            onClick={onOpenLog}
            title="Открыть журнал партии"
            style={{
              padding: '3px 8px',
              borderRadius: 6,
              border: '1px solid #55708a',
              background: '#2a3a4d',
              color: '#fff',
              cursor: 'pointer',
              fontSize: 11,
            }}
          >
            📜 Журнал
          </button>
        </span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span style={chipStyle}>
          {ACTION_LABEL[tile.kind]} · ◆{tile.timeCost}
        </span>
        {rangeText && <span style={chipStyle}>Дист. {rangeText}</span>}
        {tile.noDamageAttack ? (
          <span style={chipStyle}>Без урона</span>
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
        {tags.slice(0, 4).map(tag => (
          <span key={tag} style={chipStyle}>
            {tag}
          </span>
        ))}
      </div>

      {regionSelection && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '7px 9px',
            borderRadius: 6,
            border: regionSelection.confirmed
              ? '1px solid #4f7a5a'
              : '1px dashed #a98bd0',
            background: regionSelection.confirmed
              ? '#243b2f'
              : '#312a45',
          }}
        >
          <div style={{ lineHeight: 1.45 }}>
            <b>Атака по Региону.</b>{' '}
            {regionSelection.confirmed
              ? 'Регион подтверждён.'
              : 'Поверните треугольник из трёх Гексов и подтвердите его.'}
            <div style={{ fontSize: 11, opacity: 0.82 }}>
              Ориентация {regionSelection.orientation + 1}/6 · целей в зоне:{' '}
              {regionSelection.secondaryCount}
            </div>
          </div>
          {!regionSelection.confirmed && (
            <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => onRotateRegion(-1)}
                title="Повернуть регион в обратную сторону"
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid #7a6a9a',
                  background: '#40355a',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 15,
                }}
              >
                ⟲
              </button>
              <button
                type="button"
                onClick={() => onRotateRegion(1)}
                title="Повернуть регион"
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid #7a6a9a',
                  background: '#40355a',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 15,
                }}
              >
                ⟳
              </button>
              <button
                type="button"
                onClick={onConfirmRegion}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid #c9a227',
                  background: '#5a4a1f',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 'bold',
                }}
              >
                Подтвердить регион
              </button>
            </div>
          )}
        </div>
      )}

      {areaHexsonSelection && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            padding: '7px 9px',
            borderRadius: 6,
            border: areaHexsonSelection.confirmed
              ? '1px solid #4f7a5a'
              : '1px dashed #d0a050',
            background: areaHexsonSelection.confirmed
              ? '#243b2f'
              : '#3a3022',
          }}
        >
          <div style={{ lineHeight: 1.45 }}>
            <b>Атака по Площади.</b>{' '}
            {areaHexsonSelection.confirmed
              ? 'Гексон цели выбран.'
              : 'Цель занимает несколько Гексонов. Выберите, в каком из них сработает Атака по Площади.'}
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {areaHexsonSelection.options.map(hexson => {
              const selected = Boolean(
                areaHexsonSelection.selected &&
                  areaHexsonSelection.selected.q === hexson.q &&
                  areaHexsonSelection.selected.r === hexson.r,
              );
              return (
                <button
                  key={`${hexson.q},${hexson.r}`}
                  type="button"
                  disabled={areaHexsonSelection.confirmed}
                  onClick={() => onSelectAreaHexson(hexson)}
                  style={{
                    padding: '6px 9px',
                    borderRadius: 6,
                    border: selected
                      ? '2px solid #c9a227'
                      : '1px solid #7a6a4a',
                    background: selected ? '#5a4a1f' : '#3a3548',
                    color: '#fff',
                    cursor: areaHexsonSelection.confirmed
                      ? 'default'
                      : 'pointer',
                    fontSize: 12,
                  }}
                >
                  {selected ? '✓ ' : ''}Гексон {hexson.q},{hexson.r}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          fontSize: 12,
        }}
      >
        <DicePool pool={shownAttack} size={11} />
        <span style={{ opacity: 0.9 }}>
          {formatDicePoolDetailed(shownAttack)}
        </span>
        {attackChanged && (
          <span style={{ opacity: 0.7, fontSize: 11 }}>
            база {formatDicePool(attackBase)}
          </span>
        )}
        {forecast && forecast.attackNotes.length > 0 && (
          <span style={{ flexBasis: '100%', fontSize: 11, color: '#f0d9a0' }}>
            {forecast.attackNotes.join(' · ')}
          </span>
        )}
      </div>

      {targetConfirmed && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            padding: '9px 10px',
            borderRadius: 6,
            border: '1px solid #5d769a',
            background: '#1f2d3d',
          }}
        >
          <div style={{ fontWeight: 'bold', fontSize: 13 }}>
            Шаг 6: Реакции цели
          </div>
          {counterOptions.length === 0 && reactionChoices.length === 0 && (
            <div style={{ fontSize: 12, opacity: 0.75 }}>
              Доступных Реакций у цели нет.
            </div>
          )}
          {counterOptions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 12, opacity: 0.8 }}>
                Встречная Атака:
              </div>
              {counterOptions.map(option => (
                <div
                  key={option.unitId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 12 }}>«{option.name}»:</span>
                  {pendingCounters.has(option.unitId) ? (
                    <span style={{ color: '#c9a227', fontSize: 12 }}>
                      заявлена
                    </span>
                  ) : (
                    option.tiles.map(counterTile => (
                      <button
                        key={counterTile.id}
                        type="button"
                        onClick={() =>
                          onDeclareReaction?.(
                            option.unitId,
                            'counterAttack',
                            counterTile.id,
                          )
                        }
                        style={{
                          padding: '5px 8px',
                          borderRadius: 5,
                          border: '1px solid #55708a',
                          background: '#33506d',
                          color: '#fff',
                          cursor: 'pointer',
                          fontSize: 12,
                        }}
                      >
                        {counterTile.name}
                      </button>
                    ))
                  )}
                </div>
              ))}
            </div>
          )}
          {reactionChoices.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 12, opacity: 0.8 }}>
                Реакции цели:
              </div>
              {reactionChoices.map(choice => (
                <div
                  key={choice.unitId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 12 }}>
                    «{choice.name}» ·{' '}
                    {choice.player === 'player1' ? 'Игрок 1' : 'Игрок 2'}:
                  </span>
                  {choice.tiles.map(reactionTile => (
                    <button
                      key={reactionTile.id}
                      type="button"
                      onClick={() =>
                        onDeclareReaction?.(
                          choice.unitId,
                          'action',
                          reactionTile.id,
                        )
                      }
                      title={reactionTile.description}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 5,
                        border: '1px solid #6f8ab0',
                        background: '#2f4560',
                        color: '#fff',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      {reactionTile.name}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
          {pendingCounters.size > 0 && (
            <div
              style={{
                display: 'flex',
                gap: 6,
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 12, opacity: 0.8 }}>
                {counterDefenseOwner
                  ? `Ответ «${counterDefenseOwner}»:`
                  : 'Ответ атакующего:'}
              </span>
              {counterDefenseLocked || !onCounterDefenseChoice ? (
                <span style={{ fontSize: 12, opacity: 0.75 }}>
                  {counterDefenseChoice === 'evasion' ? 'Уклонение' : 'Защита'}{' '}
                  (решает бот)
                </span>
              ) : (
                (['defend', 'evasion'] as const).map(choice => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => onCounterDefenseChoice(choice)}
                    style={{
                      padding: '5px 8px',
                      borderRadius: 5,
                      border:
                        (counterDefenseChoice ?? 'defend') === choice
                          ? '1px solid #c9a227'
                          : '1px solid #55708a',
                      background:
                        (counterDefenseChoice ?? 'defend') === choice
                          ? '#3f6b4f'
                          : '#3a4a5d',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                  >
                    {choice === 'defend' ? 'Защита' : 'Уклонение'}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          paddingTop: 6,
          borderTop: '1px solid #4a3f1f',
        }}
      >
        <div style={{ lineHeight: 1.45 }}>
          <div>
            Цель: <b>«{target.name}»</b> · {target.hp}/{target.maxHp} Жизней
          </div>
          {targetConfirmed && forecast ? (
            <div style={{ opacity: 0.9 }}>
              Защита цели:{' '}
              {formatDicePoolDetailed({
                defense: forecast.defense,
                agility: forecast.agility,
              }) || 'нет кубиков'}{' '}
              · Уклонение:{' '}
              {formatDicePoolDetailed({ agility: forecast.evasionAgility }) ||
                'нет кубиков'}
              {forecast.appliedPiercing > 0
                ? ` · Бронебойность −${forecast.appliedPiercing}`
                : ''}
              {forecast.breaching ? ' · Пробивание' : ''}
              {forecast.mustEvade ? ' · только Уклонение' : ''}
            </div>
          ) : (
            <div style={{ opacity: 0.8 }}>
              Базовая Защита: {target.defensePool.defense}🛡 +{' '}
              {target.defensePool.agility}🌀
            </div>
          )}
          {targetConfirmed && forecast && forecast.defenseNotes.length > 0 && (
            <div style={{ fontSize: 11, color: '#f0d9a0' }}>
              {forecast.defenseNotes.join(' · ')}
            </div>
          )}
          {targetConfirmed && secondaryCount > 0 && (
            <div style={{ fontSize: 11, color: '#f0d9a0', marginTop: 2 }}>
              Вторичных целей: {secondaryCount}. Проверьте их Защиту и Реакции в
              панели «Цель атаки» справа.
            </div>
          )}
          {!targetConfirmed && (
            <div style={{ fontSize: 11, opacity: 0.75 }}>
              Цель можно сменить кликом по другой миниатюре на поле.
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            gap: 7,
            alignItems: 'stretch',
            flexWrap: 'wrap',
          }}
        >
          {targetConfirmed && !defenderIsBot && forecast && (
            <div style={{ display: 'flex', gap: 5 }}>
              <button
                type="button"
                disabled={forecast.mustEvade}
                onClick={() => onDefenseChoice('defend')}
                style={{
                  padding: '6px 9px',
                  borderRadius: 6,
                  border:
                    !forecast.mustEvade && defenseChoice === 'defend'
                      ? '1px solid #c9a227'
                      : '1px solid #55708a',
                  background:
                    !forecast.mustEvade && defenseChoice === 'defend'
                      ? '#4a5a2f'
                      : '#33506d',
                  color: '#fff',
                  cursor: forecast.mustEvade ? 'not-allowed' : 'pointer',
                  opacity: forecast.mustEvade ? 0.4 : 1,
                  fontSize: 12,
                }}
              >
                Защита · {forecast.defense}🛡 {forecast.agility}🌀
              </button>
              <button
                type="button"
                onClick={() => onDefenseChoice('evasion')}
                style={{
                  padding: '6px 9px',
                  borderRadius: 6,
                  border:
                    forecast.mustEvade || defenseChoice === 'evasion'
                      ? '1px solid #c9a227'
                      : '1px solid #55708a',
                  background:
                    forecast.mustEvade || defenseChoice === 'evasion'
                      ? '#4a5a2f'
                      : '#33506d',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Уклонение · {forecast.evasionAgility}🌀
              </button>
            </div>
          )}
          {targetConfirmed && defenderIsBot && (
            <span style={{ alignSelf: 'center', fontSize: 11, opacity: 0.75 }}>
              Способ Защиты выберет бот
            </span>
          )}
          <button
            type="button"
            onClick={onConfirm}
            disabled={needsChoice}
            style={{
              padding: '7px 13px',
              borderRadius: 6,
              border: 'none',
              background: needsChoice ? '#6a6250' : '#c9a227',
              color: needsChoice ? '#b9b1a0' : '#101820',
              fontWeight: 'bold',
              cursor: needsChoice ? 'not-allowed' : 'pointer',
              fontSize: 13,
            }}
          >
            {needsRegion
              ? 'Сначала подтвердите регион'
              : needsAreaHexson
                ? 'Сначала выберите Гексон'
                : targetConfirmed
                  ? 'Разрешить атаку'
                  : 'Подтвердить цель'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CombatDock;
