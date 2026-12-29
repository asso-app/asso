import { describe, expect, it } from 'vitest';
import { messageInscription, verifierInscription } from './inscription';

describe('création de compte', () => {
  it('accepte une adresse correcte et deux mots de passe identiques', () => {
    expect(verifierInscription('anne@exemple.org', 'motdepasse1', 'motdepasse1')).toBeNull();
  });
  it('refuse une adresse mal écrite, un mot de passe court ou différent', () => {
    expect(verifierInscription('anne', 'motdepasse1', 'motdepasse1')).toMatch(/e-mail/);
    expect(verifierInscription('anne@exemple.org', 'court', 'court')).toMatch(/8 caractères/);
    expect(verifierInscription('anne@exemple.org', 'motdepasse1', 'motdepasse2')).toMatch(/identiques/);
  });
  it('traduit les erreurs du serveur', () => {
    expect(messageInscription(422, 'user_already_exists')).toMatch(/déjà un compte/);
    expect(messageInscription(429, undefined)).toMatch(/Trop de demandes/);
    expect(messageInscription(undefined, 'weak_password')).toMatch(/trop simple/);
    expect(messageInscription(500, undefined)).toMatch(/connexion/);
  });
});
