import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Confirmation, Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { AVERTISSEMENT_DEMARCHES, MODELES_DEMARCHES } from '../association/modeles';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { creerEtape, listerEtapes, majEtape, supprimerEtape, type Etape } from './api';
import { dateFr, enRetard, parDossier, progression } from './calculs';
import { BarreAvancement } from './Projets';

/** Démarches administratives : listes à cocher par dossier, avec progression, échéances et notes. */
export function DemarchesPage() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [liste, setListe] = useState<Etape[] | null>(null);
  const [edition, setEdition] = useState<{ etape: Etape | null; dossier: string | null } | null>(null);
  const [aSupprimer, setASupprimer] = useState<Etape | null>(null);
  const [modele, setModele] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const charger = useCallback(async () => {
    try { setListe(await listerEtapes(client, assoc!.id)); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); setListe([]); }
  }, [client, assoc]);
  useEffect(() => { void charger(); }, [charger]);

  async function cocher(e: Etape) {
    setListe((l) => (l ?? []).map((x) => (x.id === e.id ? { ...x, fait: !x.fait } : x))); // affichage immédiat
    try { await majEtape(client, e.id, { fait: !e.fait }); } catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Enregistrement impossible.'); await charger(); }
  }
  async function ajouterModele(id: string) {
    const m = MODELES_DEMARCHES.find((x) => x.id === id)!;
    if ((liste ?? []).some((d) => d.dossier === m.titre)) { setErreur('Ce modèle est déjà dans votre liste.'); setModele(false); return; }
    const debut = (liste ?? []).reduce((max, d) => Math.max(max, d.ordre), 0);
    try { await creerEtape(client, assoc!.id, m.etapes.map((titre, i) => ({ titre, dossier: m.titre, ordre: debut + i + 1, echeance: null, fait: false, notes: null }))); setErreur(null); }
    catch (er) { setErreur(er instanceof ErreurMetier ? er.message : 'Ajout impossible.'); }
    setModele(false); await charger();
  }

  const dossiers = parDossier(liste ?? []);
  return (
    <section aria-label="Démarches" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Démarches administratives</h2>
        {ecriture && <button className="btn" onClick={() => setEdition({ etape: null, dossier: null })}>+ Nouvelle étape</button>}
      </div>
      <p role="note" className="text-xs text-doux">{AVERTISSEMENT_DEMARCHES}</p>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {liste && liste.length === 0 && !erreur && <div className="carte text-center text-doux">🌱 Aucune démarche pour le moment.</div>}
      {dossiers.map(({ dossier, etapes }) => {
        const p = progression(etapes);
        return (
          <div key={dossier} className="carte flex flex-col gap-2" data-testid="dossier">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="titre text-lg">{dossier}</h3>
              <span className="text-sm font-bold">{p.faites}/{p.total} · {p.pct} %</span>
            </div>
            <BarreAvancement pct={p.pct} titre={`Progression de ${dossier}`} />
            <ul className="flex flex-col divide-y divide-bord">
              {etapes.map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-2" data-testid="etape">
                  <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={e.fait} disabled={!ecriture} onChange={() => void cocher(e)} aria-label={`${e.titre} — fait`} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${e.fait ? 'text-doux line-through' : 'font-medium'}`}>{e.titre}</p>
                    {e.echeance && <p className="text-xs" style={enRetard(e.echeance, e.fait) ? { color: 'var(--c-erreur)', fontWeight: 700 } : { color: 'var(--c-doux)' }}>Échéance : {dateFr(e.echeance)}{enRetard(e.echeance, e.fait) ? ' (dépassée)' : ''}</p>}
                    {e.notes && <p className="whitespace-pre-wrap text-xs text-doux">{e.notes}</p>}
                  </div>
                  {ecriture && (
                    <div className="flex shrink-0 gap-1">
                      <button className="btn btn-doux px-3 text-sm" onClick={() => setEdition({ etape: e, dossier: e.dossier })} aria-label={`Modifier ${e.titre}`}>Modifier</button>
                      <button className="btn btn-doux px-3 text-sm text-erreur" onClick={() => setASupprimer(e)} aria-label={`Supprimer ${e.titre}`}>✕</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {ecriture && <button className="btn btn-doux self-start text-sm" onClick={() => setEdition({ etape: null, dossier })}>+ Ajouter une étape à ce dossier</button>}
          </div>
        );
      })}
      {ecriture && <button className="btn btn-doux" onClick={() => setModele(true)}>Ajouter un modèle de démarches</button>}
      {modele && (
        <Modal titre="Ajouter un modèle" onClose={() => setModele(false)}>
          <p className="mb-3 text-xs text-doux">{AVERTISSEMENT_DEMARCHES}</p>
          <ul className="flex flex-col gap-2">
            {MODELES_DEMARCHES.map((m) => (
              <li key={m.id}><button className="carte w-full text-left" style={{ minHeight: 44 }} onClick={() => void ajouterModele(m.id)}><span className="block font-medium">{m.titre}</span><span className="block text-xs text-doux">{m.reference} · {m.etapes.length} étapes</span></button></li>
            ))}
          </ul>
        </Modal>
      )}
      {edition && <FormEtape etape={edition.etape} dossierInitial={edition.dossier} dossiers={dossiers.map((d) => d.dossier)} prochainOrdre={(liste ?? []).reduce((m, d) => Math.max(m, d.ordre), 0) + 1} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void charger(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette étape ?" libelle="Supprimer" message={`« ${aSupprimer.titre} » sera retirée de la liste.`}
        onOui={async () => { try { await supprimerEtape(client, aSupprimer.id); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); } setASupprimer(null); void charger(); }}
        onNon={() => setASupprimer(null)} />}
    </section>
  );
}

function FormEtape({ etape, dossierInitial, dossiers, prochainOrdre, onClose, onSaved }: { etape: Etape | null; dossierInitial: string | null; dossiers: string[]; prochainOrdre: number; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [v, setV] = useState({ titre: etape?.titre ?? '', dossier: dossierInitial ?? '', echeance: etape?.echeance ?? '', notes: etape?.notes ?? '' });
  const { occupe, erreur, lancer } = useEnregistrer();
  const maj = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  function envoyer(e: FormEvent) {
    e.preventDefault();
    const base = { titre: v.titre.trim(), dossier: v.dossier.trim() || null, echeance: v.echeance || null, notes: v.notes.trim() || null };
    void lancer(async () => { if (etape) await majEtape(client, etape.id, base); else await creerEtape(client, assoc!.id, { ...base, ordre: prochainOrdre, fait: false }); onSaved(); });
  }
  return (
    <Modal titre={etape ? "Modifier l'étape" : 'Nouvelle étape'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Étape à réaliser"><input className="champ" required value={v.titre} onChange={maj('titre')} /></Champ>
        <Champ label="Dossier" aide="Ex. : Légalisation de l'association. Écrivez un nouveau nom pour créer un dossier."><input className="champ" list="dossiers-existants" value={v.dossier} onChange={maj('dossier')} /></Champ>
        <datalist id="dossiers-existants">{dossiers.map((d) => <option key={d} value={d} />)}</datalist>
        <Champ label="Échéance"><input className="champ" type="date" value={v.echeance} onChange={maj('echeance')} /></Champ>
        <Champ label="Notes"><textarea className="champ" rows={3} value={v.notes} onChange={maj('notes')} /></Champ>
        <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
