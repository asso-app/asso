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
  infligerAmende, listerTypesAmende, majAmende, payerAmende, suiviAmendes, supprimerAmende, type Amende, type TypeAmende,
} from './api';
import { TypesAmende } from './TypesAmende';
import { AmendeCarte } from './AmendeCarte';

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const entier = (v: string) => Math.max(0, Math.round(Number(v) || 0));

/** Section « Amendes » de la trésorerie : barème par type, amendes infligées, paiements, annulations. */
export function Amendes({ caisses, membres, onChange }: { caisses: Caisse[]; membres: Membre[]; onChange: () => void }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<Amende[] | null>(null);
  const [types, setTypes] = useState<TypeAmende[]>([]);
  const [filtre, setFiltre] = useState<'a_payer' | 'tous'>('a_payer');
  const [filtreType, setFiltreType] = useState('');
  const [nouvelle, setNouvelle] = useState(false);
  const [gestionTypes, setGestionTypes] = useState(false);
  const [paie, setPaie] = useState<Amende | null>(null);
  const [edition, setEdition] = useState<Amende | null>(null);
  const [aSupprimer, setASupprimer] = useState<Amende | null>(null);
  const [aAnnuler, setAAnnuler] = useState<Amende | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function charger() {
    try {
      const [l, t] = await Promise.all([suiviAmendes(client, assoc!.id), listerTypesAmende(client, assoc!.id)]);
      setListe(l); setTypes(t); setErreur(null);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }
  useEffect(() => { void charger(); }, [client, assoc]); // eslint-disable-line react-hooks/exhaustive-deps
  const apres = () => { void charger(); onChange(); };
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  const visibles = (liste ?? []).filter((a) => (filtre === 'tous' ? true : a.statut === 'a_payer') && (!filtreType || a.type_id === filtreType));
  const valides = (liste ?? []).filter((a) => a.statut !== 'annulee');
  const aPayer = valides.filter((a) => a.statut === 'a_payer');
  const parType = useMemo(() => {
    const m = new Map<string, { nom: string; nb: number; total: number; paye: number }>();
    for (const a of valides) {
      const x = m.get(a.type_id) ?? { nom: a.type_nom, nb: 0, total: 0, paye: 0 };
      x.nb += 1; x.total += a.montant; x.paye += a.paye; m.set(a.type_id, x);
    }
    return [...m.values()].sort((x, y) => y.total - x.total);
  }, [valides]);

  return (
    <section aria-label="Amendes" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="titre text-xl">Amendes</h2>
        {ecriture && (
          <div className="flex gap-2">
            <button className="btn btn-doux" onClick={() => setGestionTypes(true)}>Types d'amende</button>
            <button className="btn" onClick={() => setNouvelle(true)}>+ Nouvelle amende</button>
          </div>
        )}
      </div>
      {liste && (
        <div className="carte flex flex-col gap-2 py-3 text-sm" data-testid="resume-amendes">
          <p>{aPayer.length} à payer · reste à encaisser <b>{f(aPayer.reduce((s, a) => s + a.reste, 0))}</b> · déjà encaissé <b>{f(valides.reduce((s, a) => s + a.paye, 0))}</b></p>
          {parType.length > 0 && (<>
            <p className="pt-1 text-xs font-medium">Détail par type d'amende</p>
            <ul className="flex flex-col gap-0.5 text-xs text-doux">
              {parType.map((t) => <li key={t.nom}><b className="text-texte">{t.nom}</b> : {t.nb} amende{t.nb > 1 ? 's' : ''} · {f(t.total)} (payé {f(t.paye)})</li>)}
            </ul>
          </>)}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <div className="flex gap-2">
          <button className={`btn ${filtre === 'a_payer' ? '' : 'btn-doux'}`} onClick={() => setFiltre('a_payer')}>À payer</button>
          <button className={`btn ${filtre === 'tous' ? '' : 'btn-doux'}`} onClick={() => setFiltre('tous')}>Toutes</button>
        </div>
        <select className="champ" aria-label="Filtrer par type d'amende" value={filtreType} onChange={(e) => setFiltreType(e.target.value)}>
          <option value="">Tous les types</option>{types.map((t) => <option key={t.id} value={t.id}>{t.nom}{t.active ? '' : ' (désactivé)'}</option>)}
        </select>
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {message && <p role="status" className="carte border-principale text-sm font-medium text-principale">{message}</p>}
      {liste && visibles.length === 0 && <div className="carte text-center text-doux">🌱 {filtre === 'a_payer' ? 'Aucune amende à payer.' : 'Aucune amende.'}</div>}
      <ul className="flex flex-col gap-3">
        {visibles.map((a) => (
          <AmendeCarte key={a.id} a={a} devise={assoc!.devise} avecNom>
            {ecriture && (
              <div className="flex flex-wrap gap-2 pt-1">
                {a.statut === 'a_payer' && <button className="btn" onClick={() => setPaie(a)}>Encaisser un paiement</button>}
                {a.statut !== 'annulee' && <button className="btn btn-doux" onClick={() => setEdition(a)}>Modifier</button>}
                {a.statut === 'a_payer' && a.paye === 0 && <button className="btn btn-doux" onClick={() => setAAnnuler(a)}>Annuler l'amende</button>}
                {a.statut === 'annulee' && <button className="btn btn-doux" onClick={() => void retablir(a)}>Rétablir</button>}
                <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(a)}>Supprimer</button>
              </div>
            )}
          </AmendeCarte>
        ))}
      </ul>
      {nouvelle && <FormAmende types={types} membres={membres} caisses={caisses} onGererTypes={() => { setNouvelle(false); setGestionTypes(true); }} onClose={() => setNouvelle(false)} onSaved={() => { setNouvelle(false); apres(); }} />}
      {paie && <FormPaiement a={paie} onClose={() => setPaie(null)} onSaved={() => { setPaie(null); apres(); }} />}
      {edition && <FormModifAmende a={edition} types={types} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); apres(); }} />}
      {gestionTypes && <TypesAmende client={client} assoc={assoc!} types={types} caisses={caisses} onClose={() => setGestionTypes(false)} onSaved={(msg) => { setGestionTypes(false); setMessage(msg ?? null); void charger(); }} />}
      {aAnnuler && <Confirmation titre="Annuler cette amende ?" libelle="Annuler l'amende"
        message={`L'amende « ${aAnnuler.type_nom} » de ${aAnnuler.nom} (${f(aAnnuler.montant)}) ne sera plus à payer. Elle reste visible dans la liste « Toutes » et peut être rétablie.`}
        onOui={async () => { try { await majAmende(client, aAnnuler.id, { statut: 'annulee' }); } catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Annulation impossible.'); } setAAnnuler(null); apres(); }}
        onNon={() => setAAnnuler(null)} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette amende ?" libelle="Supprimer"
        message={`L'amende « ${aSupprimer.type_nom} » de ${aSupprimer.nom} (${f(aSupprimer.montant)}) sera supprimée. Impossible si elle a déjà des paiements (supprimez-les d'abord dans le journal). L'opération reste tracée dans le journal d'audit.`}
        onOui={async () => { try { await supprimerAmende(client, aSupprimer.id); } catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Suppression impossible.'); } setASupprimer(null); apres(); }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );

  async function retablir(a: Amende) {
    try { await majAmende(client, a.id, { statut: 'a_payer' }); apres(); }
    catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Action impossible.'); }
  }
}

// ---------------------------------------------------------------- Nouvelle amende
function FormAmende({ types, membres, caisses, onGererTypes, onClose, onSaved }: {
  types: TypeAmende[]; membres: Membre[]; caisses: Caisse[]; onGererTypes: () => void; onClose: () => void; onSaved: () => void;
}) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const actifs = types.filter((t) => t.active);
  const actives = membres.filter((m) => m.active);
  const [membre, setMembre] = useState(actives[0]?.id ?? '');
  const [type, setType] = useState(actifs[0]?.id ?? '');
  const [montant, setMontant] = useState(actifs[0]?.montant_defaut ?? 0);
  const [date, setDate] = useState(aujourdhui());
  const [motif, setMotif] = useState('');
  const [payee, setPayee] = useState(false);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const choisi = actifs.find((t) => t.id === type);
  const caisse = caisses.find((c) => c.id === choisi?.caisse_id);
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  if (actifs.length === 0) {
    return (
      <Modal titre="Nouvelle amende" onClose={onClose}>
        <div className="flex flex-col gap-4">
          <p className="text-sm">Il n'y a encore aucun type d'amende. Créez d'abord au moins un type (par exemple « Retard », « Manquement »).</p>
          <button className="btn" onClick={onGererTypes}>Créer les types d'amende</button>
        </div>
      </Modal>
    );
  }
  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (montant <= 0) { setErreur("Indiquez le montant de l'amende."); return; }
    void lancer(async () => {
      await infligerAmende(client, assoc!.id, { membre_id: membre, type_id: type, date, montant, motif: motif.trim() || null, payee });
      onSaved();
    });
  }
  return (
    <Modal titre="Nouvelle amende" onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Membre"><select className="champ" required value={membre} onChange={(e) => setMembre(e.target.value)}>{actives.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select></Champ>
        <Champ label="Type d'amende">
          <select className="champ" required value={type} onChange={(e) => { setType(e.target.value); setMontant(actifs.find((t) => t.id === e.target.value)?.montant_defaut ?? 0); }}>
            {actifs.map((t) => <option key={t.id} value={t.id}>{t.nom}{t.montant_defaut > 0 ? ` (${f(t.montant_defaut)})` : ''}</option>)}
          </select>
        </Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label={`Montant (${assoc!.devise})`} aide={choisi && choisi.montant_defaut === 0 ? 'Ce type n’a pas de montant habituel : à saisir.' : undefined}>
            <input className="champ" type="number" inputMode="numeric" min={1} step={1} required value={montant || ''} onChange={(e) => setMontant(entier(e.target.value))} />
          </Champ>
          <Champ label="Date"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        </div>
        <Champ label="Motif (facultatif)"><input className="champ" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : arrivée à 15 h" /></Champ>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={payee} onChange={(e) => setPayee(e.target.checked)} />
          <span>Payée tout de suite<span className="block text-xs text-doux">Le montant entre dans la caisse « {caisse?.nom ?? '—'} ». Sinon l'amende reste « à payer ».</span></span>
        </label>
        <PiedSection libelle="Enregistrer l'amende" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Paiement
function FormPaiement({ a, onClose, onSaved }: { a: Amende; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [montant, setMontant] = useState(a.reste);
  const [date, setDate] = useState(aujourdhui());
  const [piece, setPiece] = useState('');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  return (
    <Modal titre={`Amende – ${a.nom}`} onClose={onClose}>
      <form onSubmit={(ev) => {
        ev.preventDefault();
        if (montant <= 0 || montant > a.reste) { setErreur(`Le montant doit être compris entre 1 et ${f(a.reste)}.`); return; }
        void lancer(async () => { await payerAmende(client, assoc!.id, a, montant, date, piece.trim() || null); onSaved(); });
      }} className="flex flex-col gap-4">
        <p className="text-sm">{a.type_nom} du {new Date(a.date + 'T12:00:00').toLocaleDateString('fr-FR')} : reste à payer <b>{f(a.reste)}</b> sur {f(a.montant)}. Le paiement entre dans « {a.caisse_nom} ».</p>
        <Champ label={`Montant payé (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={1} max={a.reste} step={1} required value={montant || ''} onChange={(ev) => setMontant(entier(ev.target.value))} /></Champ>
        <Champ label="Date"><input className="champ" type="date" required value={date} onChange={(ev) => setDate(ev.target.value)} /></Champ>
        <Champ label="N° de reçu (facultatif)"><input className="champ" value={piece} onChange={(ev) => setPiece(ev.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer le paiement" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Modifier
function FormModifAmende({ a, types, onClose, onSaved }: { a: Amende; types: TypeAmende[]; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [type, setType] = useState(a.type_id);
  const [montant, setMontant] = useState(a.montant);
  const [date, setDate] = useState(a.date);
  const [motif, setMotif] = useState(a.motif ?? '');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const choix = types.filter((t) => t.active || t.id === a.type_id);
  return (
    <Modal titre={`Modifier l'amende de ${a.nom}`} onClose={onClose}>
      <form onSubmit={(ev) => {
        ev.preventDefault();
        if (montant < Math.max(1, a.paye)) { setErreur(`Le montant ne peut pas être inférieur à ce qui est déjà payé (${formaterMontant(a.paye, assoc!.devise)}).`); return; }
        void lancer(async () => { await majAmende(client, a.id, { type_id: type, montant, date, motif: motif.trim() || null }); onSaved(); });
      }} className="flex flex-col gap-4">
        <p className="text-xs text-doux">La membre et la caisse ne changent plus : supprimez l'amende (si elle n'a aucun paiement) et recréez-la.</p>
        <Champ label="Type d'amende"><select className="champ" value={type} onChange={(e) => setType(e.target.value)}>{choix.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}</select></Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label={`Montant (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={Math.max(1, a.paye)} step={1} required value={montant || ''} onChange={(e) => setMontant(entier(e.target.value))} /></Champ>
          <Champ label="Date"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        </div>
        <Champ label="Motif"><input className="champ" value={motif} onChange={(e) => setMotif(e.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
