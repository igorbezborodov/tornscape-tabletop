import { useMemo, useState } from 'react';
import ArmyBuilder, {
  DEFAULT_FORMAT_POINTS,
  type RosterMap,
} from './ArmyBuilder';
import { useNetworkStore } from '../network/client';
import { createEmptySelection } from '../lib/rosterRules';
import { SCENARIO_LIST, SCENARIOS, type ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';

const HAZARD_LABEL: Record<string, string> = {
  none: 'Без Опасного Ландшафта',
  flame: 'Пламенная Земля',
  swamp: 'Губительная Топь',
  quicksand: 'Зыбучие Пески',
};

const playerLabel = (player: 'player1' | 'player2'): string =>
  player === 'player1' ? 'Игрок 1 (Синие)' : 'Игрок 2 (Красные)';

const NetworkLobby = () => {
  const {
    lobby,
    seat,
    error,
    lastActionError,
    urls,
    submitRoster,
    updateLobbyOptions,
    unready,
    kickPlayer,
    leaveGame,
  } = useNetworkStore();
  const [copied, setCopied] = useState(false);
  const seatId = seat;
  const sharedUrl = useMemo(() => {
    const external = urls.filter(url => !url.includes('127.0.0.1'));
    return external[0] ?? urls[0] ?? '';
  }, [urls]);
  const copyAddress = async () => {
    if (!sharedUrl) return;
    try {
      await navigator.clipboard.writeText(sharedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Буфер обмена может быть недоступен — адрес показан рядом.
    }
  };
  const ownReady = Boolean(seatId && lobby?.seats[seatId]?.ready);
  const opponent =
    seatId === 'player1' ? 'player2' : 'player1';
  const opponentView = lobby?.seats[opponent];
  const ownView = seatId && lobby ? lobby.seats[seatId] : null;
  const formatPoints = lobby?.formatPoints ?? DEFAULT_FORMAT_POINTS;
  const initialRosters = useMemo<RosterMap>(() => {
    const map: RosterMap = {
      player1: createEmptySelection(formatPoints),
      player2: createEmptySelection(formatPoints),
    };
    if (seatId && lobby?.ownRoster) {
      map[seatId] = lobby.ownRoster;
    }
    return map;
  }, [formatPoints, lobby, seatId]);

  if (!lobby || !seatId) {
    return (
      <div style={{ padding: 24, color: '#fff', background: '#0a1220', minHeight: '100vh' }}>
        <b>Сетевое лобби восстанавливается…</b>
        {error && <div style={{ color: '#ffb0b0', marginTop: 8 }}>{error}</div>}
        <button
          type="button"
          onClick={leaveGame}
          style={{ marginTop: 12, padding: '7px 12px', borderRadius: 6 }}
        >
          Выйти
        </button>
      </div>
    );
  }

  const scenario =
    SCENARIOS[lobby.scenario as keyof typeof SCENARIOS] ??
    SCENARIOS.meetingEngagement;

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#0a1220',
        color: '#fff',
        padding: '10px 14px 0',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          padding: '10px 14px',
          marginBottom: 12,
          borderRadius: 10,
          border: '1px solid #3d6a8a',
          background: 'rgba(18, 30, 43, 0.98)',
          boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
        }}
      >
        <b style={{ fontSize: 18 }}>Сетевое лобби</b>
        <span style={{ opacity: 0.8 }}>
          Вы — {ownView?.name ? `${ownView.name} · ` : ''}{playerLabel(seatId)}
        </span>
        <span style={{ opacity: 0.8 }}>
          {scenario.number}. {scenario.name} · {HAZARD_LABEL[lobby.hazard] ?? lobby.hazard} ·{' '}
          {lobby.formatPoints} очков
        </span>
        <span
          style={{
            padding: '3px 9px',
            borderRadius: 999,
            background: ownReady ? '#2f4a2f' : '#3a3421',
            border: '1px solid #55708a',
            fontSize: 12,
          }}
        >
          Ваш ростер: {ownReady ? 'готов' : 'собирается'}
        </span>
        <span
          style={{
            padding: '3px 9px',
            borderRadius: 999,
            background: opponentView?.ready ? '#2f4a2f' : '#3a3421',
            border: '1px solid #55708a',
            fontSize: 12,
          }}
        >
          {opponentView?.name ? `${opponentView.name} · ` : ''}{playerLabel(opponent)}:{' '}
          {opponentView?.ready
            ? `готов${opponentView.heroName ? ` · ${opponentView.heroName}` : ''}`
            : opponentView?.connected
              ? 'собирает ростер'
              : 'ожидается'}
        </span>
        {seatId === lobby.hostSeat &&
          opponentView?.connected &&
          !lobby.started && (
            <button
              type="button"
              onClick={() => kickPlayer(opponent)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: '1px solid #8a4a4a',
                background: '#4a2a2e',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              Исключить
            </button>
          )}
        <button
          type="button"
          onClick={leaveGame}
          style={{
            marginLeft: 'auto',
            padding: '6px 10px',
            borderRadius: 6,
            border: '1px solid #55708a',
            background: '#33506d',
            color: '#fff',
            cursor: 'pointer',
          }}
        >
          Выйти
        </button>
      </div>

      {seatId === lobby.hostSeat && sharedUrl && !lobby.started && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            marginBottom: 10,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid #2f465c',
            background: '#162534',
            fontSize: 13,
          }}
        >
          <span>
            Оппоненту: откройте{' '}
            <b style={{ fontFamily: 'monospace' }}>{sharedUrl}</b> и нажмите
            «Присоединиться». Код комнаты не нужен.
          </span>
          <button
            type="button"
            onClick={copyAddress}
            style={{
              padding: '5px 9px',
              borderRadius: 6,
              border: '1px solid #55708a',
              background: '#33506d',
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            {copied ? 'Скопировано' : 'Скопировать адрес'}
          </button>
        </div>
      )}

      {seatId === lobby.hostSeat && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            marginBottom: 10,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid #3a5068',
            background: '#162534',
          }}
        >
          <b style={{ fontSize: 13 }}>Настройки лобби:</b>
          <select
            value={lobby.scenario}
            disabled={ownReady || Boolean(opponentView?.ready)}
            onChange={event =>
              updateLobbyOptions({
                scenario: event.target.value as ScenarioId,
              })
            }
            style={{ padding: '5px 8px', borderRadius: 5 }}
          >
            {SCENARIO_LIST.map(item => (
              <option key={item.id} value={item.id}>
                {item.number}. {item.name}
              </option>
            ))}
          </select>
          <select
            value={lobby.hazard}
            disabled={ownReady || Boolean(opponentView?.ready)}
            onChange={event =>
              updateLobbyOptions({
                hazard: event.target.value as HazardTerrainChoice,
              })
            }
            style={{ padding: '5px 8px', borderRadius: 5 }}
          >
            {Object.entries(HAZARD_LABEL).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            value={lobby.formatPoints}
            disabled={ownReady || Boolean(opponentView?.ready)}
            onChange={event =>
              updateLobbyOptions({
                formatPoints: Number(event.target.value),
              })
            }
            style={{ padding: '5px 8px', borderRadius: 5 }}
          >
            {[100, 200, 300, 400].map(points => (
              <option key={points} value={points}>
                {points} очков
              </option>
            ))}
          </select>
          {(ownReady || opponentView?.ready) && (
            <span style={{ fontSize: 12, opacity: 0.7 }}>
              Изменения доступны после отмены готовности.
            </span>
          )}
        </div>
      )}

      {(error || lastActionError) && (
        <div style={{ color: '#ffb0b0', marginBottom: 10 }}>
          {error ?? lastActionError}
        </div>
      )}

      <div style={{ position: 'relative' }}>
        <ArmyBuilder
          key={`${lobby.scenario}:${lobby.hazard}:${formatPoints}`}
          onStart={() => undefined}
          initialRosters={initialRosters}
          initialScenario={lobby.scenario}
          initialHazard={lobby.hazard}
          singlePlayer={seatId}
          networkReady={ownReady}
          networkStarting={lobby.started}
          onNetworkReady={selection => submitRoster(selection)}
        />
        {ownReady && !lobby.started && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 60,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              paddingTop: 90,
              background: 'rgba(5, 9, 14, 0.55)',
            }}
          >
            <div
              style={{
                width: 'min(520px, calc(100vw - 28px))',
                padding: 14,
                borderRadius: 10,
                border: '1px solid #c9a227',
                background: 'rgba(34, 50, 68, 0.98)',
                textAlign: 'center',
                boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
                fontSize: 16,
              }}
            >
              Ростер отправлен. Ждём {playerLabel(opponent)}.
              {ownView && !opponentView?.connected
                ? ' Соперник ещё не подключился.'
                : ''}
              <button
                type="button"
                onClick={unready}
                style={{
                  display: 'block',
                  margin: '10px auto 0',
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid #55708a',
                  background: '#33506d',
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                Изменить ростер
              </button>
            </div>
          </div>
        )}
        {lobby.started && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 3000,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(5, 9, 14, 0.72)',
              fontSize: 20,
              fontWeight: 600,
            }}
          >
            Партия начинается…
          </div>
        )}
      </div>
    </div>
  );
};

export default NetworkLobby;
