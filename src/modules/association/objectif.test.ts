import { describe, expect, it } from 'vitest';
import { phraseObjectif, progressionObjectif } from './objectif';

const f = (n: number) => `${n} F`;

describe('objectif de caisse', () => {
  it('calcule le pourcentage sans arrondir à 100 avant l’objectif', () => {
    expect(progressionObjectif(200000, 500000, null)).toMatchObject({ pourcent: 40, reste: 300000, atteint: false, joursRestants: null, enRetard: false });
    expect(progressionObjectif(499999, 500000, null).pourcent).toBe(99);
    expect(progressionObjectif(0, 500000, null).pourcent).toBe(0);
  });
  it('objectif atteint ou dépassé', () => {
    expect(progressionObjectif(500000, 500000, null)).toMatchObject({ pourcent: 100, atteint: true, depasse: 0, reste: 0 });
    expect(progressionObjectif(520000, 500000, null)).toMatchObject({ pourcent: 100, atteint: true, depasse: 20000 });
  });
  it('un solde négatif ne donne pas un pourcentage négatif', () => {
    expect(progressionObjectif(-1000, 500000, null).pourcent).toBe(0);
  });
  it('compte les jours restants et signale le retard', () => {
    expect(progressionObjectif(1, 10, '2026-06-30', '2026-06-20')).toMatchObject({ joursRestants: 10, enRetard: false });
    expect(progressionObjectif(1, 10, '2026-06-30', '2026-07-02')).toMatchObject({ joursRestants: -2, enRetard: true });
    expect(progressionObjectif(10, 10, '2026-06-30', '2026-07-02').enRetard).toBe(false);
  });
  it('phrases lisibles', () => {
    expect(phraseObjectif(progressionObjectif(200000, 500000, '2026-06-30', '2026-03-02'), 500000, '2026-06-30', f)).toBe('40 % · il manque 300000 F sur 500000 F · avant le 30 juin 2026 (dans 120 jours)');
    expect(phraseObjectif(progressionObjectif(600000, 500000, null), 500000, null, f)).toContain('atteint 🎉 (dépassé de 100000 F)');
    expect(phraseObjectif(progressionObjectif(1, 10, '2026-06-01', '2026-06-05'), 10, '2026-06-01', f)).toContain('date dépassée');
  });
});
