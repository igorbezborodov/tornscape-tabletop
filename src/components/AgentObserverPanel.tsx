import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AgentRunner } from '../agent/runner';
import { promptFor } from '../agent/prompts';
import { useAgentConfigStore } from '../agent/configStore';
import { useGameStore } from '../store/gameStore';
import { fetchAgentPriors } from '../lib/api';
import type { AgentPriors } from '../lib/agentPriors';
import { IS_NETWORK_BUILD } from '../network/build';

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

/**
 * Минимальный наблюдатель Phase 1: запускает ботов, выбранных на экране
 * сборки, умеет ставить их на паузу и делать один шаг.
 */
const AgentObserverPanel = () => {
  const state = useGameStore();
  const controllers = useAgentConfigStore(state => state.controllers);
  const [running, setRunning] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const [speed, setSpeed] = useState(250);
  const [lastDecision, setLastDecision] = useState('');
  const [priors, setPriors] = useState<AgentPriors | undefined>(undefined);
  const [priorsReady, setPriorsReady] = useState(false);
  const runnerRef = useRef<AgentRunner | null>(null);
  const startRef = useRef<() => void>(() => {});
  const autoStartedRef = useRef(false);

  useEffect(
    () => () => {
      runnerRef.current?.stop();
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    fetchAgentPriors()
      .then(value => {
        if (!cancelled) setPriors(value);
      })
      .catch(() => {
        // API может быть не запущен: играем без приоров.
      })
      .finally(() => {
        if (!cancelled) setPriorsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const createRunner = (): AgentRunner =>
    new AgentRunner({
      controllers: useAgentConfigStore.getState().controllers,
      intervalMs: speed,
      priors,
      onDecision: decision => setLastDecision(decision.rationale),
      onStop: () => setRunning(false),
    });

  const startBots = () => {
    if (IS_NETWORK_BUILD) return;
    if (useGameStore.getState().matchFinished) return;
    runnerRef.current?.stop();
    const runner = createRunner();
    runnerRef.current = runner;
    setRunning(true);
    runner.start();
  };

  useEffect(() => {
    startRef.current = startBots;
  });

  useEffect(() => {
    if (IS_NETWORK_BUILD) return;
    if (!priorsReady || autoStartedRef.current) return;
    autoStartedRef.current = true;
    const timer = setTimeout(() => {
      const current = useAgentConfigStore.getState().controllers;
      if (current.player1.kind !== 'bot' && current.player2.kind !== 'bot') {
        return;
      }
      if (
        useGameStore.getState().units.length > 0 &&
        !useGameStore.getState().matchFinished
      ) {
        startRef.current();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [priorsReady]);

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

  if (IS_NETWORK_BUILD) return null;
  if (state.units.length === 0) return null;
  const anyBot =
    controllers.player1.kind === 'bot' || controllers.player2.kind === 'bot';
  if (!anyBot) return null;

  const prompt = promptFor(state);
  const waitingHuman = Boolean(
    prompt && controllers[prompt.player].kind === 'human',
  );
  const botNames = (['player1', 'player2'] as const)
    .filter(player => controllers[player].kind === 'bot')
    .map(player => (player === 'player1' ? 'Игрок 1' : 'Игрок 2'))
    .join(', ');
  const status = running
    ? waitingHuman
      ? 'ждём человека'
      : 'боты ходят'
    : 'пауза';

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        title="Развернуть наблюдателя агентов"
        style={{
          position: 'fixed',
          top: 86,
          left: 20,
          zIndex: 950,
          padding: '6px 12px',
          borderRadius: 999,
          border: '1px solid #55708a',
          background: '#223244',
          color: '#fff',
          cursor: 'pointer',
          fontSize: 12,
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
        }}
      >
        ▶ Наблюдатель · {status}
      </button>
    );
  }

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
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <b>Наблюдатель агентов</b>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ opacity: 0.7, fontSize: 11 }}>{status}</span>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Свернуть наблюдателя"
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              border: '1px solid #55708a',
              background: '#1a2634',
              color: '#fff',
              cursor: 'pointer',
              lineHeight: 1,
            }}
          >
            —
          </button>
        </div>
      </div>
      <div style={{ fontSize: 12, opacity: 0.75 }}>
        Боты: {botNames}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={buttonStyle(!running && !state.matchFinished)}
          disabled={running || state.matchFinished}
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
          style={buttonStyle(!state.matchFinished)}
          disabled={state.matchFinished}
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
