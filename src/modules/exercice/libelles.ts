import type { Cloture } from './api';

/** Ce qu'est devenu le solde d'une caisse à sa clôture, en une phrase. */
export function libelleDestination(k: Pick<Cloture, 'destination' | 'mode_partage' | 'caisse_destination_id' | 'solde_avant' | 'solde_apres'>, nomCaisse: (id: string) => string): string {
  switch (k.destination) {
    case 'report': return 'Reporté au nouvel exercice';
    case 'transfert': return `Transféré vers « ${k.caisse_destination_id ? nomCaisse(k.caisse_destination_id) : '—'} »`;
    case 'partage':
      return k.mode_partage === 'epargne' ? 'Rendu à chaque membre (son épargne)'
        : k.mode_partage === 'egal' ? 'Partagé à parts égales entre les membres' : 'Partagé entre les membres, au prorata de leurs versements';
    default: return k.solde_avant === 0 ? 'Rien à répartir (solde nul)' : 'Soldé';
  }
}
