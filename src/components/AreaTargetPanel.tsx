import { useState } from 'react';
import { useAgentConfigStore } from '../agent/configStore';
import { actionRollAgilityBudget } from '../lib/actionRolls';
import { DIE_META, FACE_LABEL } from '../lib/dice';
import { useGameStore } from '../store/gameStore';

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

const AreaTargetPanel = ({ onOpenLog }: { onOpenLog?: () => void }) => {
  const {
    pendingAreaTargets,
    pendingStep11,
    units,
    crystals,
    rerollAreaDefense,
    confirmAreaTarget,
  } = useGameStore();
  const controllers = useAgentConfigStore(state => state.controllers);
  const [selectedAgility, setSelectedAgility] = useState<string[]>([]);
  const [selectedEther, setSelectedEther] = useState<string[]>([]);
  const pending = pendingAreaTargets[0];
  if (!pending) return null;
  const target = units.find(unit => unit.id === pending.targetId);
  if (!target) return null;
  const humanDefense = controllers[target.player]?.kind === 'human';
  const agilityBudget = actionRollAgilityBudget(pending.defenseDice);
  const agilityIds = selectedAgility.filter(id =>
    pending.defenseDice.some(
      die => die.id === id && die.type !== 'agility',
    ),
  );
  const crystalBudget = crystals[target.player] ?? 0;
  const etherIds = selectedEther.filter(id =>
    pending.defenseDice.some(die => die.id === id),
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
        background: '#2a3a4d',
        border: '1px solid #c9a227',
        borderRadius: 8,
        padding: 16,
        fontSize: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ fontSize: 12, opacity: 0.75 }}>
          Шаг 11 · Вторичная цель · осталось:{' '}
          {pendingAreaTargets.length}
        </div>
        {onOpenLog && (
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
        )}
      </div>
      <h3 style={{ margin: 0, fontSize: 19 }}>
        {pending.areaLabel}: «{pending.targetName}»
      </h3>
      <div style={{ opacity: 0.85 }}>
        {pending.attackerName} · {pending.tileName}
      </div>
      <div style={{ opacity: 0.85 }}>
        Кубики Атаки:{' '}
        <b>
          {pending.attackDice
            .map(die => `${DIE_META[die.type].glyph} ${FACE_LABEL[die.face]}`)
            .join(' · ') || '—'}
        </b>
      </div>
      <div>
        Кубики Защиты:{' '}
        <b>
          {pending.defenseDice
            .map(die => `${DIE_META[die.type].glyph} ${FACE_LABEL[die.face]}`)
            .join(' · ') || '—'}
        </b>
      </div>

      {humanDefense && !pending.agilityUsed && agilityBudget > 0 && (
        <div>
          <div style={{ opacity: 0.85, marginBottom: 5 }}>
            Успехов Ловкости: {agilityBudget}. Отметьте кубики защиты.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            {pending.defenseDice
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
                    style={dieButtonStyle(selected)}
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
              rerollAreaDefense('agility', agilityIds);
              setSelectedAgility([]);
            }}
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #4a7a4a',
              background: '#33503a',
              color: '#fff',
              cursor: agilityIds.length > 0 ? 'pointer' : 'not-allowed',
              fontSize: 13,
            }}
          >
            Перебросить защиту за Ловкость ({agilityIds.length}/
            {agilityBudget})
          </button>
        </div>
      )}

      {humanDefense && !pending.crystalUsed && crystalBudget > 0 && (
        <div>
          <div style={{ opacity: 0.85, marginBottom: 5 }}>
            Кристаллы Эфира: {crystalBudget}. Отметьте кубики защиты.
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            {pending.defenseDice.map(die => {
              const selected = etherIds.includes(die.id);
              return (
                <button
                  key={die.id}
                  type="button"
                  onClick={() =>
                    toggle(die.id, etherIds, setSelectedEther, crystalBudget)
                  }
                  disabled={!selected && etherIds.length >= crystalBudget}
                  style={dieButtonStyle(selected)}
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
              rerollAreaDefense('ether', etherIds);
              setSelectedEther([]);
            }}
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #6b5bb5',
              background: '#4a3f6a',
              color: '#fff',
              cursor: etherIds.length > 0 ? 'pointer' : 'not-allowed',
              fontSize: 13,
            }}
          >
            Перебросить защиту за эфир ({etherIds.length}/{crystalBudget})
          </button>
        </div>
      )}

      {!humanDefense && (
        <div style={{ opacity: 0.75, fontSize: 12 }}>
          Защиту разыгрывает бот.
        </div>
      )}
      {pendingStep11 && (
        <div style={{ color: '#e0a0a0', fontSize: 12 }}>
          Сначала завершите окно Шага 11.
        </div>
      )}

      <div style={{ fontSize: 11, opacity: 0.72 }}>
        {pendingAreaTargets.length > 1
          ? 'Окно закроется после применения урона — затем откроется следующая вторичная цель.'
          : 'Это последняя вторичная цель. После применения урона окно закроется.'}
      </div>

      <button
        type="button"
        disabled={Boolean(pendingStep11)}
        onClick={confirmAreaTarget}
        style={{
          padding: '10px',
          borderRadius: 6,
          border: '1px solid #8a6a3a',
          background: '#4a3f1f',
          color: '#fff',
          cursor: pendingStep11 ? 'not-allowed' : 'pointer',
          fontSize: 14,
        }}
      >
        {pendingAreaTargets.length > 1
          ? 'Применить урон и перейти к следующей цели'
          : 'Применить урон и закрыть окно'}
      </button>
    </div>
  );
};

export default AreaTargetPanel;
