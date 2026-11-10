import { useMemo } from 'react';
import type { BattleJournal } from '../lib/battleJournal';
import {
  battleReviewToJson,
  battleReviewToMarkdown,
  buildBattleReview,
} from '../lib/battleReview';

type BattleReviewPanelProps = {
  journal: BattleJournal;
  onClose: () => void;
};

const downloadText = (text: string, filename: string, mime: string) => {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const BattleReviewPanel = ({ journal, onClose }: BattleReviewPanelProps) => {
  const review = useMemo(() => buildBattleReview(journal), [journal]);
  const stamp = new Date(review.startedAt)
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, '-');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(5, 9, 14, 0.72)',
        padding: 20,
      }}
    >
      <div
        style={{
          width: 'min(900px, 100%)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#223244',
          border: '1px solid #55708a',
          borderRadius: 12,
          boxShadow: '0 18px 50px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: 16,
            borderBottom: '1px solid #3a5068',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 21 }}>Пост-игровой разбор</h2>
            <div style={{ fontSize: 12, opacity: 0.7 }}>
              {review.scenario} · счёт {review.score.player1}:{review.score.player2}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() =>
                downloadText(
                  battleReviewToMarkdown(review),
                  `Tornscape_review_${stamp}.md`,
                  'text/markdown;charset=utf-8',
                )
              }
              style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #55708a', background: '#33506d', color: '#fff', cursor: 'pointer' }}
            >
              Скачать Markdown
            </button>
            <button
              type="button"
              onClick={() =>
                downloadText(
                  battleReviewToJson(review),
                  `Tornscape_review_${stamp}.json`,
                  'application/json;charset=utf-8',
                )
              }
              style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #55708a', background: '#33506d', color: '#fff', cursor: 'pointer' }}
            >
              Скачать JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть разбор"
              style={{ width: 34, height: 34, borderRadius: 6, border: 'none', background: '#3a4a5d', color: '#fff', fontSize: 18, cursor: 'pointer' }}
            >
              ×
            </button>
          </div>
        </div>

        <div style={{ overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#1a2634' }}>
              Решений агента: {review.decisionCount}
            </span>
            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#1a2634' }}>
              Карт Богов: {review.godCardsPlayed}
            </span>
            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#1a2634' }}>
              Длительность: {Math.max(1, Math.round(review.durationMs / 60_000))} мин
            </span>
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Итоги</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              {review.summary.map(line => (
                <div key={line}>• {line}</div>
              ))}
            </div>
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Победные очки</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              {review.vpAwards.length === 0 && (
                <div style={{ opacity: 0.6 }}>Нет данных о начислении ПО.</div>
              )}
              {review.vpAwards.map((award, index) => (
                <div
                  key={`${award.player}-${award.turn}-${index}`}
                  style={{ padding: 8, borderRadius: 6, background: '#1a2634' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      flexWrap: 'wrap',
                    }}
                  >
                    <b>
                      {award.player === 'player2' ? 'Игрок 2' : 'Игрок 1'}
                      {award.kind === 'final' ? ' · итог' : ''}
                    </b>
                    <span style={{ opacity: 0.65, fontSize: 12 }}>
                      Ход {award.turn} · {award.phase}
                    </span>
                    <b style={{ color: '#f0d9a0' }}>
                      {award.amount > 0 ? `+${award.amount}` : award.amount} ПО
                    </b>
                  </div>
                  <div style={{ opacity: 0.85, marginTop: 2 }}>{award.label}</div>
                  {award.parts.length > 0 && (
                    <div style={{ marginTop: 5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {award.parts.map((part, partIndex) => (
                        <div
                          key={`${part.label}-${partIndex}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 8,
                            fontSize: 12,
                          }}
                        >
                          <span style={{ opacity: 0.85 }}>
                            · {part.label}
                            {part.alreadyAwarded ? ' (учтено по ходам)' : ''}
                          </span>
                          <span style={{ color: part.points < 0 ? '#f0a0a0' : '#dbeafe' }}>
                            {part.points > 0 ? `+${part.points}` : part.points}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Миниатюры</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', opacity: 0.7 }}>
                    <th style={{ padding: 5 }}>Миниатюра</th>
                    <th style={{ padding: 5 }}>Игрок</th>
                    <th style={{ padding: 5 }}>Урон</th>
                    <th style={{ padding: 5 }}>Получено</th>
                    <th style={{ padding: 5 }}>Убийства</th>
                    <th style={{ padding: 5 }}>Судьба</th>
                  </tr>
                </thead>
                <tbody>
                  {review.units.map(unit => (
                    <tr key={unit.id} style={{ borderTop: '1px solid #3a5068' }}>
                      <td style={{ padding: 5 }}>
                        {unit.name}
                        {unit.isLeader ? ' · Лидер' : ''}
                      </td>
                      <td style={{ padding: 5 }}>
                        {unit.player === 'player2' ? 'Игрок 2' : 'Игрок 1'}
                      </td>
                      <td style={{ padding: 5 }}>{unit.damageDealt}</td>
                      <td style={{ padding: 5 }}>{unit.damageTaken}</td>
                      <td style={{ padding: 5 }}>{unit.kills}</td>
                      <td style={{ padding: 5 }}>{unit.died ? 'погиб' : 'выжил'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Ключевые моменты</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
              {review.moments.length === 0 && (
                <div style={{ opacity: 0.6 }}>Ключевых событий не зафиксировано.</div>
              )}
              {review.moments.map((moment, index) => (
                <div
                  key={`${moment.turn}-${moment.phase}-${index}`}
                  style={{ padding: 7, borderRadius: 6, background: '#1a2634' }}
                >
                  <span style={{ opacity: 0.65 }}>
                    Ход {moment.turn} · {moment.phase}:{' '}
                  </span>
                  {moment.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BattleReviewPanel;
