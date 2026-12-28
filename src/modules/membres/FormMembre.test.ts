import { describe, expect, it } from 'vitest';
import { roleDonneAccesBureau } from './FormMembre';

describe('accès bureau suggéré selon le rôle', () => {
  it('présidente, secrétaire, trésorière : oui', () => {
    for (const r of ['Présidente', 'Secrétaire', 'Secrétaire générale', 'Trésorière', 'Trésorier', 'President']) expect(roleDonneAccesBureau(r)).toBe(true);
  });
  it('vice-présidente, commissaire, censeur : non', () => {
    for (const r of ['Vice-présidente', 'Commissaire aux comptes', 'Censeure', '']) expect(roleDonneAccesBureau(r)).toBe(false);
  });
});
