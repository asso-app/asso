import { ajouterJours, dateLongue, heureFr, quand } from './dates';
import type { ItemAgenda } from './agenda';

/** Message de rappel d'un rendez-vous, à poster dans le groupe WhatsApp. */
export function messageRappel(association: string, i: Pick<ItemAgenda, 'titre' | 'date' | 'heure' | 'lieu' | 'detail'>, auJour: string): string {
  const l = [`*${association}* — rappel`, '', `${i.titre} : *${quand(i.date, auJour)}*, ${dateLongue(i.date)}${i.heure ? ` à ${heureFr(i.heure)}` : ''}${i.lieu ? `, ${i.lieu}` : ''}.`];
  if (i.detail && i.detail !== i.lieu && !i.detail.startsWith(i.lieu ?? '\u0000')) l.push(i.detail);
  l.push('', 'Merci de votre présence 🌱');
  return l.join('\n');
}

const echapper = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Plie une ligne iCalendar à 75 caractères (suite = espace en début de ligne). */
const plier = (l: string) => (l.length <= 75 ? l : l.slice(0, 75) + '\r\n' + (l.slice(75).match(/.{1,74}/g) ?? []).map((x) => ' ' + x).join('\r\n'));

/** Fichier agenda (.ics) lisible par Google Agenda, Apple Calendrier, Outlook : un événement par date. */
export function agendaIcs(items: ItemAgenda[], association: string, maintenant = new Date()): string {
  const horodatage = maintenant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const compact = (iso: string) => iso.replace(/-/g, '');
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Asso//Calendrier//FR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${echapper(association)}`];
  for (const i of items.filter((x) => !x.retard)) {
    lignes.push('BEGIN:VEVENT', `UID:${i.cle.replace(/[^A-Za-z0-9:_-]/g, '')}@asso`, `DTSTAMP:${horodatage}`);
    if (i.heure) {
      const debut = `${compact(i.date)}T${i.heure.replace(':', '')}00`;
      const h = Number(i.heure.slice(0, 2)) + 2; // durée par défaut : 2 h
      const finJour = h >= 24 ? compact(ajouterJours(i.date, 1)) : compact(i.date);
      lignes.push(`DTSTART:${debut}`, `DTEND:${finJour}T${String(h % 24).padStart(2, '0')}${i.heure.slice(3)}00`);
    } else lignes.push(`DTSTART;VALUE=DATE:${compact(i.date)}`, `DTEND;VALUE=DATE:${compact(ajouterJours(i.date, 1))}`);
    lignes.push(`SUMMARY:${echapper(i.titre)}`);
    if (i.lieu) lignes.push(`LOCATION:${echapper(i.lieu)}`);
    if (i.detail) lignes.push(`DESCRIPTION:${echapper(i.detail)}`);
    lignes.push('BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${echapper(i.titre)}`, 'END:VALARM', 'END:VEVENT');
  }
  lignes.push('END:VCALENDAR');
  return lignes.map(plier).join('\r\n') + '\r\n';
}
