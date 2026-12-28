import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { creerActivite, LIBELLES_ACTIVITE, listerActivites, majActivite, supprimerActivite, type Activite, type StatutActivite } from './api';
import { dateFr, grouperParMois } from './calculs';
import { ACTIVITES_INITIALES, proposeInitiales } from './initiales';

const COULEUR: Record<StatutActivite, string> = { a_planifier: 'var(--c-doux)', en_preparation: 'var(--c-accent)', realisee: 'var(--c-secondaire)', annulee: 'var(--c-erreur)' };

/** Activités et calendrier : groupées par mois, « Date à fixer » en dernier. */
export function Activites() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<Activite[] | null>(null);
  const [edition, setEdition] = useState<Activite | 'nouvelle' | null>(null);
  const [aSupprimer, setASupprimer] = useState<Activite | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try { setListe(await listerActivites(client, assoc!.id)); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); setListe([]); }
  }, [client, assoc]);
  useEffect(() => { void charger(); }, [charger]);

  const f = (n: number) => formaterMontant(n, assoc!.devise);
  async function ajouterInitiales() {
    try { await creerActivite(client, assoc!.id, ACTIVITES_INITIALES); await charger(); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Ajout impossible.'); }
  }
  return (
    <section aria-label="Activités" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Activités et calendrier</h2>
        {ecriture && <button className="btn" onClick={() => setEdition('nouvelle')}>+ Nouvelle activité</button>}
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {liste && liste.length === 0 && !erreur && (
        <div className="carte flex flex-col items-center gap-3 text-center text-doux">
          <p>🌱 Aucune activité pour le moment.</p>
          {ecriture && proposeInitiales(assoc!.slug) && <button className="btn btn-doux" onClick={() => void ajouterInitiales()}>Ajouter les activités habituelles de l'association</button>}
        </div>
      )}
      {grouperParMois(liste ?? []).map((g) => (
        <div key={g.cle} className="flex flex-col gap-2" data-testid="groupe-mois">
          <h3 className="titre text-lg first-letter:uppercase">{g.titre}</h3>
          <ul className="flex flex-col gap-2">
            {g.items.map((a) => (
              <li key={a.id} className="carte flex flex-col gap-1" data-testid="activite">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-bold">{a.titre}</h4>
                  <span className="rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ background: COULEUR[a.statut] }}>{LIBELLES_ACTIVITE[a.statut]}</span>
                </div>
                <p className="text-sm text-doux">{[a.date ? dateFr(a.date) : null, a.lieu, a.responsable ? `Resp. ${a.responsable}` : null, a.budget !== null ? `Budget ${f(a.budget)}` : null].filter(Boolean).join(' · ') || 'Détails à préciser'}</p>
                {a.notes && <p className="whitespace-pre-wrap text-sm">{a.notes}</p>}
                {ecriture && (
                  <div className="flex gap-2 pt-1">
                    <button className="btn btn-doux" onClick={() => setEdition(a)}>Modifier</button>
                    <button className="btn btn-doux text-erreur" onClick={() => setASupprimer(a)}>Supprimer</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {edition && <FormActivite activite={edition === 'nouvelle' ? null : edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void charger(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette activité ?" libelle="Supprimer" message={`« ${aSupprimer.titre} » sera supprimée du calendrier.`}
        onOui={async () => { try { await supprimerActivite(client, aSupprimer.id); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); } setASupprimer(null); void charger(); }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );
}

function FormActivite({ activite, onClose, onSaved }: { activite: Activite | null; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [v, setV] = useState({ titre: activite?.titre ?? '', date: activite?.date ?? '', lieu: activite?.lieu ?? '', responsable: activite?.responsable ?? '', budget: activite?.budget ?? 0, statut: activite?.statut ?? 'a_planifier' as StatutActivite, notes: activite?.notes ?? '' });
  const { occupe, erreur, lancer } = useEnregistrer();
  const maj = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  function envoyer(e: FormEvent) {
    e.preventDefault();
    const ligne = { titre: v.titre.trim(), date: v.date || null, lieu: v.lieu.trim() || null, responsable: v.responsable.trim() || null, budget: v.budget > 0 ? v.budget : null, statut: v.statut, notes: v.notes.trim() || null };
    void lancer(async () => { if (activite) await majActivite(client, activite.id, ligne); else await creerActivite(client, assoc!.id, ligne); onSaved(); });
  }
  return (
    <Modal titre={activite ? "Modifier l'activité" : 'Nouvelle activité'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Titre"><input className="champ" required value={v.titre} onChange={maj('titre')} /></Champ>
        <div className="grid gap-3 sm:grid-cols-2">
          <Champ label="Date" aide="Vide = « Date à fixer »"><input className="champ" type="date" value={v.date} onChange={maj('date')} /></Champ>
          <Champ label="Statut"><select className="champ" value={v.statut} onChange={maj('statut')}>{(Object.keys(LIBELLES_ACTIVITE) as StatutActivite[]).map((s) => <option key={s} value={s}>{LIBELLES_ACTIVITE[s]}</option>)}</select></Champ>
          <Champ label="Lieu"><input className="champ" value={v.lieu} onChange={maj('lieu')} /></Champ>
          <Champ label="Responsable"><input className="champ" value={v.responsable} onChange={maj('responsable')} /></Champ>
        </div>
        <Champ label={`Budget (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={0} step={1} value={v.budget || ''} onChange={(e) => setV((x) => ({ ...x, budget: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} /></Champ>
        <Champ label="Notes"><textarea className="champ" rows={3} value={v.notes} onChange={maj('notes')} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
