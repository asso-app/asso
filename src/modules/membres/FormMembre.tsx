import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import type { Association } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { creerMembre, majMembre, type DonneesMembre, type Membre } from './api';
import { useDonnees } from '../../lib/donnees';
import { FONCTION_PARTAGEABLE } from '../bureau/regles';

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Présidente, secrétaire, trésorière → accès bureau proposé (pas les « vice- » ni « adjointe »). */
export const roleDonneAccesBureau = (role: string) => /^(president|secretaire|tresorier)/.test(sansAccent(role.trim()));

export function FormMembre({ assoc, membre, onClose, onSaved, direct, autres = [] }: {
  assoc: Association; membre?: Membre; onClose: () => void; onSaved: () => void; direct?: boolean; autres?: Membre[];
}) {
  const { client } = useDonnees();
  const [nom, setNom] = useState(membre?.nom ?? '');
  const [tel, setTel] = useState(membre?.telephone ?? '');
  const [qualite, setQualite] = useState(membre?.qualite ?? '');
  const [role, setRole] = useState(membre?.role_bureau ?? '');
  const [bureau, setBureau] = useState(membre?.acces_bureau ?? false);
  const [date, setDate] = useState(membre?.date_adhesion ?? new Date().toISOString().slice(0, 10));
  const [active, setActive] = useState(membre?.active ?? true);
  const { occupe, erreur, lancer } = useEnregistrer();

  // Fonction déjà tenue par une autre membre active (hors fonctions qui se partagent) : on prévient, sans bloquer
  const dejaTenue = role && !FONCTION_PARTAGEABLE.test(role.trim()) ? autres.find((m) => m.id !== membre?.id && m.active && m.role_bureau?.trim().toLowerCase() === role.trim().toLowerCase()) : undefined;
  const choisirRole = (r: string) => { setRole(r); if (r && roleDonneAccesBureau(r)) setBureau(true); };
  function envoyer(e: FormEvent) {
    e.preventDefault();
    const d: DonneesMembre = {
      nom: nom.trim(), telephone: tel.trim() || null, qualite: qualite || null, role_bureau: role || null,
      acces_bureau: bureau, date_adhesion: date || null, active,
    };
    void lancer(async () => { if (membre) await majMembre(client, membre.id, d); else await creerMembre(client, assoc.id, d); onSaved(); });
  }

  return (
    <Modal titre={membre ? 'Modifier la fiche' : direct ? 'Ajout direct (fondatrice)' : 'Nouvelle membre'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        {direct && !membre && <p className="text-sm text-doux">Pour une membre déjà en place au lancement, sans passer par une inscription.</p>}
        <Champ label="Nom et prénoms"><input className="champ" required value={nom} onChange={(e) => setNom(e.target.value)} /></Champ>
        <Champ label="Téléphone" aide="Sert aussi à la connexion de la membre.">
          <input className="champ" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} />
        </Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label="Qualité">
            <select className="champ" value={qualite} onChange={(e) => setQualite(e.target.value)}>
              <option value="">—</option>
              {[...new Set([qualite, ...assoc.qualites])].filter(Boolean).map((q) => <option key={q}>{q}</option>)}
            </select>
          </Champ>
          <Champ label="Rôle au bureau">
            <select className="champ" value={role} onChange={(e) => choisirRole(e.target.value)}>
              <option value="">Aucun</option>
              {[...new Set([role, ...assoc.roles_bureau])].filter(Boolean).map((r) => <option key={r}>{r}</option>)}
            </select>
          </Champ>
          {dejaTenue && <p role="status" className="col-span-2 text-xs font-medium" style={{ color: 'var(--c-erreur)' }} data-testid="fonction-deja-tenue">« {role} » est déjà tenue par {dejaTenue.nom}. Pour un changement de bureau (élection), utilisez Réglages › Bureau et mandat › Passation de bureau : elle garde l'historique.</p>}
        </div>
        <label className="flex items-start gap-3 text-sm" style={{ minHeight: 44 }}>
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={bureau} onChange={(e) => setBureau(e.target.checked)} />
          <span><b>Accès bureau</b> : elle pourra consulter toute l'association (en lecture seule) avec son code.</span>
        </label>
        <Champ label="Date d'adhésion"><input className="champ" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        {membre && (
          <label className="flex items-center gap-3 text-sm" style={{ minHeight: 44 }}>
            <input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} /> Membre active
          </label>
        )}
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
