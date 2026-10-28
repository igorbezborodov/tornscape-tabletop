import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AgentRunner } from '../agent/runner';
import { promptFor } from '../agent/prompts';
import type { ControllerConfig } from '../agent/types';
import { useGameStore } from '../store/gameStore';

const buttonStyle = (active = true): CSSProperties => ({
  padding: '6px 9px',
  borderRadius: 6,
  border: '1px solid #55708a',
  background: active ? '#3a5a80' : '#33404e',
  color: '#fff',
  cursor: active ? 'pointer' : 'not-allowed',
  opacity: active ? 1 : 0.55,
  fontSize: 12,
});

const bot = (seed: number): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty: 'easy',
  seed,
});

/**
 * Минимальный наблюдатель Phase 1: запускает случайных легальных ботов за
 * выбранных игроков, умеет ставить их на паузу и делать один шаг.
 */
const AgentObserverPanel = () => {
  const state = useGameStore();
  const [bot1, setBot1] = useState(true);
  const [bot2, setBot2] = useState(true);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(250);
  const [seed, setSeed] = useState(1);
  const [lastDecision, setLastDecision] = useState('');
  const runnerRef = useRef<AgentRunner | null>(null);

  useEffect(
    () => () => {
      runnerRef.current?.stop();
    },
    [],
  );

  const controllers = (): Record<'player1' | 'player2', ControllerConfig> => ({
    player1: bot1 ? bot(seed) : { kind: 'human' },
    player2: bot2 ? bot(seed + 1) : { kind: 'human' },
  });

  const createRunner = (): AgentRunner =>
    new AgentRunner({
      controllers: controllers(),
      intervalMs: speed,
      onDecision: decision => setLastDecision(decision.rationale),
      onStop: () => setRunning(false),
    });

  const startBots = () => {
    if (state.matchFinished) return;
    runnerRef.current?.stop();
    const runner = createRunner();
    runnerRef.current = runner;
    setRunning(true);
    runner.start();
  };

  const pauseBots = () => {
    runnerRef.current?.stop();
    setRunning(false);
  };

  const stepOnce = () => {
    if (state.matchFinished) return;
    runnerRef.current?.stop();
    const runner = createRunner();
    runnerRef.current = runner;
    const decision = runner.step();
    setRunning(false);
    if (decision) setLastDecision(decision.rationale);
  };

  if (state.units.length === 0) return null;
  const prompt = promptFor(state);
  const anyBot = bot1 || bot2;

  return (
    <div
      style={{
        position: 'fixed',
        top: 86,
        left: 20,
        zIndex: 950,
        width: 296,
        padding: 12,
        background: '#223244',
        border: '1px solid #55708a',
        borderRadius: 10,
        boxShadow: '0 12px 28px rgba(0, 0, 0, 0.45)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        fontSize: 13,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <b>Наблюдатель агентов</b>
        <span style={{ opacity: 0.7, fontSize: 11 }}>
          {running ? 'боты ходят' : 'пауза'}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={bot1}
            disabled={running}
            onChange={event => setBot1(event.target.checked)}
          />
          Игрок 1
        </label>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={bot2}
            disabled={running}
            onChange={event => setBot2(event.target.checked)}
          />
          Игрок 2
        </label>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          Сид
          <input
            type="number"
            value={seed}
            disabled={running}
            onChange={event => setSeed(Number(event.target.value) || 1)}
            style={{ width: 54, padding: '2px 4px' }}
          />
        </label>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={buttonStyle(anyBot && !running && !state.matchFinished)}
          disabled={!anyBot || running || state.matchFinished}
          onClick={startBots}
        >
          Запустить
        </button>
        <button
          type="button"
          style={buttonStyle(running)}
          disabled={!running}
          onClick={pauseBots}
        >
          Пауза
        </button>
        <button
          type="button"
          style={buttonStyle(anyBot && !state.matchFinished)}
          disabled={!anyBot || state.matchFinished}
          onClick={stepOnce}
        >
          Шаг
        </button>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center', marginLeft: 'auto' }}>
          Скорость
          <select
            value={speed}
            disabled={running}
            onChange={event => setSpeed(Number(event.target.value))}
            style={{ padding: '3px 4px' }}
          >
            <option value={50}>×5</option>
            <option value={250}>×1</option>
            <option value={750}>медленно</option>
          </select>
        </label>
      </div>

      {state.matchFinished ? (
        <div style={{ color: '#b8e0b8' }}>
          Партия завершена: {state.score?.player1 ?? '—'} : {state.score?.player2 ?? '—'}
        </div>
      ) : prompt ? (
        <div style={{ fontSize: 12, opacity: 0.9 }}>
          <div><b>{prompt.title}</b></div>
          <div style={{ opacity: 0.7 }}>
            {prompt.player === 'player1' ? 'Игрок 1' : 'Игрок 2'} · {prompt.kind}
          </div>
        </div>
      ) : null}

      {lastDecision && (
        <div style={{ fontSize: 11, opacity: 0.75, borderTop: '1px solid #3a4a5d', paddingTop: 6 }}>
          {lastDecision}
        </div>
      )}
    </div>
  );
};

export default AgentObserverPanel;
