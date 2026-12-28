const DEVISES_FRANC = new Set(['FCFA', 'XAF', 'XOF', 'F CFA', 'F']);

/** 25000 → « 25 000 F » (devises CFA) ou « 25 000 USD » pour les autres. */
export function formaterMontant(montant: number, devise = 'FCFA'): string {
  const nombre = new Intl.NumberFormat('fr-FR').format(Math.round(montant)).replace(/[\u202f\u00a0]/g, '\u00a0');
  return `${nombre}\u00a0${DEVISES_FRANC.has(devise.toUpperCase()) ? 'F' : devise}`;
}

/** « Graines d'avenir – Okong » → « graines-d-avenir-okong » (sert de lien /a/<slug>). */
export function slugifier(texte: string): string {
  return texte
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

/** Petit suffixe aléatoire (4 caractères) : rend le lien d'une association impossible à deviner, donc aucune association ne peut en découvrir une autre. */
export function suffixeLien(): string {
  const b = new Uint8Array(4); crypto.getRandomValues(b);
  return Array.from(b, (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
}

export const slugValide = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length >= 3 && s.length <= 50;
