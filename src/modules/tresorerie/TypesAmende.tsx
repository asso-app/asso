import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from '../../components/Modal';
import type { Association, Caisse } from '../association/types';
import { PiedSection, useEnregistrer } from '../association/ui';
import { creerTypeAmende, majTypeAmende, supprimerTypeAmende, type TypeAmende } from './api';

interface LigneType { id: string; nom: string; montant_defaut: number; caisse_id: string; active: boolean }
const entier = (v: string) => Math.max(0, Math.round(Number(v) || 0));

/**
 * Barème : nommer les types d'amende (Retard, Absence répétée, Événement obligatoire manqué…), sans limite de nombre.
 * Chaque type a un montant habituel et va dans une caisse de type « Amendes ».
 * Avec `caisseId`, on ne montre et n'ajoute que les types de cette caisse (réglage d'une caisse).
 */
export function TypesAmende({ client, assoc, types, caisses, caisseId, onClose, onSaved }: {
  client: SupabaseClient; assoc: Association; types: TypeAmende[]; caisses: Caisse[]; caisseId?: string;
  onClose: () => void; onSaved: (message?: string) => void;
}) {
  const eligibles = caisses.filter((c) => c.active && c.type === 'amendes' && (!caisseId || c.id === caisseId));
  const montres = caisseId ? types.filter((t) => t.caisse_id === caisseId) : types;
  const [liste, setListe] = useState<LigneType[]>(() => montres.map((t) => ({ id: t.id, nom: t.nom, montant_defaut: t.montant_defaut, caisse_id: t.caisse_id, active: t.active })));
  const [retires, setRetires] = useState<string[]>([]);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const modifier = (id: string, patch: Partial<LigneType>) => setListe((l) => l.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const ajouter = () => setListe((l) => [...l, { id: `nouveau-${Date.now()}-${l.length}`, nom: '', montant_defaut: 0, caisse_id: caisseId ?? l[l.length - 1]?.caisse_id ?? eligibles[0]?.id ?? '', active: true }]);
  const retirer = (t: LigneType) => { setListe((l) => l.filter((x) => x.id !== t.id)); if (!t.id.startsWith('nouveau-')) setRetires((r) => [...r, t.id]); };
  const nomCaisse = (id: string) => caisses.find((c) => c.id === id)?.nom ?? '—';
  const choixCaisse = !caisseId && eligibles.length > 1;

  function envoyer(e: FormEvent) {
    e.preventDefault();
    const noms = liste.map((t) => t.nom.trim().toLowerCase());
    if (noms.some((n) => !n)) { setErreur('Chaque type doit avoir un nom.'); return; }
    if (new Set(noms).size !== noms.length) { setErreur('Deux types ne peuvent pas porter le même nom.'); return; }
    if (liste.some((t) => !t.caisse_id)) { setErreur("Il faut d'abord une caisse de type « Amendes » (Réglages › Caisses)."); return; }
    void lancer(async () => {
      const gardes: string[] = [];
      for (const id of retires) {
        try { await supprimerTypeAmende(client, id); }
        catch {
          // Déjà utilisé : on le désactive, l'historique garde son nom
          const t = types.find((x) => x.id === id);
          await majTypeAmende(client, id, { active: false });
          if (t) gardes.push(t.nom);
        }
      }
      for (const [i, t] of liste.entries()) {
        const ligne = { nom: t.nom.trim(), montant_defaut: t.montant_defaut, caisse_id: t.caisse_id, active: t.active };
        if (t.id.startsWith('nouveau-')) await creerTypeAmende(client, assoc.id, ligne, 100 + i);
        else await majTypeAmende(client, t.id, { ...ligne, ordre: 100 + i });
      }
      onSaved(gardes.length ? `« ${gardes.join('», « ')} » a déjà servi : il est désactivé plutôt que supprimé, l'historique est conservé.` : 'Types d’amende enregistrés.');
    });
  }
  return (
    <Modal titre={caisseId ? `Types d'amende – ${nomCaisse(caisseId)}` : "Types d'amende"} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-xs text-doux">Nommez autant de types d'amende que vous voulez (retard, absence répétée, événement obligatoire manqué…). Le montant habituel est proposé à chaque amende (0 = montant libre). Toutes entrent dans la caisse « Amendes » ; le détail par type reste visible.</p>
        {eligibles.length === 0 && <p role="alert" className="text-sm text-erreur">Aucune caisse de type « Amendes » : créez-en une dans Réglages › Caisses.</p>}
        <ul className="flex flex-col gap-3">
          {liste.map((t, i) => (
            <li key={t.id} className="carte flex flex-col gap-3" data-testid="type-amende" style={t.active ? undefined : { opacity: 0.7 }}>
              <div className="flex items-center gap-2">
                <input className="champ" value={t.nom} placeholder="Nom du type (ex. Retard)" aria-label={`Nom du type d'amende ${i + 1}`} onChange={(e) => modifier(t.id, { nom: e.target.value })} />
                <button type="button" className="btn btn-doux px-3 text-erreur" aria-label={`Retirer ${t.nom || 'ce type'}`} onClick={() => retirer(t)}>✕</button>
              </div>
              <div className={choixCaisse ? 'grid gap-3 sm:grid-cols-2' : ''}>
                <label className="flex flex-col gap-1 text-xs font-medium">Montant habituel ({assoc.devise})
                  <input className="champ" type="number" inputMode="numeric" min={0} step={1} aria-label={`Montant habituel de ${t.nom || 'ce type'}`} value={t.montant_defaut || ''} placeholder="0 = libre" onChange={(e) => modifier(t.id, { montant_defaut: entier(e.target.value) })} />
                </label>
                {choixCaisse && (
                  <label className="flex flex-col gap-1 text-xs font-medium">Versée dans la caisse
                    <select className="champ" value={t.caisse_id} aria-label={`Caisse de ${t.nom || 'ce type'}`} onChange={(e) => modifier(t.id, { caisse_id: e.target.value })}>
                      {!eligibles.some((c) => c.id === t.caisse_id) && t.caisse_id && <option value={t.caisse_id}>{nomCaisse(t.caisse_id)}</option>}
                      {eligibles.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={t.active} onChange={(e) => modifier(t.id, { active: e.target.checked })} />
                Proposé pour les nouvelles amendes
              </label>
            </li>
          ))}
          {liste.length === 0 && <li className="carte text-center text-doux">🌱 Aucun type d'amende.</li>}
        </ul>
        <button type="button" className="btn btn-doux self-start" onClick={ajouter} disabled={eligibles.length === 0}>+ Ajouter un type</button>
        <PiedSection libelle="Enregistrer les types" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
