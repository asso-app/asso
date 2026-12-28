import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../../lib/supabase';
import { listerTypesAmende, type TypeAmende } from '../../tresorerie/api';
import { TypesAmende } from '../../tresorerie/TypesAmende';
import { enregistrerCaisses } from '../api';
import { TYPES_CAISSE } from '../modeles';
import type { Association, Caisse, TypeCaisse } from '../types';
import { PiedSection, useEnregistrer } from '../ui';

/** Étape 3 — Caisses : renommer, ajouter, supprimer, réordonner, choisir type, couleur, montant habituel. */
export function Caisses({ assoc, caisses, onSaved, libelle, onRetour }: {
  assoc: Association; caisses: Caisse[]; onSaved: () => void; libelle: string; onRetour?: () => void;
}) {
  const [liste, setListe] = useState<Caisse[]>(() => caisses.filter((c) => c.active));
  const [retirees, setRetirees] = useState<Caisse[]>([]);
  const [info, setInfo] = useState<string | null>(null);
  const [types, setTypes] = useState<TypeAmende[]>([]);
  const [typesDe, setTypesDe] = useState<Caisse | null>(null);
  const chargerTypes = () => { void listerTypesAmende(supabase, assoc.id).then(setTypes).catch(() => setTypes([])); };
  useEffect(chargerTypes, [assoc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dejaAmendes = (id: string) => caisses.some((x) => x.id === id && x.type === 'amendes');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  const modifier = (id: string, patch: Partial<Caisse>) => setListe((l) => l.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const deplacer = (i: number, d: -1 | 1) => setListe((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const retirer = (c: Caisse) => {
    setListe((l) => l.filter((x) => x.id !== c.id));
    if (!c.id.startsWith('nouvelle-')) setRetirees((r) => [...r, c]);
  };
  const ajouter = () => setListe((l) => [...l, {
    id: `nouvelle-${Date.now()}-${l.length}`, association_id: assoc.id, nom: '', type: 'simple', couleur: assoc.couleur_secondaire, montant_defaut: 0, ordre: l.length + 1, active: true, cloturee_le: null, objectif: null, objectif_date: null,
  }]);

  function envoyer(e: FormEvent) {
    e.preventDefault();
    const noms = liste.map((c) => c.nom.trim().toLowerCase());
    if (liste.length === 0) { setErreur('Gardez au moins une caisse.'); return; }
    if (noms.some((n) => !n)) { setErreur('Chaque caisse doit avoir un nom.'); return; }
    if (new Set(noms).size !== noms.length) { setErreur('Deux caisses ne peuvent pas porter le même nom.'); return; }
    void lancer(async () => {
      const { desactivees } = await enregistrerCaisses(assoc.id, liste, retirees);
      setRetirees([]);
      setInfo(desactivees.length ? `« ${desactivees.join('», « ')} » contient déjà des opérations : elle est désactivée plutôt que supprimée, l'historique est conservé.` : null);
      onSaved();
    });
  }

  return (
    <>
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {liste.map((c, i) => (
          <li key={c.id} className="carte flex flex-col gap-3" style={{ borderLeft: `6px solid ${c.couleur}` }}>
            <div className="flex items-center gap-2">
              <input className="champ" value={c.nom} placeholder="Nom de la caisse" aria-label={`Nom de la caisse ${i + 1}`} onChange={(e) => modifier(c.id, { nom: e.target.value })} />
              <button type="button" className="btn btn-doux px-0" aria-label="Monter" disabled={i === 0} onClick={() => deplacer(i, -1)}>↑</button>
              <button type="button" className="btn btn-doux px-0" aria-label="Descendre" disabled={i === liste.length - 1} onClick={() => deplacer(i, 1)}>↓</button>
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium">Type
                <select className="champ" value={c.type} onChange={(e) => modifier(c.id, { type: e.target.value as TypeCaisse })}>
                  {TYPES_CAISSE.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
                </select>
              </label>
              <label className="flex flex-col items-center gap-1 text-xs font-medium">Couleur
                <input type="color" value={c.couleur} onChange={(e) => modifier(c.id, { couleur: e.target.value })} className="h-12 w-14 cursor-pointer rounded-xl border-2 border-bord bg-transparent p-1" />
              </label>
            </div>
            {c.type === 'amendes' ? (
              <div className="flex flex-col gap-2 rounded-xl border-2 border-bord p-3" data-testid="types-de-la-caisse">
                <p className="text-xs font-medium">Types d'amende de cette caisse</p>
                {dejaAmendes(c.id) ? (<>
                  <p className="text-sm">{types.filter((t) => t.caisse_id === c.id).map((t) => t.nom + (t.active ? '' : ' (désactivé)')).join(' · ') || 'Aucun type pour le moment.'}</p>
                  <button type="button" className="btn btn-doux self-start" onClick={() => setTypesDe(c)}>Gérer les types d'amende ({types.filter((t) => t.caisse_id === c.id).length})</button>
                </>) : <p className="text-xs text-doux">Enregistrez d'abord les caisses : vous pourrez ensuite nommer les types d'amende (retard, absence répétée…), sans limite.</p>}
              </div>
            ) : (
            <label className="flex flex-col gap-1 text-xs font-medium">Montant habituel par membre et par séance ({assoc.devise})
              <input className="champ" type="number" inputMode="numeric" min={0} step={1} value={c.montant_defaut}
                onChange={(e) => modifier(c.id, { montant_defaut: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </label>
            )}
            {c.type !== 'amendes' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium">Objectif à atteindre ({assoc.devise})
                  <input className="champ" type="number" inputMode="numeric" min={0} step={1} placeholder="Aucun" aria-label={`Objectif de ${c.nom || 'la caisse'}`} value={c.objectif ?? ''}
                    onChange={(e) => { const n = Math.max(0, Math.round(Number(e.target.value) || 0)); modifier(c.id, n > 0 ? { objectif: n } : { objectif: null, objectif_date: null }); }} />
                </label>
                {c.objectif ? (
                  <label className="flex flex-col gap-1 text-xs font-medium">Avant le (facultatif)
                    <input className="champ" type="date" aria-label={`Date limite de l'objectif de ${c.nom || 'la caisse'}`} value={c.objectif_date ?? ''} onChange={(e) => modifier(c.id, { objectif_date: e.target.value || null })} />
                  </label>
                ) : <span />}
              </div>
            )}
            <button type="button" className="self-start text-sm text-erreur underline" style={{ minHeight: 44 }} onClick={() => retirer(c)}>Supprimer cette caisse</button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-doux" onClick={ajouter}>+ Ajouter une caisse</button>
      {info && <p role="status" className="text-sm text-doux">{info}</p>}
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} onRetour={onRetour} />
    </form>
    {typesDe && <TypesAmende client={supabase} assoc={assoc} types={types} caisses={caisses} caisseId={typesDe.id} onClose={() => setTypesDe(null)} onSaved={(m) => { setTypesDe(null); setInfo(m ?? null); chargerTypes(); }} />}
    </>
  );
}
