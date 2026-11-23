import { useEffect, useState, type CSSProperties } from 'react';
import {
  fetchNetworkInfo,
  savedSessionInfo,
  useNetworkStore,
  type SavedSessionInfo,
} from '../network/client';
import type { PlayerId } from '../types/game';
import type { ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';
import { SCENARIO_LIST } from '../lib/scenarios';

const HAZARD_OPTIONS: Array<{
  id: HazardTerrainChoice;
  label: string;
}> = [
  { id: 'none', label: 'Без Опасного Ландшафта' },
  { id: 'flame', label: 'Пламенная Земля' },
  { id: 'swamp', label: 'Губительная Топь' },
  { id: 'quicksand', label: 'Зыбучие Пески' },
];

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 12,
  right: 16,
  zIndex: 2100,
  width: 330,
  maxWidth: 'calc(100vw - 32px)',
  padding: 14,
  borderRadius: 12,
  border: '1px solid #3d6a8a',
  background: 'rgba(18, 30, 43, 0.98)',
  color: '#fff',
  boxShadow: '0 18px 50px rgba(0,0,0,0.5)',
  fontSize: 13,
};

const inputStyle: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  padding: '7px 8px',
  marginBottom: 6,
  borderRadius: 6,
  border: '1px solid #3a5068',
  background: '#19293a',
  color: '#fff',
  fontSize: 13,
};

const buttonStyle = (primary = false): CSSProperties => ({
  padding: '7px 10px',
  borderRadius: 6,
  border: primary ? '1px solid #c9a227' : '1px solid #55708a',
  background: primary ? '#4a3f1f' : '#33506d',
  color: '#fff',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: primary ? 600 : 400,
});

const infoStyle: CSSProperties = {
  marginTop: 8,
  padding: 8,
  borderRadius: 6,
  background: '#162534',
  border: '1px solid #2f465c',
  fontFamily: 'monospace',
  fontSize: 12,
  wordBreak: 'break-all',
  userSelect: 'all',
};

const NetworkPanel = () => {
  const {
    status,
    role,
    seat,
    roomCode,
    serverUrl,
    error,
    lastActionError,
    peers,
    urls,
    createLobby,
    joinGame,
    restoreSession,
    leaveGame,
    clearError,
  } = useNetworkStore();
  const [address, setAddress] = useState('');
  const [code, setCode] = useState(
    () =>
      new URLSearchParams(window.location.search)
        .get('room')
        ?.toUpperCase() ?? '',
  );
  const [scenario, setScenario] = useState<ScenarioId>('meetingEngagement');
  const [hazard, setHazard] = useState<HazardTerrainChoice>('none');
  const [formatPoints, setFormatPoints] = useState(200);
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [info, setInfo] = useState<{
    hosted: boolean;
    roomCode: string;
    urls: string[];
    seats: Record<PlayerId, boolean>;
    rooms?: string[];
  } | null>(null);
  const [saved] = useState<SavedSessionInfo | null>(() =>
    savedSessionInfo(),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const value = await fetchNetworkInfo();
      if (!cancelled) setInfo(value);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!lastActionError) return;
    const timer = setTimeout(() => clearError(), 6000);
    return () => clearTimeout(timer);
  }, [lastActionError, clearError]);

  const shownCode = roomCode || info?.roomCode || '';
  const shownUrls = urls.length > 0 ? urls : info?.urls ?? [];
  const guestUrls = shownUrls.filter(url => !url.includes('127.0.0.1'));

  const copyInvite = async () => {
    const base = guestUrls[0] ?? 'http://127.0.0.1:3417';
    const invite = `${base.replace(/\/+$/, '')}/?room=${shownCode || ''}`;
    const text = [
      `Tornscape: ${invite}`,
      `код комнаты: ${shownCode || '—'}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Буфер обмена может быть недоступен — текст показан рядом.
    }
  };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        title="Открыть сетевую панель"
        style={{
          ...buttonStyle(),
          position: 'fixed',
          top: 12,
          right: 16,
          zIndex: 2100,
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        Сеть
        {status === 'joined' && roomCode
          ? ` · ${roomCode} · ${seat === 'player1' ? 'И1' : 'И2'}`
          : ''}
      </button>
    );
  }

  return (
    <div style={panelStyle}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <b style={{ fontSize: 16 }}>Сетевая игра</b>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          style={{ ...buttonStyle(), padding: '3px 8px' }}
        >
          Свернуть
        </button>
      </div>

      {status === 'idle' && (
        <>
          <div style={{ opacity: 0.8, marginBottom: 8 }}>
            Хост создаёт лобби, каждый игрок собирает свой ростер, затем
            оба нажимают «Готов». Гость открывает адрес хоста и вводит код.
          </div>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Хост</div>
          <select
            value={scenario}
            onChange={event => setScenario(event.target.value as ScenarioId)}
            style={inputStyle}
          >
            {SCENARIO_LIST.map(item => (
              <option key={item.id} value={item.id}>
                {item.number}. {item.name}
              </option>
            ))}
          </select>
          <select
            value={hazard}
            onChange={event =>
              setHazard(event.target.value as HazardTerrainChoice)
            }
            style={inputStyle}
          >
            {HAZARD_OPTIONS.map(item => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            value={formatPoints}
            onChange={event => setFormatPoints(Number(event.target.value))}
            style={inputStyle}
          >
            {[100, 200, 300, 400].map(points => (
              <option key={points} value={points}>
                {points} очков
              </option>
            ))}
          </select>
          <input
            style={inputStyle}
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="ваше имя (необязательно)"
            autoComplete="off"
          />
          <input
            style={inputStyle}
            type="password"
            value={password}
            onChange={event => setPassword(event.target.value)}
            placeholder="пароль сервера (если задан)"
            autoComplete="off"
          />
          <button
            type="button"
            onClick={() =>
              createLobby({
                scenario,
                hazard,
                formatPoints,
                password: password || undefined,
                name: name.trim() || undefined,
              })
            }
            style={{
              ...buttonStyle(true),
              width: '100%',
            }}
          >
            Создать комнату
          </button>
          <div style={{ opacity: 0.6, margin: '6px 0 10px', fontSize: 11 }}>
            Ростеры собираются уже внутри комнаты.
          </div>

          {saved && (
            <button
              type="button"
              onClick={() => restoreSession()}
              style={{
                ...buttonStyle(),
                width: '100%',
                marginTop: 8,
                borderColor: '#c9a227',
              }}
            >
              Вернуться в комнату {saved.roomCode} (
              {saved.role === 'host' ? 'хост' : 'гость'})
            </button>
          )}

          <div style={{ height: 10 }} />

          <div style={{ borderTop: '1px solid #2f465c', paddingTop: 10 }}>
            <b>Присоединиться</b>
            <input
              style={inputStyle}
              value={address}
              onChange={event => setAddress(event.target.value)}
              placeholder="IP хоста (пусто — этот сервер)"
              autoComplete="off"
            />
            <input
              style={inputStyle}
              value={code}
              onChange={event => setCode(event.target.value.toUpperCase())}
              placeholder="код комнаты"
              autoComplete="off"
              maxLength={8}
            />
            <input
              style={inputStyle}
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="пароль сервера (если задан)"
              autoComplete="off"
            />
            <input
              style={inputStyle}
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="ваше имя (необязательно)"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() =>
                joinGame(
                  address,
                  code,
                  password || undefined,
                  name.trim() || undefined,
                )
              }
              style={{ ...buttonStyle(), width: '100%' }}
            >
              Войти в комнату
            </button>
          </div>

          {(info?.rooms?.length ?? 0) > 0 && (
            <div style={{ marginTop: 8, fontSize: 12, opacity: 0.85 }}>
              Комнаты на сервере:{' '}
              {info!.rooms!.map(room => (
                <button
                  key={room}
                  type="button"
                  onClick={() => setCode(room)}
                  style={{
                    margin: 2,
                    padding: '2px 7px',
                    borderRadius: 999,
                    border: '1px solid #55708a',
                    background: '#33506d',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  {room}
                </button>
              ))}
            </div>
          )}
          {guestUrls.length > 0 && (
            <div style={infoStyle}>
              Гостю: {guestUrls[0]}
              {shownCode ? (
                <div>
                  код: {shownCode}
                  <div>
                    ссылка:{' '}
                    {`${guestUrls[0].replace(/\/+$/, '')}/?room=${shownCode}`}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {status === 'connecting' && (
        <div>
          <b>Подключение…</b>
          <div style={{ opacity: 0.75, marginTop: 6 }}>
            {role === 'host' ? 'Загружаем партию на сервер.' : 'Ищем комнату.'}
          </div>
          {error && (
            <div style={{ color: '#e0a0a0', marginTop: 8 }}>{error}</div>
          )}
          <button
            type="button"
            onClick={leaveGame}
            style={{ ...buttonStyle(), marginTop: 10 }}
          >
            Отменить
          </button>
        </div>
      )}

      {status === 'joined' && (
        <div>
          <div style={{ marginBottom: 6 }}>
            Комната <b>{roomCode}</b> · вы за{' '}
            <b>{seat === 'player1' ? 'Игрока 1 (Синие)' : 'Игрока 2 (Красные)'}</b>
          </div>
          <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>
            Соперник:{' '}
            {peers[seat === 'player1' ? 'player2' : 'player1']
              ? 'подключён'
              : 'ожидается'}
            . Панель можно свернуть, чтобы освободить управление полем.
          </div>
          {guestUrls.length > 0 && (
            <div style={infoStyle}>
              Гостю: {guestUrls[0]}
              <div>код: {roomCode}</div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button type="button" onClick={copyInvite} style={buttonStyle()}>
              {copied ? 'Скопировано' : 'Скопировать приглашение'}
            </button>
            <button type="button" onClick={leaveGame} style={buttonStyle()}>
              Выйти
            </button>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div>
          <div style={{ color: '#ffb3a7', marginBottom: 8 }}>
            {error ?? 'Не удалось подключиться.'}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                clearError();
                useNetworkStore.setState({ status: 'idle' });
              }}
              style={buttonStyle()}
            >
              Закрыть сообщение
            </button>
            {saved && (
              <button
                type="button"
                onClick={() => restoreSession()}
                style={buttonStyle(true)}
              >
                Повторить
              </button>
            )}
          </div>
        </div>
      )}

      {lastActionError && (
        <div style={{ marginTop: 8, color: '#ffcc99', fontSize: 12 }}>
          {lastActionError}
        </div>
      )}

      {status !== 'joined' && (
        <div style={{ marginTop: 8, opacity: 0.55, fontSize: 11 }}>
          {serverUrl || 'Сервер: этот адрес'}
        </div>
      )}
    </div>
  );
};

export default NetworkPanel;
