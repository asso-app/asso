import { useCallback, useEffect, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { Confirmation, Modal } from '../../components/Modal';
import { BoutonImport } from '../import/ImportFichier';
import { JaugeObjectif } from '../association/JaugeObjectif';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import type { Caisse } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { useCaisses } from '../association/useCaisses';
import { listerMembres, type Membre } from '../membres/api';
import {
  ajouterTour, epargneMembres, listerOperations, listerTours, majTour, reordonnerTours, supprimerOperation, supprimerTour,
  totauxCaisses, totauxJournal, type FiltreJournal, type LigneEpargne, type Operation, type Tour, type TotalCaisse,
} from './api';
import { Amendes } from './Amendes';
import { Emprunts } from './Emprunts';
import { FormOperation } from './FormOperation';
import { NouvelleCaisse } from '../seance/NouvelleCaisse';
import { ClotureCaisse } from '../exercice/ClotureCaisse';
import { Exercices } from '../exercice/Exercices';

import { dateFr } from './EmpruntCarte';

/** Onglet Trésorerie : soldes, classement de la tontine, épargne par membre, journal. */
export function Tresorerie() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const { caisses, recharger: rechargerCaisses } = useCaisses(assoc!.id);
  const [nouvelleCaisse, setNouvelleCaisse] = useState(false);
  const [msgImport, setMsgImport] = useState<string | null>(null);
  const [aCloturer, setACloturer] = useState<TotalCaisse | null>(null);
  const [membres, setMembres] = useState<Membre[]>([]);
  const [totaux, setTotaux] = useState<TotalCaisse[] | null>(null);
  const [version, setVersion] = useState(0); // incrémenté après chaque écriture : tout se recharge
  const [erreur, setErreur] = useState<string | null>(null);

  const rafraichir = useCallback(() => { setVersion((v) => v + 1); void rechargerCaisses(); }, [rechargerCaisses]);
  useEffect(() => {
    void (async () => {
      try { const [m, t] = await Promise.all([listerMembres(client, assoc!.id), totauxCaisses(client, assoc!.id)]); setMembres(m); setTotaux(t); setErreur(null); }
      catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
    })();
  }, [client, assoc, version]);

  if (erreur) return <p role="alert" className="text-erreur">{erreur}</p>;
  if (!totaux || !caisses) return <p className="text-doux">Chargement…</p>;
  const total = totaux.reduce((s, t) => s + t.solde, 0);
  const actives = caisses.filter((c) => c.active);

  return (
    <div className="flex flex-col gap-6">
      {msgImport && <p role="status" className="carte border-principale text-sm font-medium text-principale">{msgImport}</p>}
      <section aria-label="Soldes" className="grid gap-3 sm:grid-cols-2">
        <div className="carte-solde sm:col-span-2">
          <p className="text-xs opacity-90">Solde total</p>
          <p className="titre text-3xl" data-testid="solde-total">{formaterMontant(total, assoc!.devise)}</p>
        </div>
        {totaux.map((t) => (
          <div key={t.caisse_id} className="carte" style={{ borderLeft: `6px solid ${t.couleur}` }} data-testid="carte-caisse">
            <p className="font-bold">{t.nom}</p>
            <p className="titre text-2xl">{formaterMontant(t.solde, assoc!.devise)}</p>
            <p className="text-xs text-doux">Entrées {formaterMontant(t.entrees, assoc!.devise)} · Sorties {formaterMontant(t.sorties, assoc!.devise)}</p>
            <JaugeObjectif caisse={caisses.find((c) => c.id === t.caisse_id)} solde={t.solde} devise={assoc!.devise} couleur={t.couleur} />
            {ecriture && t.type !== 'amendes' && <button className="mt-1 text-sm underline" style={{ minHeight: 44 }} onClick={() => setACloturer(t)}>Clôturer cette caisse</button>}
          </div>
        ))}
        {ecriture && <button className="btn btn-doux sm:col-span-2" onClick={() => setNouvelleCaisse(true)}>+ Nouvelle caisse</button>}
        <BoutonImport mode="versements" libelle="Importer des versements passés (Excel / CSV)" className="btn btn-doux sm:col-span-2" onDone={(m) => { setMsgImport(m); rafraichir(); }} />
      </section>
      <Exercices caisses={caisses} totaux={totaux} version={version} onChange={rafraichir} />
      {actives.filter((c) => c.type === 'tontine').map((c) => <Classement key={c.id + version} caisse={c} membres={membres} onChange={rafraichir} />)}
      {actives.filter((c) => c.type === 'epargne').map((c) => <Epargne key={c.id + version} caisse={c} />)}
      <Emprunts key={'e' + version} caisses={caisses} membres={membres} onChange={rafraichir} />
      <Amendes key={'a' + version} caisses={caisses} membres={membres} onChange={rafraichir} />
      <Journal caisses={caisses} membres={membres} version={version} onChange={rafraichir} />
      {aCloturer && <ClotureCaisse assoc={assoc!} client={client} caisse={{ id: aCloturer.caisse_id, nom: aCloturer.nom, type: aCloturer.type }} solde={aCloturer.solde} caisses={caisses} onClose={() => setACloturer(null)} onFait={() => { setACloturer(null); rafraichir(); }} />}
      {nouvelleCaisse && <NouvelleCaisse client={client} assoc={assoc!} existantes={caisses} onClose={() => setNouvelleCaisse(false)} onCreee={() => { setNouvelleCaisse(false); rafraichir(); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Classement de la tontine
function Classement({ caisse, membres, onChange }: { caisse: Caisse; membres: Membre[]; onChange: () => void }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [tours, setTours] = useState<Tour[] | null>(null);
  const [ajout, setAjout] = useState(false);
  const [servir, setServir] = useState<Tour | null>(null);
  const [rouvrir, setRouvrir] = useState<Tour | null>(null);
  const [retirer, setRetirer] = useState<Tour | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => { try { setTours(await listerTours(client, caisse.id)); } catch { setTours([]); } }, [client, caisse.id]);
  useEffect(() => { void charger(); }, [charger]);
  const nom = (id: string) => membres.find((m) => m.id === id)?.nom ?? '—';
  const prochain = tours?.find((t) => t.statut === 'a_venir');

  async function agir(f: () => Promise<void>) {
    setErreur(null);
    try { await f(); await charger(); onChange(); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Action impossible.'); }
  }
  async function deplacer(t: Tour, d: -1 | 1) {
    const aVenir = tours!.filter((x) => x.statut === 'a_venir');
    const i = aVenir.findIndex((x) => x.id === t.id); const j = i + d;
    if (j < 0 || j >= aVenir.length) return;
    const ids = aVenir.map((x) => x.id); [ids[i], ids[j]] = [ids[j], ids[i]];
    await agir(() => reordonnerTours(client, caisse.id, ids));
  }

  return (
    <section aria-label={`Classement ${caisse.nom}`} className="flex flex-col gap-3">
      <h2 className="titre text-xl">Classement – {caisse.nom}</h2>
      {tours && tours.length === 0 && <div className="carte text-center text-doux">🌱 Classement à établir.{ecriture ? ' Ajoutez les bénéficiaires dans l’ordre de passage.' : ''}</div>}
      <ol className="flex flex-col gap-2">
        {tours?.map((t) => {
          const etat = t.statut === 'servie' ? 'Servie' : t.id === prochain?.id ? 'Prochaine' : 'À venir';
          return (
            <li key={t.id} className="carte flex flex-wrap items-center gap-3 py-3" data-testid="tour" style={etat === 'Prochaine' ? { borderColor: 'var(--c-accent)', borderWidth: 2 } : undefined}>
              <span className="titre flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: t.statut === 'servie' ? 'var(--c-secondaire)' : 'var(--c-principale)', color: t.statut === 'servie' ? '#fff' : 'var(--c-sur-principale)' }}>{t.rang}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{nom(t.membre_id)}</p>
                <p className="text-xs text-doux">
                  {t.statut === 'servie' ? `Remis le ${dateFr(t.date_remise)} : ${formaterMontant(t.montant_remis ?? 0, assoc!.devise)}` : `Prévue : ${dateFr(t.date_prevue)}`}
                </p>
              </div>
              <span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium" style={etat === 'Prochaine' ? { background: 'var(--c-accent)', color: '#fff', borderColor: 'transparent' } : undefined}>{etat}</span>
              {ecriture && (
                <div className="flex w-full flex-wrap gap-2">
                  {t.statut === 'a_venir' ? (<>
                    <button className="btn" onClick={() => setServir(t)}>Marquer servie</button>
                    <button className="btn btn-doux px-3" aria-label="Monter" onClick={() => void deplacer(t, -1)}>↑</button>
                    <button className="btn btn-doux px-3" aria-label="Descendre" onClick={() => void deplacer(t, 1)}>↓</button>
                    <button className="btn btn-doux text-erreur" onClick={() => setRetirer(t)}>Retirer</button>
                  </>) : <button className="btn btn-doux" onClick={() => setRouvrir(t)}>Rouvrir</button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {tours && tours.length > 0 && !prochain && <p className="text-sm font-medium text-principale">Tous les rangs sont servis.</p>}
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {ecriture && <button className="btn btn-doux self-start" onClick={() => setAjout(true)}>+ Ajouter une bénéficiaire</button>}
      {ajout && <ModaleAjoutTour caisse={caisse} membres={membres} tours={tours ?? []} onClose={() => setAjout(false)} onSaved={() => { setAjout(false); void charger(); onChange(); }} />}
      {servir && <ModaleServir tour={servir} caisse={caisse} nom={nom(servir.membre_id)} nbMembres={membres.filter((m) => m.active).length} onClose={() => setServir(null)} onSaved={() => { setServir(null); void charger(); onChange(); }} />}
      {rouvrir && <Confirmation titre="Rouvrir ce tour ?" message={`La remise de ${nom(rouvrir.membre_id)} sera annulée : la sortie correspondante disparaît de la caisse (l'annulation reste tracée).`} libelle="Rouvrir le tour"
        onOui={() => void agir(async () => { await majTour(client, rouvrir.id, { statut: 'a_venir', date_remise: null }); setRouvrir(null); })} onNon={() => setRouvrir(null)} />}
      {retirer && <Confirmation danger titre="Retirer du classement ?" message={`${nom(retirer.membre_id)} sera retirée du classement. Les rangs suivants remontent.`} libelle="Retirer"
        onOui={() => void agir(async () => { await supprimerTour(client, retirer.id, caisse.id); setRetirer(null); })} onNon={() => setRetirer(null)} />}
    </section>
  );
}

function ModaleAjoutTour({ caisse, membres, tours, onClose, onSaved }: { caisse: Caisse; membres: Membre[]; tours: Tour[]; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const libres = membres.filter((m) => m.active && !tours.some((t) => t.membre_id === m.id));
  const [membre, setMembre] = useState(libres[0]?.id ?? '');
  const [date, setDate] = useState('');
  const { occupe, erreur, lancer } = useEnregistrer();
  return (
    <Modal titre="Ajouter au classement" onClose={onClose}>
      {libres.length === 0 ? <p className="text-sm text-doux">Toutes les membres actives sont déjà dans le classement.</p> : (
        <form onSubmit={(e) => { e.preventDefault(); void lancer(async () => { await ajouterTour(client, assoc!.id, caisse.id, membre, Math.max(0, ...tours.map((t) => t.rang)) + 1, date || null); onSaved(); }); }} className="flex flex-col gap-4">
          <Champ label="Bénéficiaire"><select className="champ" value={membre} onChange={(e) => setMembre(e.target.value)}>{libres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select></Champ>
          <Champ label="Date prévue (facultatif)"><input className="champ" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
          <PiedSection libelle="Ajouter" occupe={occupe} erreur={erreur} onRetour={onClose} />
        </form>
      )}
    </Modal>
  );
}

function ModaleServir({ tour, caisse, nom, nbMembres, onClose, onSaved }: { tour: Tour; caisse: Caisse; nom: string; nbMembres: number; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [montant, setMontant] = useState(tour.montant_remis || caisse.montant_defaut * nbMembres);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  return (
    <Modal titre={`Remise à ${nom}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (montant <= 0) { setErreur('Indiquez le montant remis.'); return; } void lancer(async () => { await majTour(client, tour.id, { statut: 'servie', date_remise: date, montant_remis: montant }); onSaved(); }); }} className="flex flex-col gap-4">
        <p className="text-sm text-doux">Le montant remis sera compté automatiquement comme une <b>sortie</b> de « {caisse.nom} ».</p>
        <Champ label="Date de la remise"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        <Champ label={`Montant remis (${assoc!.devise})`}><input className="champ" type="number" inputMode="numeric" min={1} step={1} required value={montant || ''} onChange={(e) => setMontant(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></Champ>
        <PiedSection libelle="Marquer servie" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Épargne par membre
function Epargne({ caisse }: { caisse: Caisse }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [lignes, setLignes] = useState<LigneEpargne[] | null>(null);
  useEffect(() => { void epargneMembres(client, assoc!.id, caisse.id).then(setLignes).catch(() => setLignes([])); }, [client, assoc, caisse.id]);
  if (!lignes) return null;
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  return (
    <section aria-label={`Épargne ${caisse.nom}`} className="flex flex-col gap-3">
      <h2 className="titre text-xl">Épargne par membre – {caisse.nom}</h2>
      <p className="text-sm text-doux">{assoc!.taux_epargne > 0 ? `Taux d’épargne : ${String(assoc!.taux_epargne).replace('.', ',')} % par an. Les intérêts affichés sont cumulés à ce jour (au prorata des jours), non encore versés.` : 'Aucun taux d’épargne défini (réglable dans Réglages › Règles).'}</p>
      <div className="carte overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-doux"><th className="p-3">Membre</th><th className="p-3 text-right">Versé</th><th className="p-3 text-right">Retiré</th><th className="p-3 text-right">Solde</th>{assoc!.taux_epargne > 0 && <th className="p-3 text-right">Intérêts</th>}</tr></thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.membre_id} className="border-t border-bord" data-testid="ligne-epargne">
                <td className="p-3">{l.nom}</td><td className="p-3 text-right">{f(l.verse)}</td><td className="p-3 text-right">{f(l.retire)}</td><td className="p-3 text-right font-bold">{f(l.solde)}</td>{assoc!.taux_epargne > 0 && <td className="p-3 text-right">{f(l.interets)}</td>}
              </tr>
            ))}
            {lignes.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-doux">🌱 Aucune membre.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Journal
const TAILLE_PAGE = 30;
function Journal({ caisses, membres, version, onChange }: { caisses: Caisse[]; membres: Membre[]; version: number; onChange: () => void }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const anneeCourante = new Date().getFullYear();
  const [filtre, setFiltre] = useState<FiltreJournal>({ caisse: '', membre: '', annee: anneeCourante });
  const [lignes, setLignes] = useState<Operation[]>([]);
  const [fini, setFini] = useState(false);
  const [totaux, setTotaux] = useState({ nb: 0, entrees: 0, sorties: 0 });
  const [edition, setEdition] = useState<Operation | 'nouvelle' | null>(null);
  const [aSupprimer, setASupprimer] = useState<Operation | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async (depuis: number) => {
    try {
      const page = await listerOperations(client, assoc!.id, filtre, depuis, TAILLE_PAGE);
      setLignes((l) => (depuis === 0 ? page : [...l, ...page])); setFini(page.length < TAILLE_PAGE);
      if (depuis === 0) setTotaux(await totauxJournal(client, assoc!.id, filtre));
      setErreur(null);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }, [client, assoc, filtre]);
  useEffect(() => { void charger(0); }, [charger, version]);

  const nomCaisse = (id: string) => caisses.find((c) => c.id === id);
  const nomMembre = (id: string | null) => (id ? membres.find((m) => m.id === id)?.nom ?? '—' : '');
  const geree = (o: Operation) => /^(Remise cotisation|Frais d.inscription)/.test(o.libelle ?? '') || (!!o.emprunt_id && o.sens === 'sortie');
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  async function supprimer(o: Operation) {
    try { await supprimerOperation(client, o.id); setASupprimer(null); onChange(); } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); setASupprimer(null); }
  }

  return (
    <section aria-label="Journal" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="titre text-xl">Journal</h2>
        {ecriture && <button className="btn" onClick={() => setEdition('nouvelle')}>+ Opération</button>}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <select className="champ" aria-label="Filtrer par caisse" value={filtre.caisse} onChange={(e) => setFiltre({ ...filtre, caisse: e.target.value })}>
          <option value="">Toutes les caisses</option>{caisses.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
        <select className="champ" aria-label="Filtrer par membre" value={filtre.membre} onChange={(e) => setFiltre({ ...filtre, membre: e.target.value })}>
          <option value="">Toutes les membres</option>{membres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
        </select>
        <select className="champ" aria-label="Filtrer par année" value={filtre.annee ?? ''} onChange={(e) => setFiltre({ ...filtre, annee: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Toutes les années</option>
          {[0, 1, 2, 3, 4].map((d) => <option key={d} value={anneeCourante - d}>{anneeCourante - d}</option>)}
        </select>
      </div>
      <p className="carte py-3 text-sm" data-testid="totaux-journal">
        {totaux.nb} ligne{totaux.nb > 1 ? 's' : ''} · Entrées <b>{f(totaux.entrees)}</b> · Sorties <b>{f(totaux.sorties)}</b> · Solde du filtre <b>{f(totaux.entrees - totaux.sorties)}</b>
      </p>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {lignes.length === 0 && !erreur && <div className="carte text-center text-doux">🌱 Aucune opération pour ce filtre.</div>}
      <ul className="flex flex-col gap-2">
        {lignes.map((o) => {
          const c = nomCaisse(o.caisse_id);
          return (
            <li key={o.id} className="carte flex flex-wrap items-center gap-x-3 gap-y-1 py-3" style={{ borderLeft: `6px solid ${c?.couleur ?? 'var(--c-bord)'}` }} data-testid="ligne-journal">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{o.libelle || (o.sens === 'entree' ? 'Entrée' : 'Sortie')}{o.numero_piece ? ` · pièce ${o.numero_piece}` : ''}</p>
                <p className="truncate text-xs text-doux">{dateFr(o.date)} · {c?.nom ?? '—'}{o.membre_id ? ` · ${nomMembre(o.membre_id)}` : ''}</p>
              </div>
              <p className="font-bold" style={{ color: o.sens === 'entree' ? 'var(--c-principale)' : 'var(--c-erreur)' }}>{o.sens === 'entree' ? '+' : '−'} {f(o.montant)}</p>
              {ecriture && (geree(o)
                ? <p className="w-full text-xs text-doux">Géré par {/^Remise/.test(o.libelle ?? '') ? 'le classement' : o.emprunt_id ? 'l’emprunt' : 'le dossier d’inscription'}.</p>
                : <div className="flex w-full gap-2">{!o.emprunt_id && !o.amende_id && <button className="btn btn-doux" onClick={() => setEdition(o)}>Modifier</button>}<button className="btn btn-doux text-erreur" onClick={() => setASupprimer(o)}>Supprimer</button></div>)}
            </li>
          );
        })}
      </ul>
      {!fini && lignes.length > 0 && <button className="btn btn-doux" onClick={() => void charger(lignes.length)}>Voir plus</button>}
      {edition && <FormOperation assoc={assoc!} caisses={caisses} membres={membres} onCaissesChange={onChange} operation={edition === 'nouvelle' ? undefined : edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); onChange(); }} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette opération ?" message="La suppression est enregistrée dans le journal d'audit (avant / après)." libelle="Supprimer" onOui={() => void supprimer(aSupprimer)} onNon={() => setASupprimer(null)} />}
    </section>
  );
}
