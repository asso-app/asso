import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier, traduire } from '../association/api';
import type { Caisse } from '../association/types';
import { listerTours, listerTypesAmende, suiviAmendes, suiviEmprunts, type Amende, type Emprunt, type Tour, type TypeAmende } from '../tresorerie/api';
import { resumeMembres, type Membre } from '../membres/api';
import { dateFr } from '../tresorerie/EmpruntCarte';
import { NouvelleCaisse } from './NouvelleCaisse';
import { denominations, marquerAbsente, marquerPresente, totalBilletage, valeursDerniereSeance, type LigneVersement } from './rapide';
import { lienWhatsApp, messageRecu, messageResume, numeroWhatsApp } from './partage';
import { envoyerOuMettreEnFile, fileSaisies } from '../../lib/horsligne/file';

/**
 * Saisie des versements d'une séance : une grille membres × caisses, enregistrée d'un seul coup
 * (une transaction côté serveur : tout passe ou rien). Une seconde saisie le même jour est refusée.
 */
export function SaisieSeance({ caisses, membres, onClose, onSaved, onCaissesChange }: { caisses: Caisse[]; membres: Membre[]; onClose: () => void; onSaved: (msg: string) => void; onCaissesChange?: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  // Une caisse d'amendes n'a pas de colonne : les amendes se saisissent dans leurs propres champs (type, montant), pour garder leur suivi
  // Caisses ajoutées pendant la saisie (projet social…) : colonnes tout de suite, sans quitter l'écran
  const [ajoutees, setAjoutees] = useState<Caisse[]>([]);
  const [nouvelleCaisse, setNouvelleCaisse] = useState(false);
  const toutes = [...caisses, ...ajoutees.filter((a) => !caisses.some((c) => c.id === a.id))];
  const colonnes = toutes.filter((c) => c.active && c.type !== 'amendes');
  const lignes = membres.filter((m) => m.active);
  const tontine = colonnes.find((c) => c.type === 'tontine');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [valeurs, setValeurs] = useState<Record<string, number>>(() => {
    const v: Record<string, number> = {};
    for (const m of lignes) for (const c of colonnes) if (c.montant_defaut > 0) v[`${m.id}|${c.id}`] = c.montant_defaut;
    return v;
  });
  const [tours, setTours] = useState<Tour[]>([]);
  const [emprunts, setEmprunts] = useState<Emprunt[]>([]);
  const [amendes, setAmendes] = useState<Amende[]>([]);              // amendes encore à payer
  const [types, setTypes] = useState<TypeAmende[]>([]);               // types proposés pour une nouvelle amende
  const [nouvelles, setNouvelles] = useState<Record<string, { type: string; montant: number }>>({}); // une nouvelle amende par membre, payée sur-le-champ
  const [epargne, setEpargne] = useState<Record<string, number>>({});
  const [tour, setTour] = useState('');
  const [remis, setRemis] = useState<number | null>(null); // null = suit le total de la tontine
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Après l'enregistrement : résumé et reçus prêts à partager sur WhatsApp
  const [absentes, setAbsentes] = useState<string[]>([]);
  const [reprise, setReprise] = useState<string | null>(null);
  const [billets, setBillets] = useState<Record<number, number>>({});
  const [fait, setFait] = useState<{ message: string; resume: string; recus: { id: string; nom: string; numero: string | null; texte: string }[] } | null>(null);

  // Pour que la trésorière voie, pendant la séance, l'épargne de chacune et ce qu'elle doit encore rembourser
  useEffect(() => {
    void suiviEmprunts(client, assoc!.id).then((l) => setEmprunts(l.filter((e) => e.statut === 'en_cours'))).catch(() => undefined);
    void suiviAmendes(client, assoc!.id).then((l) => setAmendes(l.filter((a) => a.statut === 'a_payer'))).catch(() => undefined);
    void listerTypesAmende(client, assoc!.id).then((l) => setTypes(l.filter((t) => t.active))).catch(() => undefined);
    void resumeMembres(client, assoc!.id).then((l) => setEpargne(Object.fromEntries(l.map((x) => [x.membre_id, x.epargne_solde])))).catch(() => undefined);
  }, [client, assoc]);
  useEffect(() => {
    if (!tontine) return;
    void listerTours(client, tontine.id).then((t) => { const av = t.filter((x) => x.statut === 'a_venir'); setTours(av); setTour(av[0]?.id ?? ''); }).catch(() => undefined);
  }, [client, tontine]);

  const totalCol = useMemo(() => {
    const t: Record<string, number> = {};
    for (const c of colonnes) t[c.id] = lignes.reduce((s, m) => s + (valeurs[`${m.id}|${c.id}`] || 0), 0);
    return t;
  }, [valeurs, colonnes, lignes]);
  const totalRembt = emprunts.reduce((s, e) => s + (valeurs[`${e.membre_id}|e:${e.id}`] || 0), 0);
  const totalAmendes = amendes.reduce((s, a) => s + (valeurs[`${a.membre_id}|a:${a.id}`] || 0), 0)
    + lignes.reduce((s, m) => s + (nouvelles[m.id]?.type ? nouvelles[m.id].montant || 0 : 0), 0);
  const totalGeneral = Object.values(totalCol).reduce((a, b) => a + b, 0) + totalRembt + totalAmendes;
  const montantRemis = remis ?? (tontine ? totalCol[tontine.id] : 0);
  const nomTour = (t: Tour) => `${t.rang}. ${membres.find((m) => m.id === t.membre_id)?.nom ?? '—'}`;
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  async function reprendreDerniere() {
    setErreur(null); setReprise(null);
    const { data, error } = await client.from('operations').select('seance_id,date,membre_id,caisse_id,montant,emprunt_id,amende_id')
      .eq('association_id', assoc!.id).eq('sens', 'entree').order('date', { ascending: false }).limit(500);
    if (error) { setReprise('Impossible de lire la dernière séance pour le moment.'); return; }
    const r = valeursDerniereSeance(data as LigneVersement[], lignes.map((m) => m.id), colonnes.map((c) => c.id));
    if (!r) { setReprise("Il n'y a pas encore de séance à reprendre."); return; }
    setValeurs((v) => {
      const n = { ...v };
      for (const m of lignes) for (const c of colonnes) delete n[`${m.id}|${c.id}`];
      return { ...n, ...r.valeurs };
    });
    setAbsentes([]);
    setReprise(`Montants de la séance du ${dateFr(r.date)} repris : vérifiez, corrigez, puis enregistrez.`);
  }
  function basculerAbsente(id: string) {
    const absente = absentes.includes(id);
    setAbsentes((l) => (absente ? l.filter((x) => x !== id) : [...l, id]));
    setValeurs((v) => (absente ? marquerPresente(v, id, colonnes) : marquerAbsente(v, id, colonnes.map((c) => c.id))));
  }
  const compte = totalBilletage(billets);

  async function enregistrer() {
    setErreur(null);
    const payload: { membre_id: string; caisse_id?: string; emprunt_id?: string; amende_id?: string; type_amende_id?: string; montant: number }[] = [
      ...lignes.flatMap((m) => colonnes.map((c) => ({ membre_id: m.id, caisse_id: c.id, montant: valeurs[`${m.id}|${c.id}`] || 0 }))),
      ...emprunts.filter((e) => lignes.some((m) => m.id === e.membre_id)).map((e) => ({ membre_id: e.membre_id, emprunt_id: e.id, montant: valeurs[`${e.membre_id}|e:${e.id}`] || 0 })),
      ...amendes.filter((a) => lignes.some((m) => m.id === a.membre_id)).map((a) => ({ membre_id: a.membre_id, amende_id: a.id, montant: valeurs[`${a.membre_id}|a:${a.id}`] || 0 })),
      ...lignes.filter((m) => nouvelles[m.id]?.type).map((m) => ({ membre_id: m.id, type_amende_id: nouvelles[m.id].type, montant: nouvelles[m.id].montant || 0 })),
    ].filter((l) => l.montant > 0);
    if (payload.length === 0) { setErreur('Aucun versement saisi.'); return; }
    if (tour && montantRemis <= 0) { setErreur('Indiquez le montant remis à la bénéficiaire, ou choisissez « Aucune remise ».'); return; }
    setOccupe(true);
    const params = { p_assoc: assoc!.id, p_date: date, p_lignes: payload, p_tour: tour || null, p_montant_remis: tour ? montantRemis : null };
    const res = await envoyerOuMettreEnFile<{ operations: number; total: number }>(
      async (rpc, p) => await client.rpc(rpc, p), fileSaisies,
      { assoc_id: assoc!.id, rpc: 'enregistrer_versements_seance', params, libelle: `Versements du ${dateFr(date)} (${f(payload.reduce((s, l) => s + l.montant, 0))})` });
    setOccupe(false);
    if (res.etat === 'en_file') { onSaved('Pas de réseau : la saisie est gardée sur cet appareil et partira toute seule dès que la connexion revient. Elle apparaît dans « saisies en attente ».'); return; }
    if (res.etat === 'erreur') {
      const error = res.erreur as { code?: string; message: string; hint?: string };
      setErreur(error.hint === 'DEJA_SAISI' ? `Les versements du ${new Date(date + 'T12:00:00').toLocaleDateString('fr-FR')} ont déjà été saisis. Choisissez une autre date, ou corrigez les lignes dans le journal.` : (traduire(error) instanceof ErreurMetier ? traduire(error).message : 'Enregistrement impossible. Rien n’a été enregistré, réessayez.'));
      return;
    }
    const r = res.data;
    const message = `${r.operations} versement${r.operations > 1 ? 's' : ''} enregistré${r.operations > 1 ? 's' : ''} : ${f(Number(r.total))}.`;
    const parMembre = lignes.map((m) => ({ m, details: [
      ...colonnes.map((c) => ({ nom: c.nom, montant: valeurs[`${m.id}|${c.id}`] || 0 })),
      ...emprunts.filter((e) => e.membre_id === m.id).map((e) => ({ nom: 'Remboursement d’emprunt', montant: valeurs[`${m.id}|e:${e.id}`] || 0 })),
      ...amendes.filter((a) => a.membre_id === m.id).map((a) => ({ nom: 'Amende', montant: valeurs[`${m.id}|a:${a.id}`] || 0 })),
      ...(nouvelles[m.id]?.type ? [{ nom: 'Amende', montant: nouvelles[m.id].montant || 0 }] : []),
    ] })).filter((x) => x.details.some((d) => d.montant > 0));
    const beneficiaire = tours.find((t) => t.id === tour);
    const resume = messageResume({
      association: assoc!.nom, devise: assoc!.devise, date, total: Number(r.total),
      parCaisse: [...colonnes.map((c) => ({ nom: c.nom, total: totalCol[c.id] })), { nom: 'Remboursements d’emprunt', total: totalRembt }, { nom: 'Amendes', total: totalAmendes }],
      remise: beneficiaire ? { nom: membres.find((m) => m.id === beneficiaire.membre_id)?.nom ?? '—', montant: montantRemis } : null,
    });
    setFait({ message, resume, recus: parMembre.map(({ m, details }) => ({ id: m.id, nom: m.nom, numero: numeroWhatsApp(m.telephone, assoc!.pays),
      texte: messageRecu({ association: assoc!.nom, devise: assoc!.devise, nom: m.nom, date, details }) })) });
  }

  if (fait) {
    return (
      <Modal plein titre="Séance enregistrée" onClose={() => onSaved(fait.message)}>
        <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4" data-testid="seance-enregistree">
          <p role="status" className="carte border-principale text-base font-medium text-principale">✓ {fait.message}</p>
          <section className="flex flex-col gap-2">
            <h2 className="titre text-xl">Informer les membres</h2>
            <p className="text-sm text-doux">WhatsApp s'ouvre avec le message prêt : vous choisissez le groupe ou la personne, rien n'est envoyé sans votre accord.</p>
            <a className="btn self-start" href={lienWhatsApp(fait.resume)} target="_blank" rel="noopener noreferrer">Partager le résumé sur WhatsApp</a>
            <pre className="carte whitespace-pre-wrap text-sm" style={{ fontFamily: 'inherit' }}>{fait.resume}</pre>
            <p className="text-xs text-doux">Le résumé ne contient que les totaux : aucun montant individuel.</p>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="titre text-xl">Reçus personnels</h2>
            <ul className="flex flex-col gap-2">
              {fait.recus.map((x) => (
                <li key={x.id} className="carte flex items-center justify-between gap-3 py-3">
                  <span className="font-medium">{x.nom}</span>
                  {x.numero
                    ? <a className="btn btn-doux" href={lienWhatsApp(x.texte, x.numero)} target="_blank" rel="noopener noreferrer" aria-label={`Envoyer le reçu à ${x.nom} sur WhatsApp`}>Envoyer le reçu</a>
                    : <span className="text-xs text-doux">Pas de numéro utilisable</span>}
                </li>
              ))}
              {fait.recus.length === 0 && <li className="text-sm text-doux">Aucun versement individuel.</li>}
            </ul>
          </section>
          <button className="btn" onClick={() => onSaved(fait.message)}>Terminer</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal plein titre="Saisie des versements" onClose={onClose}>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-32">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">Date de la séance
            <input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {tontine && (
            <label className="flex flex-col gap-1 text-sm font-medium">Bénéficiaire du jour
              <select className="champ" value={tour} onChange={(e) => setTour(e.target.value)}>
                <option value="">Aucune remise</option>
                {tours.map((t) => <option key={t.id} value={t.id}>{nomTour(t)}</option>)}
              </select>
            </label>
          )}
        </div>
        {tontine && tour && (
          <label className="flex flex-col gap-1 text-sm font-medium">Montant remis à la bénéficiaire ({assoc!.devise})
            <input className="champ" type="number" inputMode="numeric" min={1} step={1} value={montantRemis || ''} onChange={(e) => setRemis(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
            <span className="text-xs font-normal text-doux">Par défaut : total de la caisse « {tontine.nom} » saisi ci-dessous.</span>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-doux" onClick={() => setNouvelleCaisse(true)}>+ Ajouter une caisse</button>
          <span className="text-xs text-doux">Projet social, projet récréatif… elle apparaît pour chaque membre.</span>
        </div>
        {lignes.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-doux" onClick={() => void reprendreDerniere()}>Reprendre la dernière séance</button>
              <span className="text-sm text-doux" data-testid="presentes">Présentes : <b className="text-texte">{lignes.length - absentes.length}</b> sur {lignes.length}</span>
            </div>
            {reprise && <p role="status" className="text-sm text-doux">{reprise}</p>}
            <details className="carte" data-testid="billetage">
              <summary className="cursor-pointer text-sm font-medium" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Compter l'argent (billets et pièces)</summary>
              <div className="flex flex-col gap-3 pt-2">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {denominations(assoc!.devise).map((d) => (
                    <label key={d} className="flex flex-col gap-0.5 text-xs text-doux">{f(d)}
                      <input className="champ" type="number" inputMode="numeric" min={0} step={1} aria-label={`Nombre de ${f(d)}`} value={billets[d] || ''} placeholder="0"
                        onChange={(e) => setBillets((b) => ({ ...b, [d]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
                    </label>
                  ))}
                </div>
                <p className="text-sm" data-testid="billetage-total">Argent compté : <b>{f(compte)}</b>{compte > 0 && (compte === totalGeneral ? ' — le compte est bon ✓'
                  : ` — ${compte > totalGeneral ? `il y a ${f(compte - totalGeneral)} de trop` : `il manque ${f(totalGeneral - compte)}`} par rapport au total saisi (${f(totalGeneral)})`)}</p>
                <button type="button" className="text-sm underline self-start" style={{ minHeight: 44 }} onClick={() => setBillets({})}>Remettre à zéro</button>
              </div>
            </details>
          </div>
        )}
        {lignes.length === 0 && <div className="carte text-center text-doux">🌱 Aucune membre active. Ajoutez d'abord des membres.</div>}
        <ul className="flex flex-col gap-3">
          {lignes.map((m) => (
            <li key={m.id} className="carte flex flex-col gap-2 py-3" data-testid="ligne-saisie" style={absentes.includes(m.id) ? { opacity: 0.6 } : undefined}>
              <div className="flex items-center justify-between gap-3">
                <p className="font-bold">{m.nom}</p>
                <button type="button" className="btn btn-doux" aria-pressed={absentes.includes(m.id)} aria-label={`${m.nom} : ${absentes.includes(m.id) ? 'absente, toucher pour la remettre présente' : 'marquer absente'}`}
                  style={absentes.includes(m.id) ? { background: 'var(--c-erreur)', color: '#fff', borderColor: 'transparent' } : undefined} onClick={() => basculerAbsente(m.id)}>
                  {absentes.includes(m.id) ? 'Absente' : 'Présente'}
                </button>
              </div>
              {(epargne[m.id] ?? 0) > 0 && <p className="text-xs text-doux">Épargne : <b>{f(epargne[m.id])}</b></p>}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {colonnes.map((c) => (
                  <label key={c.id} className="flex flex-col gap-0.5 text-xs text-doux">
                    <span className="truncate" style={{ borderLeft: `4px solid ${c.couleur}`, paddingLeft: 6 }}>{c.nom}</span>
                    <input className="champ" type="number" inputMode="numeric" min={0} step={1} aria-label={`${m.nom} – ${c.nom}`}
                      value={valeurs[`${m.id}|${c.id}`] || ''} placeholder="0"
                      onChange={(e) => { const n = Math.max(0, Math.round(Number(e.target.value) || 0)); setValeurs((v) => ({ ...v, [`${m.id}|${c.id}`]: n })); }} />
                  </label>
                ))}
                {emprunts.filter((e) => e.membre_id === m.id).map((e) => (
                  <label key={e.id} className="col-span-2 flex flex-col gap-0.5 text-xs text-doux sm:col-span-2">
                    <span style={{ color: e.en_retard ? 'var(--c-erreur)' : undefined }}>Remboursement d'emprunt · reste {f(e.reste)} · avant le {dateFr(e.date_limite)}{e.en_retard ? ' (en retard)' : ''}</span>
                    <input className="champ" type="number" inputMode="numeric" min={0} max={e.reste} step={1} aria-label={`${m.nom} – remboursement d'emprunt`}
                      value={valeurs[`${m.id}|e:${e.id}`] || ''} placeholder="0"
                      onChange={(ev) => { const n = Math.min(e.reste, Math.max(0, Math.round(Number(ev.target.value) || 0))); setValeurs((v) => ({ ...v, [`${m.id}|e:${e.id}`]: n })); }} />
                  </label>
                ))}
                {amendes.filter((a) => a.membre_id === m.id).map((a) => (
                  <label key={a.id} className="col-span-2 flex flex-col gap-0.5 text-xs text-doux sm:col-span-2">
                    <span style={{ color: 'var(--c-erreur)' }}>Amende « {a.type_nom} » du {dateFr(a.date)} · reste {f(a.reste)}</span>
                    <input className="champ" type="number" inputMode="numeric" min={0} max={a.reste} step={1} aria-label={`${m.nom} – paiement de l'amende ${a.type_nom}`}
                      value={valeurs[`${m.id}|a:${a.id}`] || ''} placeholder="0"
                      onChange={(ev) => { const n = Math.min(a.reste, Math.max(0, Math.round(Number(ev.target.value) || 0))); setValeurs((v) => ({ ...v, [`${m.id}|a:${a.id}`]: n })); }} />
                  </label>
                ))}
              </div>
              {types.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="col-span-1 flex flex-col gap-0.5 text-xs text-doux sm:col-span-2">Nouvelle amende
                    <select className="champ" aria-label={`${m.nom} – nouvelle amende`} value={nouvelles[m.id]?.type ?? ''}
                      onChange={(e) => { const t = types.find((x) => x.id === e.target.value); setNouvelles((n) => ({ ...n, [m.id]: { type: e.target.value, montant: t?.montant_defaut ?? 0 } })); }}>
                      <option value="">— Aucune —</option>
                      {types.map((t) => <option key={t.id} value={t.id}>{t.nom}{t.montant_defaut > 0 ? ` (${f(t.montant_defaut)})` : ''}</option>)}
                    </select>
                  </label>
                  {nouvelles[m.id]?.type && (
                    <label className="col-span-1 flex flex-col gap-0.5 text-xs text-doux">Montant payé
                      <input className="champ" type="number" inputMode="numeric" min={0} step={1} aria-label={`${m.nom} – montant de la nouvelle amende`}
                        value={nouvelles[m.id].montant || ''} placeholder="0"
                        onChange={(e) => setNouvelles((n) => ({ ...n, [m.id]: { ...n[m.id], montant: Math.max(0, Math.round(Number(e.target.value) || 0)) } }))} />
                    </label>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="fixed inset-x-0 bottom-0 border-t border-bord bg-carte p-3">
        <div className="mx-auto flex max-w-3xl flex-col gap-2">
          <p className="flex flex-wrap gap-x-4 text-xs text-doux" data-testid="totaux-saisie">
            {colonnes.map((c) => <span key={c.id}>{c.nom} : <b className="text-texte">{f(totalCol[c.id])}</b></span>)}
            {emprunts.length > 0 && <span>Remboursements : <b className="text-texte">{f(totalRembt)}</b></span>}
            {(amendes.length > 0 || types.length > 0) && <span>Amendes encaissées : <b className="text-texte">{f(totalAmendes)}</b></span>}
          </p>
          {erreur && <p role="alert" className="text-sm font-medium text-erreur">{erreur}</p>}
          <div className="flex items-center gap-3">
            <p className="titre text-lg" data-testid="total-saisie">Total : {f(totalGeneral)}</p>
            <button className="btn ml-auto" disabled={occupe} onClick={() => void enregistrer()}>{occupe ? 'Enregistrement…' : 'Enregistrer la séance'}</button>
          </div>
        </div>
      </div>
      {nouvelleCaisse && (
        <NouvelleCaisse client={client} assoc={assoc!} existantes={toutes} onClose={() => setNouvelleCaisse(false)}
          onCreee={(c) => {
            setAjoutees((l) => [...l, c]); setNouvelleCaisse(false); onCaissesChange?.();
            if (c.montant_defaut > 0) setValeurs((v) => { const n = { ...v }; for (const m of lignes) n[`${m.id}|${c.id}`] = c.montant_defaut; return n; });
          }} />
      )}
    </Modal>
  );
}
