'use client';

import { useEffect, useRef, useState } from 'react';
import type { GameView, PlayerId } from '@/engine/types';
import type { EventBatch } from '../hooks/useGame';
import type { TableScene } from '../table3d/scene';
import { Table } from './Table';

interface Props {
  view: GameView;
  thinking: PlayerId | null;
  bubbles: Record<PlayerId, { text: string; key: number } | undefined>;
  shaking: Record<PlayerId, number | undefined>;
  targets: PlayerId[];
  onTarget: (id: PlayerId) => void;
  batch: EventBatch;
}

/** Mesa em voxel 3D. Carrega o Three.js sob demanda e volta para a mesa 2D se o WebGL falhar. */
export function Table3D(props: Props) {
  const { view, thinking, bubbles, targets, onTarget, batch } = props;
  const [mode, setMode] = useState<'loading' | '3d' | 'flat'>('loading');
  const host = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const scene = useRef<TableScene | null>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const latest = useRef({ view, thinking, targets });
  latest.current = { view, thinking, targets };
  const pick = useRef(onTarget);
  pick.current = onTarget;

  useEffect(() => {
    let dead = false;
    import('../table3d/scene')
      .then(({ mountTable }) => {
        if (dead || !cv.current || !host.current) return;
        const s = mountTable(cv.current, host.current, {
          onPick: (id) => pick.current(id),
          reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        });
        scene.current = s;
        for (const [k, el] of els.current) s.setAnchor(k, el);
        s.update(latest.current);
        setMode('3d');
      })
      .catch(() => !dead && setMode('flat'));
    return () => {
      dead = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.update({ view, thinking, targets });
  }, [view, thinking, targets, mode]);

  useEffect(() => {
    if (batch.events.length) scene.current?.events(batch.events);
  }, [batch]);

  if (mode === 'flat') return <Table {...props} />;

  const anchor = (k: string) => (el: HTMLElement | null) => {
    if (el) els.current.set(k, el);
    else els.current.delete(k);
    scene.current?.setAnchor(k, el);
  };

  const pa = view.phase.kind === 'gameOver' ? null : view.pending;
  const badge = (id: PlayerId): string | null => {
    if (!pa) return null;
    if (pa.block?.blocker === id) return 'bloqueia';
    if (pa.target === id) return 'alvo';
    if (pa.actor === id && (pa.target || pa.block)) return 'ação';
    return null;
  };
  const responding = 'pending' in view.phase ? view.phase.pending[0] : 'playerId' in view.phase ? view.phase.playerId : null;

  return (
    <div className="t3d" ref={host}>
      <canvas ref={cv} className="t3d-canvas" aria-label="Mesa em 3D" />
      {mode === 'loading' && <p className="t3d-loading">montando a mesa...</p>}
      <div className="t3d-overlay">
        <span className="t3d-anchor" ref={anchor('treasury')} data-anchor="treasury" aria-label="Tesouro de tokens">
          <span className="t3d-chip">tesouro ∞</span>
        </span>
        <span className="t3d-anchor t3d-hand" ref={anchor('hand')} data-tut-key="hand" aria-hidden />
        <span className="t3d-deck">baralho ×{view.deckCount}</span>
        {view.players.map((p) => {
          const isMe = p.id === view.viewer;
          const active = view.activePlayer === p.id && view.phase.kind !== 'gameOver';
          const targetable = targets.includes(p.id);
          const tag = badge(p.id);
          const bubble = bubbles[p.id];
          const cls = [
            't3d-label',
            isMe ? 'is-me' : '',
            active ? 'is-active' : '',
            p.eliminated ? 'is-out' : '',
            targetable ? 'is-target' : '',
            responding === p.id && !active ? 'is-responding' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const body = (
            <>
              {bubble && (
                <span className="bubble" key={bubble.key}>
                  {bubble.text}
                </span>
              )}
              <span className="t3d-name">
                {active ? '▶ ' : ''}
                {p.name}
                {isMe && p.name.toLowerCase() !== 'você' ? ' (você)' : ''}
              </span>
              <span className="seat-tokens" data-anchor={p.id} data-tut-key={isMe ? 'my-tokens' : undefined} aria-label={`${p.tokens} tokens`}>
                <span className="coin" />
                {p.tokens}
              </span>
              {tag && <span className={`seat-badge badge-${tag === 'alvo' ? 'target' : tag === 'bloqueia' ? 'block' : 'actor'}`}>{tag}</span>}
              {(p.eliminated || thinking === p.id || targetable) && (
                <span className="t3d-status">{p.eliminated ? 'eliminado' : targetable ? 'mirar' : <span className="thinking">pensando</span>}</span>
              )}
            </>
          );
          return (
            <span className="t3d-anchor" ref={anchor(p.id)} key={p.id}>
              {targetable ? (
                <button type="button" className={cls} data-tut-key={`target-${p.id}`} onClick={() => onTarget(p.id)}>
                  {body}
                </button>
              ) : (
                <span className={cls} data-tut-key={`seat-${p.id}`}>
                  {body}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
