import { useEffect, useState, type FormEvent } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { Confirmation, Modal } from '../../components/Modal';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import type { Caisse } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import {
  creerInscription, encaisserInscription, genererPin, majInscription, supprimerInscription,
  type Inscription,
} from './api';
import { ModalePin } from './ModalePin';
import { NouvelleCaisse, useCaissesAjoutees } from '../seance/NouvelleCaisse';

const dateFr = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR') : '');

/**
 * Une candidate devient membre UNIQUEMENT quand son inscription est validée ET payée,
 * dans n'importe quel ordre. Le serveur (déclencheur SQL) crée la fiche, une seule fois.
 */
export function Inscriptions({ inscriptions, caisses, recharger, ouvrirNouvelle, onCaissesChange }: {
  inscriptions: Inscription[]; caisses: Caisse[]; recharger: () => Promise<void>; ouvrirNouvelle?: boolean; onCaissesChange?: () => void;
}) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [edition, setEdition] = useState<Inscription | 'nouvelle' | null>(ouvrirNouvelle && ecriture ? 'nouvelle' : null);
  const [encaisse, setEncaisse] = useState<Inscription | null>(null);
  const [aSupprimer, setASupprimer] = useState<Inscription | null>(null);
  const [pin, setPin] = useState<{ nom: string; pin: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  async function action(f: () => Promise<void>) {
    setOccupe(true); setErreur(null);
    try { await f(); await recharger(); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Action impossible.'); }
    setOccupe(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {ecriture && <button className="btn self-start" onClick={() => setEdition('nouvelle')}>+ Nouvelle inscription</button>}
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {inscriptions.length === 0 && <div className="carte text-center text-doux">🌱 Aucune inscription pour le moment.</div>}
      <ul className="flex flex-col gap-3">
        {inscriptions.map((i) => (
          <li key={i.id} className="carte flex flex-col gap-2" data-testid="inscription">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="titre text-lg">{i.nom}</h3>
              <span className="flex flex-wrap gap-1 text-xs">
                {i.membre_id && <Pastille ok>Devenue membre</Pastille>}
                {!i.membre_id && i.statut === 'refusee' && <Pastille alerte>Refusée</Pastille>}
                {!i.membre_id && i.statut !== 'refusee' && <>
                  {i.frais > 0 && <Pastille ok={i.payee}>{i.payee ? 'Payée' : 'À payer'}</Pastille>}
                  <Pastille ok={i.validee}>{i.validee ? 'Validée' : 'À valider'}</Pastille>
                </>}
              </span>
            </div>
            <p className="text-sm text-doux">
              {[i.qualite, i.telephone, i.marraine && `Marraine : ${i.marraine}`, `Demande du ${dateFr(i.date_demande)}`].filter(Boolean).join(' · ')}
            </p>
            <p className="text-sm">{i.frais === 0 ? 'Inscription gratuite' : <>Frais : <b>{formaterMontant(i.frais, assoc!.devise)}</b>{i.payee && i.date_paiement ? ` · payés le ${dateFr(i.date_paiement)}` : ''}</>}</p>
            {i.notes && <p className="text-xs text-doux">{i.notes}</p>}
            {ecriture && (
              <div className="flex flex-wrap gap-2 pt-1">
                {i.membre_id ? (
                  <button className="btn btn-doux" disabled={occupe} onClick={() => void action(async () => setPin({ nom: i.nom, pin: await genererPin(client, i.membre_id!) }))}>Générer le code</button>
                ) : i.statut === 'refusee' ? (
                  <button className="btn btn-doux" disabled={occupe} onClick={() => void action(() => majInscription(client, i.id, { statut: 'en_attente' }))}>Rouvrir</button>
                ) : (<>
                  {!i.payee && i.frais > 0 && <button className="btn" disabled={occupe} onClick={() => setEncaisse(i)}>Encaisser</button>}
                  {!i.validee && <button className="btn" disabled={occupe} onClick={() => void action(() => majInscription(client, i.id, { validee: true }))}>Valider</button>}
                  <button className="btn btn-doux" disabled={occupe} onClick={() => void action(() => majInscription(client, i.id, { statut: 'refusee', validee: false }))}>Refuser</button>
                  <button className="btn btn-doux" onClick={() => setEdition(i)}>Modifier</button>
                </>)}
                {!i.membre_id && <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(i)}>Supprimer</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {edition && <FormInscription inscription={edition === 'nouvelle' ? undefined : edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void recharger(); }} />}
      {encaisse && <ModaleEncaisser inscription={encaisse} caisses={caisses} onCaissesChange={onCaissesChange} onClose={() => setEncaisse(null)} onSaved={() => { setEncaisse(null); void recharger(); }} />}
      {pin && <ModalePin assoc={assoc!} nom={pin.nom} pin={pin.pin} onClose={() => setPin(null)} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette inscription ?" message={`L'inscription de ${aSupprimer.nom} sera supprimée.${aSupprimer.payee ? ' Les frais déjà encaissés restent dans la caisse : corrigez-les dans le journal si besoin.' : ''}`} libelle="Supprimer" occupe={occupe}
        onOui={() => void action(async () => { await supprimerInscription(client, aSupprimer.id); setASupprimer(null); })} onNon={() => setASupprimer(null)} />}
    </div>
  );
}

function Pastille({ children, ok, alerte }: { children: React.ReactNode; ok?: boolean; alerte?: boolean }) {
  const style = ok ? { background: 'var(--c-secondaire)', color: '#fff', borderColor: 'transparent' } : alerte ? { color: 'var(--c-erreur)', borderColor: 'var(--c-erreur)' } : undefined;
  return <span className="rounded-full border border-bord px-2 py-0.5 font-medium" style={style}>{ok ? '✓ ' : ''}{children}</span>;
}

function FormInscription({ inscription, onClose, onSaved }: { inscription?: Inscription; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [nom, setNom] = useState(inscription?.nom ?? '');
  const [tel, setTel] = useState(inscription?.telephone ?? '');
  const [qualite, setQualite] = useState(inscription?.qualite ?? '');
  const [marraine, setMarraine] = useState(inscription?.marraine ?? '');
  const [frais, setFrais] = useState(inscription?.frais ?? (assoc!.inscription_payante ? assoc!.frais_inscription : 0));
  const [notes, setNotes] = useState(inscription?.notes ?? '');
  const { occupe, erreur, lancer } = useEnregistrer();
  function envoyer(e: FormEvent) {
    e.preventDefault();
    const d = { nom: nom.trim(), telephone: tel.trim() || null, qualite: qualite || null, marraine: marraine.trim() || null, frais, notes: notes.trim() || null };
    void lancer(async () => { if (inscription) await majInscription(client, inscription.id, d); else await creerInscription(client, assoc!.id, d); onSaved(); });
  }
  return (
    <Modal titre={inscription ? "Modifier l'inscription" : 'Nouvelle inscription'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Nom et prénoms"><input className="champ" required value={nom} onChange={(e) => setNom(e.target.value)} /></Champ>
        <Champ label="Téléphone"><input className="champ" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} /></Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label="Qualité">
            <select className="champ" value={qualite} onChange={(e) => setQualite(e.target.value)}>
              <option value="">—</option>{assoc!.qualites.map((q) => <option key={q}>{q}</option>)}
            </select>
          </Champ>
          <Champ label="Marraine"><input className="champ" value={marraine} onChange={(e) => setMarraine(e.target.value)} /></Champ>
        </div>
        {assoc!.inscription_payante && (
          <Champ label={`Frais d'inscription (${assoc!.devise})`} aide={inscription?.payee ? 'Déjà encaissés : ce montant ne change plus la caisse.' : undefined}>
            <input className="champ" type="number" inputMode="numeric" min={0} step={1} value={frais} onChange={(e) => setFrais(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          </Champ>
          )}
        <Champ label="Notes"><textarea className="champ py-2" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

function ModaleEncaisser({ inscription, caisses: caissesRecues, onClose, onSaved, onCaissesChange }: { inscription: Inscription; caisses: Caisse[]; onClose: () => void; onSaved: () => void; onCaissesChange?: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const { toutes: caisses, ajouter } = useCaissesAjoutees(caissesRecues);
  const [nouvelle, setNouvelle] = useState(false);
  const actives = caisses.filter((c) => c.active);
  // La caisse « Inscriptions » est choisie d'office si elle existe, sinon on demande.
  const parDefaut = actives.find((c) => /inscription/i.test(c.nom))?.id ?? actives.find((c) => c.type === 'simple')?.id ?? actives[0]?.id ?? '';
  const [caisse, setCaisse] = useState(parDefaut);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const { occupe, erreur, lancer } = useEnregistrer();
  useEffect(() => { if (!caisse && parDefaut) setCaisse(parDefaut); }, [parDefaut, caisse]);
  return (<>
    <Modal titre={`Encaisser – ${inscription.nom}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void lancer(async () => { await encaisserInscription(client, inscription.id, caisse, date); onSaved(); }); }} className="flex flex-col gap-4">
        <p className="text-sm">Montant : <b>{formaterMontant(inscription.frais, assoc!.devise)}</b>{inscription.frais === 0 ? ' (aucune écriture ne sera créée)' : ''}</p>
        <Champ label="Verser dans la caisse">
          <select className="champ" required value={caisse} onChange={(e) => setCaisse(e.target.value)}>
            {actives.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
        </Champ>
        <button type="button" className="btn btn-doux -mt-2 self-start" onClick={() => setNouvelle(true)}>+ Nouvelle caisse</button>
        <Champ label="Date du paiement"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        <PiedSection libelle="Encaisser" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
    {nouvelle && <NouvelleCaisse client={client} assoc={assoc!} existantes={caisses} onClose={() => setNouvelle(false)} onCreee={(c) => { ajouter(c); setCaisse(c.id); setNouvelle(false); onCaissesChange?.(); }} />}
  </>);
}
