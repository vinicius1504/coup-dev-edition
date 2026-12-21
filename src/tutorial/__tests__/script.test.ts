import { describe, expect, it } from 'vitest';
import { currentActor, reduce, toView } from '@/engine';
import { TUTORIAL_STEPS, createTutorialGame, sameCommand, stepText } from '../script';

describe('tutorial', () => {
  it('o roteiro roda inteiro na engine real e termina com vitória do jogador', () => {
    let s = createTutorialGame('você');
    const total = () => s.deck.length + s.players.reduce((n, p) => n + p.influences.length, 0);
    expect(total()).toBe(16);
    for (const [i, step] of TUTORIAL_STEPS.entries()) {
      expect(stepText(step, toView(s, 'p0')).length, `passo ${i} sem texto`).toBeGreaterThanOrEqual(step.kind === 'bot' && !step.text ? 0 : 1);
      if (step.kind === 'info') continue;
      expect(currentActor(s), `passo ${i}`).toBe(step.cmd.playerId);
      const r = reduce(s, step.cmd);
      if (!r.ok) throw new Error(`passo ${i}: ${r.message}`);
      s = r.state;
      expect(total()).toBe(16);
    }
    expect(s.phase).toEqual({ kind: 'gameOver', winner: 'p0' });
    expect(TUTORIAL_STEPS.at(-1)).toMatchObject({ kind: 'info', final: true });
  });

  it('compara comandos ignorando campos opcionais', () => {
    expect(sameCommand({ type: 'ACTION', playerId: 'p0', action: 'commit' }, { type: 'ACTION', playerId: 'p0', action: 'commit', viaPrompt: false } as never)).toBe(true);
    expect(sameCommand({ type: 'ACTION', playerId: 'p0', action: 'commit' }, { type: 'ACTION', playerId: 'p0', action: 'commit', viaPrompt: true })).toBe(false);
  });
});
