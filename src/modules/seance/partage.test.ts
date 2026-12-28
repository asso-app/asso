import { describe, expect, it } from 'vitest';
import { lienWhatsApp, messageRecu, messageResume, numeroWhatsApp } from './partage';

describe('numéros WhatsApp', () => {
  it('ajoute l’indicatif du pays aux numéros locaux', () => {
    expect(numeroWhatsApp('670 11 22 33', 'Cameroun')).toBe('237670112233');
    expect(numeroWhatsApp('0670112233', 'Cameroun')).toBe('237670112233');
  });
  it('garde les numéros déjà internationaux', () => {
    expect(numeroWhatsApp('+237 6 70 11 22 33', 'Cameroun')).toBe('237670112233');
    expect(numeroWhatsApp('237670112233', 'Cameroun')).toBe('237670112233');
    expect(numeroWhatsApp('0033612345678', 'Cameroun')).toBe('33612345678');
    expect(numeroWhatsApp('+33 6 12 34 56 78', 'Cameroun')).toBe('33612345678');
  });
  it('refuse l’inutilisable et ne devine pas un pays inconnu', () => {
    expect(numeroWhatsApp('', 'Cameroun')).toBeNull();
    expect(numeroWhatsApp('12 34', 'Cameroun')).toBeNull();
    expect(numeroWhatsApp('670112233', 'Autre')).toBeNull();
    expect(numeroWhatsApp(null, 'Cameroun')).toBeNull();
  });
});

describe('messages WhatsApp', () => {
  it('le lien encode le message', () => {
    expect(lienWhatsApp('a b\nc', '237670112233')).toBe('https://wa.me/237670112233?text=a%20b%0Ac');
    expect(lienWhatsApp('x')).toBe('https://wa.me/?text=x');
  });
  it('le résumé collectif ne contient aucun nom de cotisante, seulement les totaux', () => {
    const t = messageResume({ association: 'Graines d’avenir', devise: 'FCFA', date: '2026-03-14', total: 150000, parCaisse: [{ nom: 'Cotisation', total: 100000 }, { nom: 'Secours', total: 50000 }, { nom: 'Vide', total: 0 }], remise: { nom: 'Julie', montant: 90000 }, prochaine: '11 avril chez Marie' });
    expect(t).toContain('Cotisation : 100');
    expect(t).not.toContain('Vide');
    expect(t).toContain('Remise à Julie');
    expect(t).toContain('Prochaine séance : 11 avril chez Marie');
    expect(t).toContain('samedi 14 mars 2026');
  });
  it('le reçu personnel détaille ses versements et son total', () => {
    const t = messageRecu({ association: 'Graines d’avenir', devise: 'FCFA', nom: 'Marie Ngo Bassa', date: '2026-03-14', details: [{ nom: 'Cotisation', montant: 5000 }, { nom: 'Secours', montant: 1000 }, { nom: 'Rien', montant: 0 }] });
    expect(t).toContain('Bonjour Marie');
    expect(t).toContain('Cotisation : 5');
    expect(t).not.toContain('Rien');
    expect(t).toMatch(/Total versé : 6.000.F/);
  });
});
