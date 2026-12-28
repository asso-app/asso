import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import type { Association, Caisse } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import type { Membre } from '../membres/api';
import { creerOperation, majOperation, type Operation } from './api';
import { NouvelleCaisse, useCaissesAjoutees } from '../seance/NouvelleCaisse';

/** Ajout ou correction d'une opération (cotisation à part, achat, retrait d'épargne, don…). */
export function FormOperation({ assoc, caisses: caissesRecues, membres, operation, membreId, onClose, onSaved, onCaissesChange }: {
  assoc: Association; caisses: Caisse[]; membres: Membre[]; operation?: Operation; membreId?: string; onClose: () => void; onSaved: () => void; onCaissesChange?: () => void;
}) {
  const { client } = useDonnees();
  const { toutes: caisses, ajouter } = useCaissesAjoutees(caissesRecues);
  const [nouvelle, setNouvelle] = useState(false);
  const actives = caisses.filter((c) => c.active || c.id === operation?.caisse_id);
  const [date, setDate] = useState(operation?.date ?? new Date().toISOString().slice(0, 10));
  const [caisse, setCaisse] = useState(operation?.caisse_id ?? actives[0]?.id ?? '');
  const [sens, setSens] = useState<'entree' | 'sortie'>(operation?.sens ?? 'entree');
  const [membre, setMembre] = useState(operation?.membre_id ?? membreId ?? '');
  const [libelle, setLibelle] = useState(operation?.libelle ?? '');
  const [montant, setMontant] = useState(operation?.montant ?? 0);
  const [piece, setPiece] = useState(operation?.numero_piece ?? '');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const type = caisses.find((c) => c.id === caisse)?.type;

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (montant <= 0) { setErreur('Le montant doit être supérieur à zéro.'); return; }
    if (type === 'epargne' && !membre) { setErreur("Une opération d'épargne doit être rattachée à une membre."); return; }
    const d = { date, caisse_id: caisse, sens, membre_id: membre || null, libelle: libelle.trim() || null, montant, numero_piece: piece.trim() || null };
    void lancer(async () => { if (operation) await majOperation(client, operation.id, d); else await creerOperation(client, assoc.id, d); onSaved(); });
  }

  return (<>
    <Modal titre={operation ? "Modifier l'opération" : 'Nouvelle opération'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Sens" className="grid grid-cols-2 gap-2">
          {(['entree', 'sortie'] as const).map((s) => (
            <label key={s} className="btn btn-doux cursor-pointer" style={sens === s ? { background: 'var(--c-principale)', color: '#fff' } : undefined}>
              <input type="radio" name="sens" value={s} className="sr-only" checked={sens === s} onChange={() => setSens(s)} />
              {s === 'entree' ? '＋ Entrée' : '− Sortie'}
            </label>
          ))}
        </div>
        <Champ label="Caisse">
          <select className="champ" required value={caisse} onChange={(e) => setCaisse(e.target.value)}>
            {actives.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
        </Champ>
        {!operation && <button type="button" className="btn btn-doux -mt-2 self-start" onClick={() => setNouvelle(true)}>+ Nouvelle caisse</button>}
        <Champ label={type === 'epargne' ? 'Membre (obligatoire pour l’épargne)' : 'Membre (facultatif)'}>
          <select className="champ" value={membre} onChange={(e) => setMembre(e.target.value)}>
            <option value="">— Aucune —</option>
            {membres.filter((m) => m.active || m.id === membre).map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
          </select>
        </Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label={`Montant (${assoc.devise})`}>
            <input className="champ" type="number" inputMode="numeric" min={1} step={1} required value={montant || ''} onChange={(e) => setMontant(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          </Champ>
          <Champ label="Date"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        </div>
        <Champ label="Libellé"><input className="champ" value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Ex. : achat de chaises" /></Champ>
        <Champ label="N° de pièce (reçu, facture)"><input className="champ" value={piece} onChange={(e) => setPiece(e.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
    {nouvelle && <NouvelleCaisse client={client} assoc={assoc} existantes={caisses} onClose={() => setNouvelle(false)} onCreee={(c) => { ajouter(c); setCaisse(c.id); setNouvelle(false); onCaissesChange?.(); }} />}
  </>);
}
