import { useCallback, useEffect, useState } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { listerMembres, type Membre } from '../membres/api';
import {
  financesSeance, LIBELLES_PRESENCE, listerSeances, lireRapport, presencesRapport, supprimerRapport, tauxPresence,
  type FinancesSeance, type LignePresence, type Rapport, type ResumeSeance,
} from './api';
import { FormRapport } from './FormRapport';
import { texteWhatsApp } from './rapportTexte';
import { enteteDe } from '../export/api';
import { pdfRapportSeance } from '../export/pdf';
import { telecharger } from '../export/telecharger';

const dateCourte = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const extrait = (t: string | null) => { const s = (t ?? '').replace(/\s+/g, ' ').trim(); return s.length > 120 ? s.slice(0, 117) + '…' : s; };

/** Rapports de séance : liste en cartes, lecture complète, copie WhatsApp. Écriture réservée au responsable. */
export function Seances() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<ResumeSeance[] | null>(null);
  const [membres, setMembres] = useState<Membre[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [edition, setEdition] = useState<{ id: string | null } | null>(null);
  const [vue, setVue] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState<ResumeSeance | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setListe(await listerSeances(client, assoc!.id));
      if (ecriture) setMembres(await listerMembres(client, assoc!.id));
      setErreur(null);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); setListe([]); }
  }, [client, assoc, ecriture]);
  useEffect(() => { void charger(); }, [charger]);

  const f = (n: number) => formaterMontant(n, assoc!.devise);
  return (
    <section aria-label="Séances" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Rapports de séance</h2>
        {ecriture && <button className="btn" onClick={() => { setMessage(null); setEdition({ id: null }); }}>+ Nouveau rapport</button>}
      </div>
      {message && <p role="status" className="carte border-principale text-sm font-medium text-principale">{message}</p>}
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {liste && liste.length === 0 && !erreur && <div className="carte text-center text-doux">🌱 Aucun rapport pour le moment.</div>}
      <ul className="flex flex-col gap-3">
        {(liste ?? []).map((s) => {
          const taux = tauxPresence(s.nb_presentes, s.nb_pointes);
          return (
            <li key={s.seance_id} className="carte flex flex-col gap-2" data-testid="carte-seance">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="titre text-lg first-letter:uppercase">{dateCourte(s.date)}</h3>
                <span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium">{taux === null ? 'Présences non pointées' : `Présence ${taux} % (${s.nb_presentes}/${s.nb_pointes})`}</span>
              </div>
              <p className="text-sm text-doux">{s.lieu ? `${s.lieu} · ` : ''}Collecté : <b>{f(s.collecte)}</b></p>
              {s.decisions && <p className="text-sm">{extrait(s.decisions)}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <button className="btn" onClick={() => setVue(s.seance_id)}>Voir</button>
                {ecriture && <button className="btn btn-doux" onClick={() => setEdition({ id: s.seance_id })}>Modifier</button>}
                {ecriture && <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(s)}>Supprimer</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {vue && <VoirRapport id={vue} onClose={() => setVue(null)} />}
      {edition && <FormRapport seanceId={edition.id} membres={membres} onClose={() => setEdition(null)} onSaved={(id) => { setEdition(null); setMessage(id ? 'Rapport enregistré.' : 'Pas de réseau : le rapport est gardé sur cet appareil et partira tout seul dès que la connexion revient.'); void charger(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer ce rapport ?" libelle="Supprimer"
        message={`Le rapport du ${new Date(aSupprimer.date + 'T12:00:00').toLocaleDateString('fr-FR')} et ses présences seront supprimés. Les versements de cette date restent dans la trésorerie.`}
        onOui={async () => { try { await supprimerRapport(client, aSupprimer.seance_id); setASupprimer(null); setMessage('Rapport supprimé.'); void charger(); } catch (e) { setASupprimer(null); setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); } }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );
}

function Bloc({ titre, texte }: { titre: string; texte: string | null }) {
  if (!texte || !texte.trim()) return null;
  return <section className="flex flex-col gap-1"><h3 className="titre text-lg">{titre}</h3><p className="whitespace-pre-wrap text-sm">{texte}</p></section>;
}

function VoirRapport({ id, onClose }: { id: string; onClose: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [r, setR] = useState<Rapport | null>(null);
  const [pres, setPres] = useState<LignePresence[]>([]);
  const [fin, setFin] = useState<FinancesSeance | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [copie, setCopie] = useState<string | null>(null);
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  useEffect(() => {
    void (async () => {
      try {
        const rap = await lireRapport(client, id);
        const [p, fi] = await Promise.all([presencesRapport(client, assoc!.id, id), financesSeance(client, assoc!.id, rap.date)]);
        setR(rap); setPres(p); setFin(fi);
      } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
    })();
  }, [client, assoc, id]);

  async function pdf() {
    if (!r) return;
    setCopie('Préparation du PDF…');
    try {
      const blob = await pdfRapportSeance(await enteteDe(assoc!), r, pres, fin);
      telecharger(`${assoc!.slug}_rapport-seance_${r.date}.pdf`, blob, 'application/pdf');
      setCopie('PDF téléchargé.');
    } catch { setCopie('Le PDF n’a pas pu être créé.'); }
  }
  async function copier() {
    if (!r) return;
    const texte = texteWhatsApp(assoc!.nom, r, pres, fin, assoc!.devise);
    try { await navigator.clipboard.writeText(texte); setCopie('Texte copié : collez-le dans WhatsApp.'); }
    catch { setCopie('La copie automatique est impossible sur cet appareil.'); }
  }

  const present = pres.filter((p) => p.statut === 'presente').length;
  return (
    <Modal titre={r ? `Séance du ${new Date(r.date + 'T12:00:00').toLocaleDateString('fr-FR')}` : 'Rapport'} onClose={onClose} plein>
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-4 pb-16" data-testid="rapport">
        {erreur && <p role="alert" className="text-erreur">{erreur}</p>}
        {!r && !erreur && <p className="text-doux">Chargement…</p>}
        {r && (<>
          <p className="text-sm text-doux">{r.lieu ? `${r.lieu} · ` : ''}{r.presidee_par ? `Présidée par ${r.presidee_par} · ` : ''}{r.redige_par ? `Rédigé par ${r.redige_par}` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" onClick={() => void copier()}>Copier le texte (WhatsApp)</button>
            <button className="btn btn-doux" onClick={() => void pdf()}>Télécharger en PDF</button>
            {copie && <span role="status" className="text-sm text-principale">{copie}</span>}
          </div>
          {pres.length > 0 && (
            <section className="flex flex-col gap-1" aria-label="Présences">
              <h3 className="titre text-lg">Présences — {present}/{pres.length} ({tauxPresence(present, pres.length)} %)</h3>
              <ul className="carte flex flex-col gap-1 py-2 text-sm">
                {pres.map((p) => <li key={p.membre_id} className="flex justify-between"><span>{p.nom}</span><span className={p.statut === 'presente' ? 'font-bold text-principale' : 'text-doux'}>{LIBELLES_PRESENCE[p.statut]}</span></li>)}
              </ul>
            </section>
          )}
          <Bloc titre="Ordre du jour" texte={r.ordre_du_jour} />
          <Bloc titre="Déroulement" texte={r.deroulement} />
          <Bloc titre="Décisions et résolutions" texte={r.decisions} />
          {fin && (
            <section className="flex flex-col gap-1" aria-label="Finances du jour" data-testid="finances-seance">
              <h3 className="titre text-lg">Finances du jour</h3>
              <div className="carte flex flex-col gap-1 text-sm">
                {fin.collecte.length === 0 && !fin.remise && fin.sorties.length === 0 && <p className="text-doux">Aucun mouvement enregistré à cette date.</p>}
                {fin.collecte.map((c) => <div key={c.caisse_id} className="flex justify-between"><span>{c.nom}</span><b>{f(c.total)}</b></div>)}
                {fin.collecte.length > 0 && <div className="flex justify-between border-t border-bord pt-1"><span>Total collecté</span><b>{f(fin.total_collecte)}</b></div>}
                {fin.remise && <div className="flex justify-between"><span>Remis à {fin.remise.nom} (rang {fin.remise.rang})</span><b>{f(fin.remise.montant)}</b></div>}
                {fin.sorties.map((s, i) => <div key={i} className="flex justify-between"><span>{s.libelle} ({s.caisse})</span><b>− {f(s.montant)}</b></div>)}
              </div>
            </section>
          )}
          <Bloc titre="Divers" texte={r.divers} />
          <Bloc titre="Prochaine séance" texte={r.prochaine_seance} />
        </>)}
      </div>
    </Modal>
  );
}
