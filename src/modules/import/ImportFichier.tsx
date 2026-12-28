import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { useCaisses } from '../association/useCaisses';
import { versCsv } from '../export/csv';
import { telecharger } from '../export/telecharger';
import { listerMembres } from '../membres/api';
import { aImporter, analyserMembres, analyserVersements, CHAMPS_MEMBRES, CHAMPS_VERSEMENTS, detecterColonnes, lireDate, resumer, type ContexteVersements, type Correspondance, type LigneAnalysee } from './analyse';
import { contexteVersements, importerMembres, importerVersements, MAX_LIGNES } from './api';
import { lireFichier } from './lecture';
import { aujourdHui } from '../calendrier/dates';

export type ModeImport = 'membres' | 'versements';
const TITRES: Record<ModeImport, string> = { membres: 'Importer des membres', versements: 'Importer des versements passés' };

/** Bouton + fenêtre d'import (réservé à la responsable). */
export function BoutonImport({ mode, libelle, onDone, className = 'btn btn-doux' }: { mode: ModeImport; libelle?: string; onDone?: (msg: string) => void; className?: string }) {
  const { ecriture } = useDonnees();
  const [ouvert, setOuvert] = useState(false);
  if (!ecriture) return null;
  return (<>
    <button className={className} onClick={() => setOuvert(true)}>{libelle ?? `${TITRES[mode]} (Excel / CSV)`}</button>
    {ouvert && <ImportFichier mode={mode} onClose={() => setOuvert(false)} onDone={(m) => { setOuvert(false); onDone?.(m); }} />}
  </>);
}

function ImportFichier({ mode, onClose, onDone }: { mode: ModeImport; onClose: () => void; onDone: (msg: string) => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const { caisses } = useCaisses(assoc!.id);
  const champs = mode === 'membres' ? CHAMPS_MEMBRES : CHAMPS_VERSEMENTS;
  const [nom, setNom] = useState('');
  const [grille, setGrille] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Correspondance>({});
  const [caisseDefaut, setCaisseDefaut] = useState('');
  const [ctxMembres, setCtxMembres] = useState<{ nom: string; telephone: string | null }[] | null>(null);
  const [ctxVers, setCtxVers] = useState<Omit<ContexteVersements, 'caisseParDefaut'> | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  const colDate = map.date ?? null;
  const dateMin = useMemo(() => {
    if (mode !== 'versements' || !grille || colDate === null) return null;
    const d = grille.slice(1).map((l) => lireDate(l[colDate] ?? '')).filter((x): x is string => !!x).sort();
    return d[0] ?? null;
  }, [mode, grille, colDate]);

  useEffect(() => {
    if (!grille) return;
    void (async () => {
      try {
        if (mode === 'membres') setCtxMembres((await listerMembres(client, assoc!.id)).map((m) => ({ nom: m.nom, telephone: m.telephone })));
        else if (caisses) setCtxVers(await contexteVersements(client, assoc!.id, caisses, dateMin));
      } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Impossible de comparer avec les données existantes. Vérifiez votre connexion.'); }
    })();
  }, [client, assoc, mode, grille, caisses, dateMin]);

  const analyse: LigneAnalysee<unknown>[] | null = useMemo(() => {
    if (!grille) return null;
    if (champs.some((c) => c.requis && map[c.cle] == null)) return null;
    if (mode === 'membres') return ctxMembres ? analyserMembres(grille, map, { existants: ctxMembres, qualites: assoc!.qualites }) : null;
    return ctxVers ? analyserVersements(grille, map, { ...ctxVers, caisseParDefaut: caisseDefaut || null }, aujourdHui()) : null;
  }, [grille, map, mode, ctxMembres, ctxVers, caisseDefaut, champs, assoc]);

  async function choisir(f: File | undefined) {
    if (!f) return;
    setErreur(null); setGrille(null); setCtxMembres(null); setCtxVers(null);
    try {
      const g = await lireFichier(f);
      const lignes = g.length - 1;
      if (g.length < 2 || g[0].every((c) => c === '')) throw new Error("Le fichier est vide ou sa première ligne (les titres des colonnes) est vide.");
      if (lignes > MAX_LIGNES) throw new Error(`Le fichier a ${lignes} lignes : l'import est limité à ${MAX_LIGNES} lignes à la fois. Découpez-le en plusieurs fichiers.`);
      setNom(f.name); setGrille(g); setMap(detecterColonnes(g[0], champs));
    } catch (e) { setErreur(e instanceof Error ? e.message : 'Fichier illisible.'); }
  }
  function modele() {
    const ex: (string | number)[][] = mode === 'membres'
      ? [['Nom', 'Prénom', 'Téléphone', 'Qualité', "Date d'adhésion"], ['Ngo', 'Marie', '670 11 22 33', assoc!.qualites[0] ?? 'Membre active', '01/02/2025']]
      : [['Date', 'Membre', 'Caisse', 'Montant', 'Libellé'], ['14/03/2026', 'Marie Ngo', (caisses ?? []).find((c) => c.type !== 'amendes')?.nom ?? 'Cotisation', 5000, '']];
    telecharger(`modele_import_${mode}.csv`, versCsv(ex[0] as string[], ex.slice(1)));
  }
  async function lancer() {
    if (!analyse) return;
    setOccupe(true); setErreur(null);
    try {
      const n = mode === 'membres'
        ? await importerMembres(client, assoc!.id, aImporter(analyse as LigneAnalysee<never>[]))
        : await importerVersements(client, assoc!.id, aImporter(analyse as LigneAnalysee<never>[]), nom);
      onDone(mode === 'membres' ? `${n} membre${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''} depuis « ${nom} ».` : `${n} versement${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''} depuis « ${nom} ».`);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : "L'import a échoué : rien n'a été ajouté. Vérifiez votre connexion."); }
    setOccupe(false);
  }

  const r = analyse ? resumer(analyse) : null;
  const manque = champs.filter((c) => c.requis && map[c.cle] == null);
  const caissesOuvertes = (caisses ?? []).filter((c) => c.active && c.type !== 'amendes' && !c.cloturee_le);
  const pasDeCaisse = mode === 'versements' && map.caisse == null && !caisseDefaut;
  const probleme = (analyse ?? []).filter((x) => x.statut !== 'ok');
  const unite = mode === 'membres' ? 'membre' : 'versement';

  return (
    <Modal plein titre={TITRES[mode]} onClose={onClose}>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-10" data-testid="import">
        <section className="flex flex-col gap-2">
          <p className="text-sm text-doux">
            {mode === 'membres'
              ? "Choisissez votre liste de membres (Excel .xlsx ou CSV). La première ligne doit contenir les titres des colonnes. Les membres déjà présentes (même nom ou même numéro) sont repérées et ne sont pas ajoutées une deuxième fois."
              : "Choisissez un fichier de versements passés (Excel .xlsx ou CSV) : une ligne par versement, avec la date, le nom de la membre, la caisse et le montant. Les membres doivent déjà exister. Un versement déjà enregistré n'est pas ajouté une deuxième fois."}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="btn cursor-pointer">Choisir un fichier
              <input type="file" className="sr-only" accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { void choisir(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <button className="text-sm underline" style={{ minHeight: 44 }} onClick={modele}>Télécharger un modèle</button>
            {nom && <span className="text-sm text-doux">{nom}</span>}
          </div>
        </section>
        {erreur && <p role="alert" className="text-sm font-medium text-erreur">{erreur}</p>}

        {grille && (
          <section className="flex flex-col gap-3">
            <h3 className="titre text-lg">Colonnes reconnues</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {champs.map((c) => (
                <label key={c.cle} className="flex flex-col gap-1 text-sm font-medium">{c.libelle}{c.requis ? ' *' : ''}
                  <select className="champ" value={map[c.cle] ?? ''} onChange={(e) => setMap((m) => ({ ...m, [c.cle]: e.target.value === '' ? null : Number(e.target.value) }))}>
                    <option value="">— aucune —</option>
                    {grille[0].map((h, i) => <option key={i} value={i}>{h || `(colonne ${i + 1})`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {mode === 'versements' && map.caisse == null && (
              <label className="flex flex-col gap-1 text-sm font-medium">Caisse pour toutes les lignes *
                <select className="champ" value={caisseDefaut} onChange={(e) => setCaisseDefaut(e.target.value)}>
                  <option value="">— choisir —</option>
                  {caissesOuvertes.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </label>
            )}
            {manque.length > 0 && <p role="status" className="text-sm text-erreur">Indiquez la colonne : {manque.map((c) => c.libelle).join(', ')}.</p>}
            {pasDeCaisse && manque.length === 0 && <p role="status" className="text-sm text-erreur">Choisissez la caisse concernée, ou indiquez la colonne « Caisse ».</p>}
          </section>
        )}

        {grille && manque.length === 0 && !analyse && !erreur && <p className="text-doux">Vérification en cours…</p>}
        {r && analyse && (
          <section className="flex flex-col gap-3" data-testid="apercu-import">
            <h3 className="titre text-lg">Ce qui va se passer</h3>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="carte py-3"><p className="titre text-2xl" data-testid="nb-ok">{r.ok}</p><p className="text-xs text-doux">{unite}{r.ok > 1 ? 's' : ''} à ajouter</p></div>
              <div className="carte py-3"><p className="titre text-2xl" data-testid="nb-doublons">{r.doublons}</p><p className="text-xs text-doux">déjà présent{r.doublons > 1 ? 's' : ''}, ignoré{r.doublons > 1 ? 's' : ''}</p></div>
              <div className="carte py-3" style={r.erreurs ? { borderColor: 'var(--c-erreur)' } : undefined}><p className="titre text-2xl" data-testid="nb-erreurs">{r.erreurs}</p><p className="text-xs text-doux">à corriger</p></div>
            </div>
            {probleme.length > 0 && (
              <details open={r.erreurs > 0} className="carte">
                <summary className="cursor-pointer text-sm font-medium" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Lignes ignorées ou à corriger ({probleme.length})</summary>
                <ul className="flex flex-col gap-1 pt-2 text-sm" data-testid="lignes-probleme">
                  {probleme.slice(0, 60).map((x) => (
                    <li key={x.ligne} style={{ color: x.statut === 'erreur' ? 'var(--c-erreur)' : undefined }}>
                      <b>Ligne {x.ligne}</b> · {x.brut.filter(Boolean).slice(0, 3).join(' · ')} — {x.message}
                    </li>
                  ))}
                  {probleme.length > 60 && <li className="text-doux">… et {probleme.length - 60} autres.</li>}
                </ul>
              </details>
            )}
            {r.erreurs > 0 && r.ok > 0 && <p className="text-sm text-doux">Les lignes à corriger ne seront pas importées. Corrigez-les dans votre fichier et importez-le de nouveau : ce qui est déjà ajouté sera reconnu et ignoré.</p>}
            <p className="text-xs text-doux">Tout est ajouté d'un seul coup : si quelque chose échoue, rien n'est modifié.{mode === 'versements' ? ' Chaque versement importé est ensuite modifiable ou supprimable dans le journal de la trésorerie.' : ''}</p>
            <button className="btn" disabled={occupe || r.ok === 0} onClick={() => void lancer()}>
              {occupe ? 'Import en cours…' : r.ok === 0 ? `Aucun ${unite} à ajouter` : `Importer ${r.ok} ${unite}${r.ok > 1 ? 's' : ''}`}
            </button>
          </section>
        )}
      </div>
    </Modal>
  );
}
