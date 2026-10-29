import { useState } from 'react';
import { playerTitle, useGameStore } from '../store/gameStore';
import { useAgentConfigStore } from '../agent/configStore';

/**
 * Окно Защиты цели от атаки Кристального Двойника. Копия уже создана
 * в пределах 1 Гексона от Вихря; здесь защищающийся выбирает Защиту/Уклонение
 * и доступную Реакцию, после чего бросок атаки разрешается.
 */
const EtherealCopyAttackPanel = () => {
  const state = useGameStore();
  const controllers = useAgentConfigStore(store => store.controllers);
  const pending = state.ethereal.pendingAttack;
  const [defense, setDefense] = useState<'defend' | 'evasion'>('defend');
  if (!pending) return null;

  const target = state.units.find(unit => unit.id === pending.targetId);
  if (!target) return null;
  const defenderIsBot = controllers[target.player]?.kind === 'bot';
  const reactionTiles = target.attackTiles.filter(
    tile =>
      tile.reaction &&
      tile.kind !== 'meleeAttack' &&
      tile.kind !== 'rangedAttack',
  );

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 8,
        border: '1px solid #8a6a3a',
        background: '#2f2a1e',
        fontSize: 13,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <b>
        {pending.selfAttack
          ? 'Кристальный Двойник: Исследователь атакует себя'
          : 'Кристальный Двойник: Защита цели'}
      </b>
      <div style={{ opacity: 0.85 }}>
        «{pending.copy.name}» атакует «{target.name}»
        {pending.selfAttack ? '' : ' · '}
        {pending.selfAttack ? null : playerTitle(target.player)}
      </div>
      {!defenderIsBot && (
        <div style={{ display: 'flex', gap: 6 }}>
          {(['defend', 'evasion'] as const).map(choice => (
            <button
              key={choice}
              type="button"
              onClick={() => setDefense(choice)}
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: 5,
                border:
                  defense === choice
                    ? '1px solid #c9a227'
                    : '1px solid #55708a',
                background: defense === choice ? '#4a5a2f' : '#33506d',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {choice === 'defend' ? 'Защита' : 'Уклонение'}
            </button>
          ))}
        </div>
      )}
      {!defenderIsBot && reactionTiles.length > 0 && (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {reactionTiles.map(tile => (
            <button
              key={tile.id}
              type="button"
              onClick={() => state.declareReaction(target.id, 'action', tile.id)}
              style={{
                padding: '6px 8px',
                borderRadius: 5,
                border: '1px solid #6f8ab0',
                background: '#2f4560',
                color: '#fff',
                cursor: 'pointer',
              }}
              title={tile.description}
            >
              Реакция «{tile.name}»
            </button>
          ))}
        </div>
      )}
      {defenderIsBot && (
        <div style={{ opacity: 0.65 }}>Способ Защиты выберет бот.</div>
      )}
      <button
        type="button"
        onClick={() => state.resolveEtherealCopyAttack(defense)}
        style={{
          padding: '8px 10px',
          borderRadius: 6,
          border: '1px solid #8a6a3a',
          background: '#c9a227',
          color: '#101820',
          fontWeight: 'bold',
          cursor: 'pointer',
        }}
      >
        Провести атаку
      </button>
    </div>
  );
};

export default EtherealCopyAttackPanel;
