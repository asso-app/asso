export interface Progression { pourcent: number; reste: number; depasse: number; atteint: boolean; joursRestants: number | null; enRetard: boolean }

const JOUR = 86_400_000;

/** Avancement vers l'objectif d'une caisse. Le pourcentage ne marque 100 que lorsque l'objectif est réellement atteint. */
export function progressionObjectif(solde: number, objectif: number, dateLimite: string | null, auJour = new Date().toISOString().slice(0, 10)): Progression {
  const atteint = solde >= objectif;
  const joursRestants = dateLimite ? Math.round((Date.parse(dateLimite) - Date.parse(auJour)) / JOUR) : null;
  return {
    pourcent: atteint ? 100 : Math.max(0, Math.min(99, Math.floor((solde / objectif) * 100))),
    reste: Math.max(0, objectif - solde), depasse: Math.max(0, solde - objectif), atteint,
    joursRestants, enRetard: !atteint && joursRestants !== null && joursRestants < 0,
  };
}

/** Phrase lisible : « 40 % · il manque 300 000 F · avant le 30 juin (dans 120 jours) ». */
export function phraseObjectif(p: Progression, objectif: number, dateLimite: string | null, f: (n: number) => string): string {
  if (p.atteint) return p.depasse > 0 ? `Objectif de ${f(objectif)} atteint 🎉 (dépassé de ${f(p.depasse)})` : `Objectif de ${f(objectif)} atteint 🎉`;
  const date = dateLimite ? new Date(dateLimite + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  let fin = '';
  if (date && p.joursRestants !== null) {
    fin = p.joursRestants < 0 ? ` · date dépassée (${date})`
      : p.joursRestants === 0 ? ` · à atteindre aujourd'hui`
      : ` · avant le ${date} (dans ${p.joursRestants} jour${p.joursRestants > 1 ? 's' : ''})`;
  }
  return `${p.pourcent} % · il manque ${f(p.reste)} sur ${f(objectif)}${fin}`;
}
