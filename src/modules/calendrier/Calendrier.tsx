import { useState } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { enteteDe } from '../export/api';
import { telecharger } from '../export/telecharger';
import { lienWhatsApp } from '../seance/partage';
import { LIBELLE_CATEGORIE, type Categorie, type Evenement, type ItemAgenda } from './agenda';
import { ecarterOccurrence, supprimerEvenement } from './api';
import { dateLongue, heureFr, jourMois, moisAnnee, quand } from './dates';
import { FormEvenement } from './FormEvenement';
import { messageRappel, agendaIcs } from './rappels';
import { useAgenda } from './useAgenda';

const COULEUR: Record<Categorie, string> = {
  seance: 'var(--c-principale)', reunion: 'var(--c-principale)', activite: 'var(--c-accent)', autre: 'var(--c-principale)', tour: 'var(--c-accent)',
  emprunt: 'var(--c-doux)', projet: 'var(--c-secondaire)', demarche: 'var(--c-doux)', exercice: 'var(--c-secondaire)', objectif: 'var(--c-accent)', mandat: 'var(--c-principale)',
};

/** Pastille de date + titre + détail d'un élément de l'agenda. */
export function LigneAgenda({ i, auJour, actions }: { i: ItemAgenda; auJour: string; actions?: React.ReactNode }) {
  const { jour, mois } = jourMois(i.date);
  return (
    <li className="carte flex items-start gap-3 py-3" data-testid="item-agenda" style={{ borderLeft: `6px solid ${i.retard ? 'var(--c-erreur)' : COULEUR[i.categorie]}` }}>
      <div className="w-12 shrink-0 text-center leading-tight" aria-hidden="true">
        <p className="titre text-2xl">{jour}</p><p className="text-xs uppercase text-doux">{mois}</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{i.titre}</p>
        <p className="text-sm text-doux">
          <span style={i.retard ? { color: 'var(--c-erreur)', fontWeight: 600 } : undefined}>{i.retard ? quand(i.date, auJour) : `${dateLongue(i.date)} · ${quand(i.date, auJour)}`}</span>
          {i.heure ? ` · ${heureFr(i.heure)}` : ''}
        </p>
        {i.detail && <p className="text-sm text-doux">{i.detail}</p>}
        <p className="pt-1"><span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium">{LIBELLE_CATEGORIE[i.categorie]}{i.serie ? ' · se répète' : ''}</span></p>
        {actions}
      </div>
    </li>
  );
}

/** Calendrier : tout ce qui est daté dans l'association, avec rappel WhatsApp et export vers l'agenda du téléphone. */
export function Calendrier() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const { items, evenements, partiel, auJour, recharger } = useAgenda(365);
  const [edition, setEdition] = useState<Evenement | 'nouveau' | null>(null);
  const [aEcarter, setAEcarter] = useState<ItemAgenda | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  async function retirer(i: ItemAgenda, toutelaSerie: boolean) {
    const e = evenements.find((x) => x.id === i.evenementId); if (!e) return;
    setOccupe(true); setErreur(null);
    try { if (toutelaSerie) await supprimerEvenement(client, e.id); else await ecarterOccurrence(client, e, i.date); setAEcarter(null); await recharger(); }
    catch (x) { setErreur(x instanceof ErreurMetier ? x.message : 'Suppression impossible.'); }
    setOccupe(false);
  }
  async function exporter() {
    const e = await enteteDe(assoc!);
    telecharger(`${assoc!.slug}_calendrier.ics`, agendaIcs(items ?? [], e.nom), 'text/calendar;charset=utf-8');
  }

  const retards = (items ?? []).filter((i) => i.retard);
  const parMois = new Map<string, ItemAgenda[]>();
  for (const i of (items ?? []).filter((x) => !x.retard)) { const k = moisAnnee(i.date); parMois.set(k, [...(parMois.get(k) ?? []), i]); }

  const actions = (i: ItemAgenda) => {
    const rdv = !!i.evenementId;
    const rappelable = !i.retard && ['seance', 'reunion', 'activite', 'autre', 'tour'].includes(i.categorie);
    if (!ecriture || (!rdv && !rappelable)) return null;
    return (
      <div className="flex flex-wrap gap-2 pt-2">
        {rappelable && <a className="btn btn-doux" target="_blank" rel="noopener noreferrer" href={lienWhatsApp(messageRappel(assoc!.nom, i, auJour))}>Rappel WhatsApp</a>}
        {rdv && <button className="btn btn-doux" onClick={() => setEdition(evenements.find((e) => e.id === i.evenementId) ?? null)}>Modifier</button>}
        {rdv && <button className="text-sm text-erreur underline" style={{ minHeight: 44 }} onClick={() => setAEcarter(i)}>Supprimer</button>}
      </div>
    );
  };

  return (
    <section aria-label="Calendrier" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="titre text-xl">Calendrier</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-doux" onClick={() => void exporter()} disabled={!items?.length}>Ajouter à mon agenda</button>
          {ecriture && <button className="btn" onClick={() => setEdition('nouveau')}>+ Rendez-vous</button>}
        </div>
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {partiel && <p role="status" className="text-sm text-doux">Certaines informations n'ont pas pu être chargées (connexion ?). Le calendrier peut être incomplet.</p>}
      {items === null && <p className="text-doux">Chargement…</p>}
      {items && items.length === 0 && (
        <div className="carte flex flex-col items-center gap-3 text-center text-doux" data-testid="calendrier-vide">
          <p>🌱 Rien de prévu pour le moment.</p>
          {ecriture && <button className="btn btn-doux" onClick={() => setEdition('nouveau')}>Ajouter la prochaine séance</button>}
        </div>
      )}
      {retards.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="agenda-retard">
          <h3 className="titre text-lg text-erreur">À rattraper</h3>
          <ul className="flex flex-col gap-2">{retards.map((i) => <LigneAgenda key={i.cle} i={i} auJour={auJour} />)}</ul>
        </div>
      )}
      {[...parMois].map(([mois, l]) => (
        <div key={mois} className="flex flex-col gap-2" data-testid="agenda-mois">
          <h3 className="titre text-lg first-letter:uppercase">{mois}</h3>
          <ul className="flex flex-col gap-2">{l.map((i) => <LigneAgenda key={i.cle} i={i} auJour={auJour} actions={actions(i)} />)}</ul>
        </div>
      ))}
      <p className="text-xs text-doux">Les rappels apparaissent sur le tableau de bord dans les 7 jours qui précèdent (60 jours pour la fin du mandat du bureau). « Rappel WhatsApp » ouvre WhatsApp avec un message prêt : rien n'est envoyé sans votre accord.</p>
      {edition && <FormEvenement evenement={edition === 'nouveau' ? null : edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void recharger(); }} />}
      {aEcarter && (aEcarter.serie
        ? (
          <Modal titre="Supprimer ce rendez-vous répété" onClose={() => setAEcarter(null)}>
            <p className="text-sm">« {aEcarter.titre} » se répète. Que voulez-vous retirer ?</p>
            {erreur && <p role="alert" className="mt-3 text-sm font-medium text-erreur">{erreur}</p>}
            <div className="mt-5 flex flex-col gap-3">
              <button className="btn" disabled={occupe} onClick={() => void retirer(aEcarter, false)}>Seulement le {dateLongue(aEcarter.date)}</button>
              <button className="btn" style={{ background: 'var(--c-erreur)' }} disabled={occupe} onClick={() => void retirer(aEcarter, true)}>Toute la série</button>
              <button className="btn btn-doux" onClick={() => setAEcarter(null)}>Annuler</button>
            </div>
          </Modal>
        ) : (
          <Confirmation titre="Supprimer ce rendez-vous" libelle="Supprimer" danger occupe={occupe} erreur={erreur} message={`Supprimer « ${aEcarter.titre} » du ${dateLongue(aEcarter.date)} ?`}
            onOui={() => void retirer(aEcarter, true)} onNon={() => setAEcarter(null)} />
        ))}
    </section>
  );
}
