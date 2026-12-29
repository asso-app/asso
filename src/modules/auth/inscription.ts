/** Contrôles faits avant d'envoyer la création de compte (le serveur refait les siens). */
export function verifierInscription(email: string, mdp: string, mdp2: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return "Cette adresse e-mail ne semble pas correcte.";
  if (mdp.length < 8) return '8 caractères minimum pour le mot de passe.';
  if (mdp !== mdp2) return 'Les deux mots de passe ne sont pas identiques.';
  return null;
}

/** Message lisible pour une erreur renvoyée par la création de compte. */
export function messageInscription(statut: number | undefined, code: string | undefined): string {
  if (code === 'user_already_exists' || code === 'email_exists' || statut === 422)
    return 'Cette adresse a déjà un compte : connectez-vous, ou demandez un nouveau mot de passe.';
  if (statut === 429 || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit')
    return 'Trop de demandes pour le moment. Réessayez dans une heure.';
  if (code === 'weak_password') return 'Mot de passe trop simple : mélangez lettres et chiffres.';
  return 'Pas de connexion pour le moment. Réessayez dans un instant.';
}
