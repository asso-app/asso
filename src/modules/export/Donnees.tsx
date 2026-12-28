import { useRef, useState } from 'react';
import { BoutonImport } from '../import/ImportFichier';
import { Confirmation } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import type { Association } from '../association/types';
import { ErreurMetier } from '../association/api';
import { useCaisses } from '../association/useCaisses';
import { exporterSauvegarde, lireSauvegarde, restaurerSauvegarde, type Sauvegarde } from './api';
import { versCsv } from './csv';
import { EXPORTS, nomFichier } from './jeux';
import { telecharger } from './telecharger';

const LIBELLES_LISTES: Record<string, string> = { caisses: 'caisses', membres: 'membres', inscriptions: 'inscriptions', seances: 'séances', emprunts: 'emprunts', types_amende: 'types d’amende', amendes: 'amendes', operations: 'opérations', tours: 'tours', presences: 'présences', activites: 'activités', projets: 'projets', demarches: 'démarches' };

/** Réglages › Données : exports CSV, sauvegarde complète, restauration. Responsable seulement. */
export function Donnees({ assoc, surRestauration }: { assoc: Association; surRestauration: () => void }) {
  const { client } = useDonnees();
  const { caisses } = useCaisses(assoc.id);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [aRestaurer, setARestaurer] = useState<Sauvegarde | null>(null);
  const [restaure, setRestaure] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);

  async function csv(id: string) {
    const def = EXPORTS.find((x) => x.id === id)!;
    setOccupe(id); setErreur(null); setMessage(null);
    try {
      const jeu = await def.charger(client, assoc, caisses ?? []);
      telecharger(nomFichier(assoc.slug, jeu.fichier, 'csv'), versCsv(jeu.colonnes, jeu.lignes));
      setMessage(`${def.titre} : ${jeu.lignes.length} ligne${jeu.lignes.length > 1 ? 's' : ''} exportée${jeu.lignes.length > 1 ? 's' : ''}.`);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Export impossible. Vérifiez votre connexion.'); }
    setOccupe(null);
  }
  async function sauvegarder() {
    setOccupe('sauvegarde'); setErreur(null); setMessage(null);
    try {
      const s = await exporterSauvegarde(client, assoc.id);
      telecharger(nomFichier(assoc.slug, 'sauvegarde', 'json'), JSON.stringify(s, null, 1), 'application/json');
      setMessage('Sauvegarde téléchargée. Conservez-la en lieu sûr : elle contient toutes les données de l’association (sans les codes secrets).');
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Sauvegarde impossible. Vérifiez votre connexion.'); }
    setOccupe(null);
  }
  async function choisir(f: File | undefined) {
    setErreur(null); setMessage(null);
    if (!f) return;
    try { setARestaurer(lireSauvegarde(await f.text(), assoc.id)); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Fichier illisible.'); }
    if (fichier.current) fichier.current.value = '';
  }
  async function restaurer() {
    if (!aRestaurer) return;
    setRestaure(true); setErreur(null);
    try {
      const n = await restaurerSauvegarde(client, assoc.id, aRestaurer);
      setARestaurer(null); surRestauration();
      setMessage(`Restauration terminée : ${Object.entries(n).map(([k, v]) => `${v} ${LIBELLES_LISTES[k] ?? k}`).join(', ')}. Les codes des membres sont conservés ; générez-en un pour les membres nouvellement recréées.`);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Restauration impossible : rien n’a été modifié.'); setARestaurer(null); }
    setRestaure(false);
  }
  const resume = aRestaurer ? Object.entries(LIBELLES_LISTES).map(([k, l]) => `${(aRestaurer[k] as unknown[] | undefined)?.length ?? 0} ${l}`).join(', ') : '';

  return (
    <div className="flex flex-col gap-5">
      {message && <p role="status" className="carte border-principale text-sm font-medium text-principale">{message}</p>}
      {erreur && <p role="alert" className="text-sm font-medium text-erreur">{erreur}</p>}

      <section className="flex flex-col gap-2" aria-label="Exports CSV">
        <h3 className="titre text-base">Exports pour Excel (CSV)</h3>
        <p className="text-xs text-doux">Un fichier par liste, séparé par des points-virgules, qui s'ouvre directement dans Excel avec les accents.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {EXPORTS.map((x) => <button key={x.id} className="btn btn-doux justify-start text-left" disabled={occupe !== null} onClick={() => void csv(x.id)}>{occupe === x.id ? 'Export…' : x.titre}</button>)}
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-label="Importer depuis Excel">
        <h3 className="titre text-base">Importer depuis Excel ou CSV</h3>
        <p className="text-xs text-doux">Reprenez une liste de membres ou des versements passés tenus sur un tableur. Un aperçu vous montre ce qui sera ajouté avant toute écriture.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <BoutonImport mode="membres" libelle="Importer des membres" className="btn btn-doux justify-start text-left" onDone={setMessage} />
          <BoutonImport mode="versements" libelle="Importer des versements passés" className="btn btn-doux justify-start text-left" onDone={setMessage} />
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-label="Sauvegarde">
        <h3 className="titre text-base">Sauvegarde complète</h3>
        <p className="text-xs text-doux">Un seul fichier avec tout : réglages, membres, caisses, opérations, séances, projets… Les codes secrets n'y figurent pas.</p>
        <button className="btn" disabled={occupe !== null} onClick={() => void sauvegarder()}>{occupe === 'sauvegarde' ? 'Préparation…' : 'Télécharger la sauvegarde'}</button>
      </section>

      <section className="flex flex-col gap-2" aria-label="Restauration">
        <h3 className="titre text-base">Restaurer une sauvegarde</h3>
        <p className="text-xs text-doux">Remplace toutes les données actuelles par celles du fichier. Seule une sauvegarde de cette association est acceptée. Téléchargez d'abord une sauvegarde de l'état actuel.</p>
        <input ref={fichier} type="file" accept="application/json,.json" className="sr-only" id="fichier-sauvegarde" onChange={(e) => void choisir(e.target.files?.[0])} />
        <label htmlFor="fichier-sauvegarde" className="btn btn-doux cursor-pointer text-erreur">Choisir un fichier de sauvegarde…</label>
      </section>

      {aRestaurer && (
        <Confirmation danger titre="Restaurer cette sauvegarde ?" libelle="Remplacer mes données" occupe={restaure}
          message={`Sauvegarde du ${new Date(aRestaurer.date).toLocaleString('fr-FR')} : ${resume}. TOUTES les données actuelles de l'association seront remplacées par celles de ce fichier (les opérations, membres et rapports saisis depuis cette date seront perdus). Si quelque chose ne va pas, rien n'est modifié.`}
          onOui={() => void restaurer()} onNon={() => setARestaurer(null)} />
      )}
    </div>
  );
}
