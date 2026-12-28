/** Petits outils de dates ISO (AAAA-MM-JJ), calculés en UTC pour éviter tout décalage d'heure d'été ou de fuseau. */
const JOUR = 86_400_000;
export const versIso = (d: Date) => d.toISOString().slice(0, 10);
export const depuisIso = (iso: string) => new Date(iso + 'T00:00:00Z');
export const ajouterJours = (iso: string, n: number) => versIso(new Date(depuisIso(iso).getTime() + n * JOUR));
export const joursEntre = (de: string, a: string) => Math.round((depuisIso(a).getTime() - depuisIso(de).getTime()) / JOUR);
/** Date d'aujourd'hui sur l'horloge de l'appareil (et non en UTC : à 23 h au Cameroun, il est déjà « demain » en UTC). */
export function aujourdHui(maintenant = new Date()): string {
  const m = (n: number) => String(n).padStart(2, '0');
  return `${maintenant.getFullYear()}-${m(maintenant.getMonth() + 1)}-${m(maintenant.getDate())}`;
}
export const joursDuMois = (annee: number, mois0: number) => new Date(Date.UTC(annee, mois0 + 1, 0)).getUTCDate();

const longue = (iso: string, o: Intl.DateTimeFormatOptions) => depuisIso(iso).toLocaleDateString('fr-FR', { timeZone: 'UTC', ...o });
export const dateLongue = (iso: string) => longue(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const dateComplete = (iso: string) => longue(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const moisAnnee = (iso: string) => longue(iso, { month: 'long', year: 'numeric' });
export const jourMois = (iso: string) => ({ jour: depuisIso(iso).getUTCDate(), mois: longue(iso, { month: 'short' }).replace('.', '') });
export const heureFr = (h: string) => `${Number(h.slice(0, 2))} h${h.slice(3) === '00' ? '' : ' ' + h.slice(3)}`;

/** « aujourd'hui », « demain », « dans 3 jours », « en retard de 2 jours ». */
export function quand(iso: string, auJour: string): string {
  const j = joursEntre(auJour, iso);
  if (j === 0) return "aujourd'hui";
  if (j === 1) return 'demain';
  if (j > 1) return `dans ${j} jours`;
  return `en retard de ${-j} jour${-j > 1 ? 's' : ''}`;
}
