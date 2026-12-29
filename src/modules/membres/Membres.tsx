import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { Confirmation } from '../../components/Modal';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { useCaisses } from '../association/useCaisses';
import { FormOperation } from '../tresorerie/FormOperation';
import { genererPin, listerInscriptions, listerMembres, resumeMembres, supprimerMembre, type Inscription, type Membre, type ResumeMembre } from './api';
import { FormMembre } from './FormMembre';
import { BoutonImport } from '../import/ImportFichier';
import { Modal } from '../../components/Modal';
import { SyntheseMembre } from '../fiche/SyntheseMembre';
import { Inscriptions } from './Inscriptions';
import { ModalePin } from './ModalePin';

/** Onglet Membres : liste des membres + inscriptions en cours. */
export function Membres({ ouvrirInscription }: { ouvrirInscription?: boolean }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [vue, setVue] = useState<'membres' | 'inscriptions'>(ouvrirInscription ? 'inscriptions' : 'membres');
  const [membres, setMembres] = useState<Membre[] | null>(null);
  const [resume, setResume] = useState<Record<string, ResumeMembre>>({});
  const [inscriptions, setInscriptions] = useState<Inscription[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const { caisses, recharger: rechargerCaisses } = useCaisses(assoc!.id);

  const recharger = useCallback(async () => {
    try {
      const [m, r, i] = await Promise.all([listerMembres(client, assoc!.id), resumeMembres(client, assoc!.id), listerInscriptions(client, assoc!.id)]);
      setMembres(m); setResume(Object.fromEntries(r.map((x) => [x.membre_id, x]))); setInscriptions(i); setErreur(null);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }, [client, assoc]);
  useEffect(() => { void recharger(); }, [recharger]);

  const enCours = inscriptions.filter((i) => !i.membre_id && i.statut !== 'refusee').length;
  const pastille = (actif: boolean) => `btn ${actif ? '' : 'btn-doux'}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <button className={pastille(vue === 'membres')} onClick={() => setVue('membres')}>Membres{membres ? ` (${membres.filter((m) => m.active).length})` : ''}</button>
        <button className={pastille(vue === 'inscriptions')} onClick={() => setVue('inscriptions')}>Inscriptions{enCours ? ` (${enCours})` : ''}</button>
      </div>
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {vue === 'membres'
        ? <ListeMembres membres={membres} resume={resume} recharger={recharger} ecriture={ecriture} caisses={caisses ?? []} onCaissesChange={() => void rechargerCaisses()} />
        : <Inscriptions inscriptions={inscriptions} caisses={caisses ?? []} onCaissesChange={() => void rechargerCaisses()} recharger={recharger} ouvrirNouvelle={ouvrirInscription} />}
    </div>
  );
}

function ListeMembres({ membres, resume, recharger, ecriture, caisses, onCaissesChange }: {
  onCaissesChange?: () => void;
  membres: Membre[] | null; resume: Record<string, ResumeMembre>; recharger: () => Promise<void>; ecriture: boolean;
  caisses: import('../association/types').Caisse[];
}) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [q, setQ] = useState('');
  const [edition, setEdition] = useState<Membre | 'nouvelle' | null>(null);
  const [fichePour, setFichePour] = useState<Membre | null>(null);
  const [operationPour, setOperationPour] = useState<Membre | null>(null);
  const [pin, setPin] = useState<{ nom: string; pin: string } | null>(null);
  const [aRegenerer, setARegenerer] = useState<Membre | null>(null);
  const [aSupprimer, setASupprimer] = useState<Membre | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const filtrees = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (membres ?? []).filter((m) => !t || [m.nom, m.telephone, m.qualite, m.role_bureau].some((x) => x?.toLowerCase().includes(t)));
  }, [membres, q]);

  async function generer(m: Membre) {
    setOccupe(true); setErreur(null);
    try { setPin({ nom: m.nom, pin: await genererPin(client, m.id) }); setARegenerer(null); await recharger(); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Génération impossible.'); }
    setOccupe(false);
  }
  async function supprimer(m: Membre) {
    setOccupe(true); setErreur(null);
    try { await supprimerMembre(client, m.id); setASupprimer(null); await recharger(); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Suppression impossible.'); }
    setOccupe(false);
  }

  if (!membres) return <p className="text-doux">Chargement…</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input className="champ min-w-0 basis-full sm:basis-0 sm:flex-1" type="search" placeholder="Rechercher une membre…" aria-label="Rechercher une membre" value={q} onChange={(e) => setQ(e.target.value)} />
        {ecriture && <button className="btn shrink-0" onClick={() => setEdition('nouvelle')}>+ Ajout direct</button>}
        <BoutonImport mode="membres" libelle="Importer (Excel / CSV)" onDone={() => void recharger()} />
      </div>
      {membres.length === 0 && <div className="carte text-center text-doux">🌱 Aucune membre pour le moment.{ecriture ? ' Ajoutez les membres déjà en place avec « Ajout direct », ou passez par les inscriptions.' : ''}</div>}
      <ul className="flex flex-col gap-3">
        {filtrees.map((m) => {
          const r = resume[m.id];
          return (
            <li key={m.id} className="carte flex flex-col gap-2" style={m.active ? undefined : { opacity: 0.65 }} data-testid="membre">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="titre text-lg">{m.nom}</h3>
                <span className="flex flex-wrap gap-1 text-xs">
                  {!m.active && <Badge>Inactive</Badge>}
                  {m.role_bureau && <Badge>{m.role_bureau}</Badge>}
                  {m.acces_bureau && <Badge accent>Accès bureau</Badge>}
                  {r?.code_defini === true && !r.code_bloque && <Badge>Code défini</Badge>}
                  {r?.code_defini === false && <Badge alerte>Code à générer</Badge>}
                  {r?.code_bloque && <Badge alerte>Code bloqué</Badge>}
                </span>
              </div>
              <p className="text-sm text-doux">{[m.qualite, m.telephone].filter(Boolean).join(' · ') || '—'}</p>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div><dt className="text-doux">Rang cotisation</dt><dd className="font-bold">{r?.rang ?? '—'}</dd></div>
                <div><dt className="text-doux">Cotisé cette année</dt><dd className="font-bold">{formaterMontant(r?.cotise_annee ?? 0, assoc!.devise)}</dd></div>
                <div><dt className="text-doux">Épargne</dt><dd className="font-bold">{formaterMontant(r?.epargne_solde ?? 0, assoc!.devise)}</dd></div>
              </dl>
              {(r?.emprunt_reste ?? 0) > 0 && <p className="text-xs">Emprunt à rembourser : <b>{formaterMontant(r!.emprunt_reste, assoc!.devise)}</b></p>}
              <div className="flex flex-wrap gap-2 pt-1"><button className="btn btn-doux" onClick={() => setFichePour(m)}>Voir la fiche</button></div>
              {ecriture && (
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-doux" onClick={() => setOperationPour(m)}>+ Opération</button>
                  <button className="btn btn-doux" onClick={() => setEdition(m)}>Modifier</button>
                  <button className="btn btn-doux" onClick={() => (r?.code_defini ? setARegenerer(m) : void generer(m))}>{r?.code_defini ? 'Nouveau code' : 'Générer le code'}</button>
                  <button className="btn btn-doux text-erreur" onClick={() => { setErreur(null); setASupprimer(m); }}>Supprimer</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {erreur && !aSupprimer && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {edition && <FormMembre autres={membres ?? []} assoc={assoc!} membre={edition === 'nouvelle' ? undefined : edition} direct={edition === 'nouvelle'} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); void recharger(); }} />}
      {fichePour && <Modal titre={fichePour.nom} onClose={() => setFichePour(null)}><SyntheseMembre membreId={fichePour.id} possessif="sa" /></Modal>}
      {operationPour && <FormOperation assoc={assoc!} caisses={caisses} membres={membres} onCaissesChange={onCaissesChange} membreId={operationPour.id} onClose={() => setOperationPour(null)} onSaved={() => { setOperationPour(null); void recharger(); }} />}
      {pin && <ModalePin assoc={assoc!} nom={pin.nom} pin={pin.pin} onClose={() => setPin(null)} />}
      {aRegenerer && <Confirmation titre="Nouveau code ?" message={`Le code actuel de ${aRegenerer.nom} ne fonctionnera plus et ses connexions ouvertes seront coupées. Un nouveau code va s'afficher une seule fois.`} libelle="Générer un nouveau code" occupe={occupe} onOui={() => void generer(aRegenerer)} onNon={() => setARegenerer(null)} />}
      {aSupprimer && <Confirmation danger titre="Supprimer cette membre ?" message={`${aSupprimer.nom} sera supprimée définitivement, avec ses places dans le classement. Cette action est irréversible.`} libelle="Supprimer" occupe={occupe} erreur={erreur} onOui={() => void supprimer(aSupprimer)} onNon={() => { setASupprimer(null); setErreur(null); }} />}
    </div>
  );
}

function Badge({ children, accent, alerte }: { children: React.ReactNode; accent?: boolean; alerte?: boolean }) {
  const style = accent ? { background: 'var(--c-accent)', color: 'var(--c-sur-accent)', borderColor: 'transparent' } : alerte ? { color: 'var(--c-erreur)', borderColor: 'var(--c-erreur)' } : undefined;
  return <span className="rounded-full border border-bord px-2 py-0.5 font-medium" style={style}>{children}</span>;
}
