import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { creerProjet, LIBELLES_PROJET, listerProjets, majProjet, supprimerProjet, type Projet, type StatutProjet } from './api';
import { dateFr } from './calculs';
import { PROJETS_INITIAUX, proposeInitiales } from './initiales';

export function BarreAvancement({ pct, titre }: { pct: number; titre: string }) {
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-bord" role="img" aria-label={`${titre} : ${pct} %`}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--c-principale)' }} />
    </div>
  );
}

/** Projets : cartes avec objectif, responsable, budget, échéance et barre d'avancement. */
export function Projets() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<Projet[] | null>(null);
  const [edition, setEdition] = useState<Projet | 'nouveau' | null>(null);
  const [aSupprimer, setASupprimer] = useState<Projet | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const charger = useCallback(async () => {
    try { setListe(await listerProjets(client, assoc!.id)); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); setListe([]); }
  }, [client, assoc]);
  useEffect(() => { void charger(); }, [charger]);
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  return (
    <section aria-label="Projets" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Projets</h2>
        {ecriture && <button className="btn" onClick={() => setEdition('nouveau')}>+ Nouveau projet</button>}
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {liste && liste.length === 0 && !erreur && (
        <div className="carte flex flex-col items-center gap-3 text-center text-doux">
          <p>🌱 Aucun projet pour le moment.</p>
          {ecriture && proposeInitiales(assoc!.slug) && <button className="btn btn-doux" onClick={() => void creerProjet(client, assoc!.id, PROJETS_INITIAUX).then(charger).catch((e) => setErreur(e instanceof ErreurMetier ? e.message : 'Ajout impossible.'))}>Ajouter le projet de l'association</button>}
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {(liste ?? []).map((p) => (
          <li key={p.id} className="carte flex flex-col gap-2" data-testid="projet">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="titre text-lg">{p.titre}</h3>
              <span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium">{LIBELLES_PROJET[p.statut]}</span>
            </div>
            {p.objectif && <p className="whitespace-pre-wrap text-sm">{p.objectif}</p>}
            <p className="text-sm text-doux">{[p.responsable ? `Resp. ${p.responsable}` : null, p.budget !== null ? `Budget ${f(p.budget)}` : null, p.echeance ? `Échéance ${dateFr(p.echeance)}` : null].filter(Boolean).join(' · ') || 'Détails à préciser'}</p>
            <div className="flex items-center gap-3"><div className="flex-1"><BarreAvancement pct={p.avancement} titre="Avancement" /></div><b className="text-sm">{p.avancement} %</b></div>
            {ecriture && (
              <div className="flex gap-2 pt-1">
                <button className="btn btn-doux" onClick={() => setEdition(p)}>Modifier</button>
                <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(p)}>Supprimer</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {edition && <FormProjet projet={edition === 'nouveau' ? null : edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void charger(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer ce projet ?" libelle="Supprimer" message={`Le projet « ${aSupprimer.titre} » sera supprimé.`}
        onOui={async () => { try { await supprimerProjet(client, aSupprimer.id); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); } setASupprimer(null); void charger(); }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );
}

function FormProjet({ projet, onClose, onSaved }: { projet: Projet | null; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [v, setV] = useState({ titre: projet?.titre ?? '', objectif: projet?.objectif ?? '', responsable: projet?.responsable ?? '', budget: projet?.budget ?? 0, echeance: projet?.echeance ?? '', avancement: projet?.avancement ?? 0, statut: projet?.statut ?? 'idee' as StatutProjet });
  const { occupe, erreur, lancer } = useEnregistrer();
  const maj = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  function envoyer(e: FormEvent) {
    e.preventDefault();
    const ligne = { titre: v.titre.trim(), objectif: v.objectif.trim() || null, responsable: v.responsable.trim() || null, budget: v.budget > 0 ? v.budget : null, echeance: v.echeance || null, avancement: v.avancement, statut: v.statut };
    void lancer(async () => { if (projet) await majProjet(client, projet.id, ligne); else await creerProjet(client, assoc!.id, ligne); onSaved(); });
  }
  return (
    <Modal titre={projet ? 'Modifier le projet' : 'Nouveau projet'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Titre"><input className="champ" required value={v.titre} onChange={maj('titre')} /></Champ>
        <Champ label="Objectif"><textarea className="champ" rows={3} value={v.objectif} onChange={maj('objectif')} /></Champ>
        <div className="grid gap-3 sm:grid-cols-2">
          <Champ label="Responsable"><input className="champ" value={v.responsable} onChange={maj('responsable')} /></Champ>
          <Champ label="Statut"><select className="champ" value={v.statut} onChange={maj('statut')}>{(Object.keys(LIBELLES_PROJET) as StatutProjet[]).map((s) => <option key={s} value={s}>{LIBELLES_PROJET[s]}</option>)}</select></Champ>
          <Champ label={`Budget (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={0} step={1} value={v.budget || ''} onChange={(e) => setV((x) => ({ ...x, budget: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} /></Champ>
          <Champ label="Échéance"><input className="champ" type="date" value={v.echeance} onChange={maj('echeance')} /></Champ>
        </div>
        <Champ label={`Avancement : ${v.avancement} %`}><input type="range" min={0} max={100} step={5} value={v.avancement} onChange={(e) => setV((x) => ({ ...x, avancement: Number(e.target.value) }))} className="h-11 w-full" /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
