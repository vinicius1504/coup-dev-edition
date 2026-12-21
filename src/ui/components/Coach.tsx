import type { GameView } from '@/engine/types';
import { TUTORIAL_STEPS, stepText } from '@/tutorial/script';

interface Props {
  view: GameView;
  /** Índice do passo atual. */
  step: number;
  onNext: () => void;
  onPlay: () => void;
  onQuit: () => void;
  /** Dentro do modal de resposta: mais compacto. */
  compact?: boolean;
  /** Aviso quando o jogador clica fora do roteiro. */
  error?: string | null;
}

/** Último passo com texto até `step` (passos do bot sem texto mantêm a dica anterior). */
function shown(step: number) {
  for (let i = step; i >= 0; i--) if (TUTORIAL_STEPS[i]?.text) return i;
  return 0;
}

const TOTAL = TUTORIAL_STEPS.filter((s) => s.text).length;

export function Coach({ view, step, onNext, onPlay, onQuit, compact, error }: Props) {
  const cur = TUTORIAL_STEPS[step];
  const idx = shown(step);
  const s = TUTORIAL_STEPS[idx]!;
  const n = TUTORIAL_STEPS.slice(0, idx + 1).filter((x) => x.text).length;
  const waiting = cur?.kind === 'bot';
  const final = cur?.kind === 'info' && cur.final;
  return (
    <section className={`coach ${compact ? 'coach-compact' : ''}`} aria-live="polite" aria-label="Tutorial">
      <header className="coach-head">
        <span className="coach-tag">tutorial</span>
        <span className="coach-step">
          {n}/{TOTAL}
        </span>
        {!final && (
          <button type="button" className="coach-quit" onClick={onQuit}>
            sair
          </button>
        )}
      </header>
      {s.title && <p className="coach-title">{s.title}</p>}
      <p className="coach-text">{stepText(s, view)}</p>
      {error && (
        <p className="coach-error" role="alert">
          ! {error}
        </p>
      )}
      <div className="coach-foot">
        {final ? (
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={onPlay}>
              ▶ jogar uma partida
            </button>
            <button type="button" className="btn" onClick={onQuit}>
              menu
            </button>
          </div>
        ) : cur?.kind === 'info' ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onNext} autoFocus>
            próximo ›
          </button>
        ) : waiting ? (
          <span className="thinking">mentor.bot pensando</span>
        ) : (
          <span className="coach-do">› sua vez: siga o destaque</span>
        )}
      </div>
    </section>
  );
}
