import { useState } from 'react';
import { DIE_META, FACE_LABEL } from '../lib/dice';
import { actionRollAgilityBudget } from '../lib/actionRolls';
import { useGameStore } from '../store/gameStore';
import { STATE_MARKER_LABEL, type StateMarker } from '../types/game';

const dieButtonStyle = (selected: boolean) =>
  ({
    padding: '7px 9px',
    borderRadius: 6,
    border: selected ? '2px solid #c9a227' : '1px solid #4b647d',
    background: '#243243',
    color: '#fff',
    cursor: 'pointer',
    fontSize: 12,
  }) as const;

const ActionRollPanel = () => {
  const {
    pendingActionRoll,
    units,
    crystals,
    rerollActionRoll,
    discardEquipment,
    continueActionRoll,
    spendHealCritical,
  } = useGameStore();
  const [selectedAgility, setSelectedAgility] = useState<string[]>([]);
  const [selectedEther, setSelectedEther] = useState<string[]>([]);
  const [selectedFate, setSelectedFate] = useState<string[]>([]);

  if (!pendingActionRoll) return null;
  const unit = units.find(item => item.id === pendingActionRoll.unitId);
  if (!unit) return null;
  const dice = pendingActionRoll.dice;
  const agilityBudget = actionRollAgilityBudget(dice);
  const agilityIds = selectedAgility.filter(id =>
    dice.some(die => die.id === id && die.type !== 'agility'),
  );
  const crystalBudget = crystals[unit.player] ?? 0;
  const etherIds = selectedEther.filter(id =>
    dice.some(die => die.id === id),
  );
  const resolutionTarget = pendingActionRoll.resolution
    ? units.find(item => item.id === pendingActionRoll.resolution?.targetId)
    : undefined;
  const criticals = dice.filter(die => die.face === 'critical').length;
  const healMarkersUsed = pendingActionRoll.healMarkersUsed?.length ?? 0;
  const healMarkerChoices: StateMarker[] =
    pendingActionRoll.resolution?.kind === 'specialHeal' &&
    resolutionTarget &&
    criticals > healMarkersUsed
      ? [...new Set(resolutionTarget.stateMarkers)]
      : [];
  const fateCards = (unit.equipment ?? []).find(
    item => item.slug === 'fate_cards' && !item.discarded,
  );
  const fateAttackDice = dice.filter(die => die.type === 'attack');
  const fateIds = selectedFate.filter(id =>
    fateAttackDice.some(die => die.id === id),
  );
  const toggle = (
    id: string,
    current: string[],
    setter: (value: string[]) => void,
    budget: number,
  ) => {
    if (current.includes(id)) {
      setter(current.filter(value => value !== id));
      return;
    }
    if (current.length >= budget) return;
    setter([...current, id]);
  };

  return (
    <div
      style={{
        background: '#1f2a38',
        border: '1px solid #8a6ac9',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
      }}
    >
      <h3 style={{ margin: 0, fontSize: 17 }}>Бросок действия</h3>
      <div>
        {unit.name}:{' '}
        <b>
          {dice
            .map(die => `${DIE_META[die.type].glyph} ${FACE_LABEL[die.face]}`)
            .join(' · ')}
        </b>
      </div>

      {!pendingActionRoll.agilityUsed && agilityBudget > 0 && (
        <div>
          <div style={{ opacity: 0.85, marginBottom: 5 }}>
            Успехов Ловкости: {agilityBudget}. Отметьте кубики для переброса.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            {dice
              .filter(die => die.type !== 'agility')
              .map(die => {
                const selected = agilityIds.includes(die.id);
                return (
                  <button
                    key={die.id}
                    type="button"
                    onClick={() =>
                      toggle(
                        die.id,
                        agilityIds,
                        setSelectedAgility,
                        agilityBudget,
                      )
                    }
                    disabled={!selected && agilityIds.length >= agilityBudget}
                    style={{
                      ...dieButtonStyle(selected),
                      opacity:
                        !selected && agilityIds.length >= agilityBudget
                          ? 0.55
                          : 1,
                    }}
                  >
                    {DIE_META[die.type].glyph} {FACE_LABEL[die.face]}
                  </button>
                );
              })}
          </div>
          <button
            type="button"
            disabled={agilityIds.length === 0}
            onClick={() => {
              rerollActionRoll('agility', agilityIds);
              setSelectedAgility([]);
            }}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #4a7a4a',
              background: '#33503a',
              color: '#fff',
              cursor: agilityIds.length > 0 ? 'pointer' : 'not-allowed',
              fontSize: 13,
              width: '100%',
            }}
          >
            Перебросить за Ловкость ({agilityIds.length}/{agilityBudget})
          </button>
        </div>
      )}

      {!pendingActionRoll.crystalUsed && crystalBudget > 0 && (
        <div>
          <div style={{ opacity: 0.85, marginBottom: 5 }}>
            Кристаллы Эфира: {crystalBudget}. Отметьте кубики для переброса.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            {dice.map(die => {
              const selected = etherIds.includes(die.id);
              return (
                <button
                  key={die.id}
                  type="button"
                  onClick={() =>
                    toggle(die.id, etherIds, setSelectedEther, crystalBudget)
                  }
                  disabled={!selected && etherIds.length >= crystalBudget}
                  style={{
                    ...dieButtonStyle(selected),
                    opacity:
                      !selected && etherIds.length >= crystalBudget ? 0.55 : 1,
                  }}
                >
                  {DIE_META[die.type].glyph} {FACE_LABEL[die.face]}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={etherIds.length === 0}
            onClick={() => {
              rerollActionRoll('ether', etherIds);
              setSelectedEther([]);
            }}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #6b5bb5',
              background: '#4a3f6a',
              color: '#fff',
              cursor: etherIds.length > 0 ? 'pointer' : 'not-allowed',
              fontSize: 13,
              width: '100%',
            }}
          >
            Перебросить за эфир ({etherIds.length}/{crystalBudget})
          </button>
        </div>
      )}

      {fateCards && fateAttackDice.length > 0 && (
        <div>
          <div style={{ opacity: 0.85, marginBottom: 5 }}>
            «Карты Судьбы»: отметьте любые Кубики Атаки для переброса.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            {fateAttackDice.map(die => {
              const selected = fateIds.includes(die.id);
              return (
                <button
                  key={die.id}
                  type="button"
                  onClick={() =>
                    toggle(
                      die.id,
                      fateIds,
                      setSelectedFate,
                      fateAttackDice.length,
                    )
                  }
                  style={dieButtonStyle(selected)}
                >
                  {DIE_META[die.type].glyph} {FACE_LABEL[die.face]}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={fateIds.length === 0}
            onClick={() => {
              discardEquipment(unit.id, 'fate_cards', {
                fateDieIds: fateIds,
              });
              setSelectedFate([]);
            }}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #8a6a3a',
              background: '#4a3f1f',
              color: '#fff',
              cursor: fateIds.length > 0 ? 'pointer' : 'not-allowed',
              opacity: fateIds.length > 0 ? 1 : 0.55,
              fontSize: 13,
              width: '100%',
            }}
          >
            Сбросить «Карты Судьбы» и перебросить выбранные ({fateIds.length})
          </button>
        </div>
      )}

      {healMarkerChoices.length > 0 && (
        <div
          style={{
            padding: 9,
            borderRadius: 6,
            border: '1px solid #8a6a3a',
            background: '#2f2a1f',
          }}
        >
          <div style={{ marginBottom: 6, opacity: 0.9 }}>
            Критический Успех Лечения: можно вместо Лечения снять один Маркер.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {healMarkerChoices.map(marker => (
              <button
                key={marker}
                type="button"
                onClick={() => spendHealCritical(marker)}
                style={{
                  padding: '6px 9px',
                  borderRadius: 6,
                  border: '1px solid #a08040',
                  background: '#4a3a1f',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Снять «{STATE_MARKER_LABEL[marker]}»
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={continueActionRoll}
        style={{
          padding: '10px',
          borderRadius: 6,
          border: '1px solid #55708a',
          background: '#33506d',
          color: '#fff',
          cursor: 'pointer',
          fontSize: 15,
        }}
      >
        Продолжить действие
      </button>
    </div>
  );
};

export default ActionRollPanel;
