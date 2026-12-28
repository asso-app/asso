import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import type { Caisse } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import type { Membre } from '../membres/api';
import {
  creerEmprunt, majEmprunt, rembourserEmprunt, suiviEmprunts, supprimerEmprunt, type Emprunt,
} from './api';
import { EmpruntCarte } from './EmpruntCarte';

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const plusMois = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setMonth(x.getMonth() + n); return x.toISOString().slice(0, 10); };

/** Section « Emprunts » de la trésorerie : tous les prêts en cours, remboursés, en retard. */
export function Emprunts({ caisses, membres, onChange }: { caisses: Caisse[]; membres: Membre[]; onChange: () => void }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<Emprunt[] | null>(null);
  const [filtre, setFiltre] = useState<'en_cours' | 'tous'>('en_cours');
  const [nouveau, setNouveau] = useState(false);
  const [rembourse, setRembourse] = useState<Emprunt | null>(null);
  const [edition, setEdition] = useState<Emprunt | null>(null);
  const [aSupprimer, setASupprimer] = useState<Emprunt | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  async function charger() {
    try { setListe(await suiviEmprunts(client, assoc!.id)); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }
  useEffect(() => { void charger(); }, [client, assoc]); // eslint-disable-line react-hooks/exhaustive-deps
  const apres = () => { void charger(); onChange(); };

  const visibles = (liste ?? []).filter((e) => filtre === 'tous' || e.statut === 'en_cours');
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  const enCours = (liste ?? []).filter((e) => e.statut === 'en_cours');
  const totalReste = enCours.reduce((s, e) => s + e.reste, 0);
  const retards = enCours.filter((e) => e.en_retard).length;

  return (
    <section aria-label="Emprunts" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Emprunts</h2>
        {ecriture && <button className="btn" onClick={() => setNouveau(true)}>+ Nouvel emprunt</button>}
      </div>
      {liste && (
        <p className="carte py-3 text-sm" data-testid="resume-emprunts">
          {enCours.length} en cours · reste à rembourser <b>{f(totalReste)}</b>{retards > 0 && <> · <b style={{ color: 'var(--c-erreur)' }}>{retards} en retard</b></>}
        </p>
      )}
      <div className="flex gap-2">
        <button className={`btn ${filtre === 'en_cours' ? '' : 'btn-doux'}`} onClick={() => setFiltre('en_cours')}>En cours</button>
        <button className={`btn ${filtre === 'tous' ? '' : 'btn-doux'}`} onClick={() => setFiltre('tous')}>Tous</button>
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {liste && visibles.length === 0 && <div className="carte text-center text-doux">🌱 {filtre === 'en_cours' ? 'Aucun emprunt en cours.' : 'Aucun emprunt.'}</div>}
      <ul className="flex flex-col gap-3">
        {visibles.map((e) => (
          <EmpruntCarte key={e.id} e={e} devise={assoc!.devise} avecNom>
            {ecriture && (
              <div className="flex flex-wrap gap-2 pt-1">
                {e.statut === 'en_cours' && <button className="btn" onClick={() => setRembourse(e)}>Enregistrer un remboursement</button>}
                <button className="btn btn-doux" onClick={() => setEdition(e)}>Modifier</button>
                <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(e)}>Supprimer</button>
              </div>
            )}
          </EmpruntCarte>
        ))}
      </ul>
      {nouveau && <FormEmprunt caisses={caisses} membres={membres} onClose={() => setNouveau(false)} onSaved={() => { setNouveau(false); apres(); }} />}
      {rembourse && <FormRemboursement e={rembourse} onClose={() => setRembourse(null)} onSaved={() => { setRembourse(null); apres(); }} />}
      {edition && <FormModifEmprunt e={edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); apres(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cet emprunt ?" libelle="Supprimer"
        message={`L'emprunt de ${aSupprimer.nom} (${f(aSupprimer.montant)}) sera supprimé et la somme reviendra dans « ${aSupprimer.caisse_nom} ». Impossible s'il a déjà des remboursements. L'opération reste tracée dans le journal d'audit.`}
        onOui={async () => { try { await supprimerEmprunt(client, aSupprimer.id); setASupprimer(null); apres(); } catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Suppression impossible.'); setASupprimer(null); } }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );
}

function FormEmprunt({ caisses, membres, onClose, onSaved }: { caisses: Caisse[]; membres: Membre[]; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const sources = caisses.filter((c) => c.active && c.type !== 'tontine');
  const actives = membres.filter((m) => m.active);
  const [membre, setMembre] = useState(actives[0]?.id ?? '');
  const [caisse, setCaisse] = useState((sources.find((c) => c.type === 'epargne') ?? sources[0])?.id ?? '');
  const [montant, setMontant] = useState(0);
  const [taux, setTaux] = useState(assoc!.taux_emprunt);
  const [unite, setUnite] = useState(assoc!.unite_taux_emprunt);
  const [duree, setDuree] = useState(assoc!.duree_emprunt_mois);
  const [date, setDate] = useState(aujourdhui());
  const [limite, setLimite] = useState('');
  const [notes, setNotes] = useState('');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  const interets = useMemo(() => Math.round(montant * taux / 100 * (unite === 'mois' ? duree : duree / 12)), [montant, taux, unite, duree]);
  const limiteCalculee = plusMois(date, duree);
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (montant <= 0) { setErreur('Indiquez le montant emprunté.'); return; }
    void lancer(async () => {
      await creerEmprunt(client, assoc!.id, { membre_id: membre, caisse_id: caisse, montant, taux, unite_taux: unite, duree_mois: duree, date_decaissement: date, date_limite: limite || null, notes: notes.trim() || null });
      onSaved();
    });
  }
  return (
    <Modal titre="Nouvel emprunt" onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Emprunteuse"><select className="champ" required value={membre} onChange={(e) => setMembre(e.target.value)}>{actives.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select></Champ>
        <Champ label="Prêté par la caisse"><select className="champ" required value={caisse} onChange={(e) => setCaisse(e.target.value)}>{sources.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select></Champ>
        <Champ label={`Montant emprunté (${assoc!.devise})`}>
          <input className="champ" type="number" inputMode="numeric" min={1} step={1} required value={montant || ''} onChange={(e) => setMontant(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </Champ>
        <div className="grid grid-cols-3 gap-3">
          <Champ label="Taux (%)"><input className="champ" type="number" inputMode="decimal" min={0} max={100} step={0.5} value={taux} onChange={(e) => setTaux(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} /></Champ>
          <Champ label="…par"><select className="champ" value={unite} onChange={(e) => setUnite(e.target.value as 'mois' | 'an')}><option value="mois">mois</option><option value="an">an</option></select></Champ>
          <Champ label="Durée (mois)"><input className="champ" type="number" inputMode="numeric" min={1} max={120} value={duree} onChange={(e) => setDuree(Math.min(120, Math.max(1, Math.round(Number(e.target.value) || 1))))} /></Champ>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Champ label="Date de l'emprunt"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
          <Champ label="Date limite" aide={`Vide = ${new Date(limiteCalculee + 'T12:00:00').toLocaleDateString('fr-FR')} (date + durée)`}>
            <input className="champ" type="date" value={limite} onChange={(e) => setLimite(e.target.value)} />
          </Champ>
        </div>
        <Champ label="Notes"><input className="champ" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex. : garant, motif…" /></Champ>
        {montant > 0 && (
          <p className="carte py-3 text-sm" data-testid="calcul-emprunt">
            Intérêts : <b>{f(interets)}</b> · Total à rendre : <b>{f(montant + interets)}</b>
          </p>
        )}
        <PiedSection libelle="Enregistrer l'emprunt" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

function FormRemboursement({ e, onClose, onSaved }: { e: Emprunt; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [montant, setMontant] = useState(e.reste);
  const [date, setDate] = useState(aujourdhui());
  const [piece, setPiece] = useState('');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  return (
    <Modal titre={`Remboursement – ${e.nom}`} onClose={onClose}>
      <form onSubmit={(ev) => {
        ev.preventDefault();
        if (montant <= 0 || montant > e.reste) { setErreur(`Le montant doit être compris entre 1 et ${f(e.reste)}.`); return; }
        void lancer(async () => { await rembourserEmprunt(client, assoc!.id, e, montant, date, piece.trim() || null); onSaved(); });
      }} className="flex flex-col gap-4">
        <p className="text-sm">Reste à payer : <b>{f(e.reste)}</b> sur {f(e.total_du)}. Le remboursement retourne dans « {e.caisse_nom} ».</p>
        <Champ label={`Montant remboursé (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={1} max={e.reste} step={1} required value={montant || ''} onChange={(ev) => setMontant(Math.max(0, Math.round(Number(ev.target.value) || 0)))} /></Champ>
        <Champ label="Date"><input className="champ" type="date" required value={date} onChange={(ev) => setDate(ev.target.value)} /></Champ>
        <Champ label="N° de reçu (facultatif)"><input className="champ" value={piece} onChange={(ev) => setPiece(ev.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

function FormModifEmprunt({ e, onClose, onSaved }: { e: Emprunt; onClose: () => void; onSaved: () => void }) {
  const { client } = useDonnees();
  const [limite, setLimite] = useState(e.date_limite);
  const [taux, setTaux] = useState(e.taux);
  const [unite, setUnite] = useState(e.unite_taux);
  const [duree, setDuree] = useState(e.duree_mois);
  const [notes, setNotes] = useState(e.notes ?? '');
  const { occupe, erreur, lancer } = useEnregistrer();
  return (
    <Modal titre={`Modifier l'emprunt de ${e.nom}`} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); void lancer(async () => { await majEmprunt(client, e.id, { date_limite: limite, taux, unite_taux: unite, duree_mois: duree, notes: notes.trim() || null }); onSaved(); }); }} className="flex flex-col gap-4">
        <p className="text-xs text-doux">Le montant, l'emprunteuse et la caisse ne changent plus : supprimez l'emprunt (s'il n'a aucun remboursement) et recréez-le.</p>
        <Champ label="Date limite de remboursement"><input className="champ" type="date" required value={limite} onChange={(ev) => setLimite(ev.target.value)} /></Champ>
        <div className="grid grid-cols-3 gap-3">
          <Champ label="Taux (%)"><input className="champ" type="number" inputMode="decimal" min={0} max={100} step={0.5} value={taux} onChange={(ev) => setTaux(Math.min(100, Math.max(0, Number(ev.target.value) || 0)))} /></Champ>
          <Champ label="…par"><select className="champ" value={unite} onChange={(ev) => setUnite(ev.target.value as 'mois' | 'an')}><option value="mois">mois</option><option value="an">an</option></select></Champ>
          <Champ label="Durée (mois)"><input className="champ" type="number" inputMode="numeric" min={1} max={120} value={duree} onChange={(ev) => setDuree(Math.min(120, Math.max(1, Math.round(Number(ev.target.value) || 1))))} /></Champ>
        </div>
        <Champ label="Notes"><input className="champ" value={notes} onChange={(ev) => setNotes(ev.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
