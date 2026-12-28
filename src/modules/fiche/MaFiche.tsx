import { useEffect, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { useCaisses } from '../association/useCaisses';
import type { Caisse } from '../association/types';
import { totauxCaisses, type TotalCaisse } from '../tresorerie/api';
import { traduire } from '../association/api';
import { VieAssociation } from '../vie/VieAssociation';
import { SyntheseMembre } from './SyntheseMembre';

interface Rang { rang: number; nom: string; statut: string; date_prevue: string | null; est_moi: boolean }

/** Vue d'une membre simple : seulement ce qui la concerne + les informations communes. */
export function MaFiche() {
  const { assoc } = useAssociation();
  const { client, membreId } = useDonnees();
  const { caisses } = useCaisses(assoc!.id);
  const [totaux, setTotaux] = useState<TotalCaisse[]>([]);
  const [nom, setNom] = useState('');
  const [mesTotaux, setMesTotaux] = useState<Record<string, number>>({});
  const [classements, setClassements] = useState<Record<string, Rang[]>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const f = (n: number) => formaterMontant(n, assoc!.devise);

  useEffect(() => {
    void (async () => {
      try {
        const [t, fiche, ops] = await Promise.all([
          totauxCaisses(client, assoc!.id),
          client.from('membres').select('nom').eq('id', membreId!),
          client.from('operations').select('caisse_id,sens,montant,emprunt_id').eq('association_id', assoc!.id).eq('membre_id', membreId!),
        ]);
        if (fiche.error) throw traduire(fiche.error);
        if (ops.error) throw traduire(ops.error);
        setTotaux(t); setNom(fiche.data?.[0]?.nom ?? '');
        const s: Record<string, number> = {};
        for (const o of (ops.data as { caisse_id: string; sens: string; montant: number; emprunt_id: string | null }[]).filter((x) => !x.emprunt_id)) s[o.caisse_id] = (s[o.caisse_id] ?? 0) + (o.sens === 'entree' ? o.montant : -o.montant);
        setMesTotaux(s);
        const cl: Record<string, Rang[]> = {};
        for (const c of t.filter((x) => x.type === 'tontine')) {
          const r = await client.rpc('classement_cotisation', { p_caisse: c.caisse_id, p_assoc: assoc!.id });
          if (!r.error) cl[c.caisse_id] = r.data as Rang[];
        }
        setClassements(cl); setErreur(null);
      } catch { setErreur('Chargement impossible. Vérifiez votre connexion.'); }
    })();
  }, [client, assoc, membreId]);

  const actives = (caisses ?? []).filter((c: Caisse) => c.active);
  return (
    <div className="flex flex-col gap-4">
      {erreur && <p role="alert" className="text-erreur">{erreur}</p>}
      <div className="carte">
        <p className="text-xs text-doux">Bonjour</p>
        <h2 className="titre text-2xl" data-testid="mon-nom">{nom || '…'}</h2>
      </div>
      <section className="flex flex-col gap-3" aria-label="Mes versements">
        <h2 className="titre text-xl">Mes versements</h2>
        {actives.map((c) => (
          <div key={c.id} className="carte" style={{ borderLeft: `6px solid ${c.couleur}` }} data-testid="ma-caisse">
            <p className="font-bold">{c.nom}</p>
            <p className="titre text-2xl">{f(mesTotaux[c.id] ?? 0)}</p>
            <p className="text-xs text-doux">{c.type === 'epargne' ? 'Votre solde d’épargne' : c.type === 'tontine' ? 'Total de vos cotisations (remises déduites)' : 'Total de vos versements'}</p>
          </div>
        ))}
      </section>
      {membreId && <SyntheseMembre membreId={membreId} possessif="ma" />}
      {Object.entries(classements).map(([id, liste]) => (
        <section key={id} className="flex flex-col gap-2" aria-label="Classement">
          <h2 className="titre text-xl">Classement – {totaux.find((t) => t.caisse_id === id)?.nom}</h2>
          <ol className="carte flex flex-col gap-1 py-2">
            {liste.map((r) => (
              <li key={r.rang} className="flex items-center gap-3 py-1 text-sm" style={r.est_moi ? { fontWeight: 700, color: 'var(--c-principale)' } : undefined}>
                <span className="w-6 text-right">{r.rang}.</span><span className="flex-1">{r.nom}{r.est_moi ? ' (vous)' : ''}</span>
                <span className="text-xs text-doux">{r.statut === 'servie' ? 'Servie' : ''}</span>
              </li>
            ))}
            {liste.length === 0 && <li className="text-sm text-doux">Classement à établir.</li>}
          </ol>
        </section>
      ))}
      <VieAssociation />
      <section className="flex flex-col gap-2" aria-label="Caisses de l'association">
        <h2 className="titre text-xl">Les caisses de l'association</h2>
        <div className="carte flex flex-col gap-1">
          {totaux.map((t) => <div key={t.caisse_id} className="flex justify-between text-sm"><span>{t.nom}</span><b>{f(t.solde)}</b></div>)}
        </div>
      </section>
    </div>
  );
}
