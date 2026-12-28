import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MarquePlateforme } from '../auth/Coque';
import { useAssociation } from './AssociationContext';
import { majAssociation } from './api';
import { Caisses } from './sections/Caisses';
import { Demarches } from './sections/Demarches';
import { Identite } from './sections/Identite';
import { LogoCouleurs } from './sections/LogoCouleurs';
import { Regles } from './sections/Regles';
import { useCaisses } from './useCaisses';
import type { Association } from './types';

const ETAPES = ['Identité', 'Logo et couleurs', 'Caisses', 'Règles', 'Démarches'];

/** Assistant de démarrage en 5 étapes. Reprend là où on s'est arrêtée si l'association existe déjà. */
export function Assistant() {
  const { assoc, remplacer } = useAssociation();
  const [etape, setEtape] = useState(assoc ? 1 : 0);
  const navigate = useNavigate();

  const suivant = () => setEtape((e) => Math.min(e + 1, ETAPES.length - 1));
  const retour = () => setEtape((e) => Math.max(e - 1, 0));

  async function terminer(a: Association) {
    const fin = await majAssociation(a.id, { options: { ...a.options, assistant_termine: true } });
    remplacer(fin);
    navigate('/espace', { replace: true });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-5 px-4 py-6">
      <header className="flex flex-col items-center gap-2 text-center">
        <span className="text-principale"><MarquePlateforme taille={44} /></span>
        <h1 className="titre text-2xl">{assoc ? 'Configurons votre association' : 'Créons votre association'}</h1>
        <p className="text-sm text-doux" aria-live="polite">Étape {etape + 1} sur {ETAPES.length} : {ETAPES[etape]}</p>
        <ol className="flex gap-2" aria-hidden="true">
          {ETAPES.map((n, i) => <li key={n} className="h-2.5 w-10 rounded-full" style={{ background: i <= etape ? 'var(--c-principale)' : 'var(--c-bord)' }} />)}
        </ol>
      </header>
      <section className="carte" aria-label={ETAPES[etape]}>
        {etape === 0 && <Identite key="i" assoc={assoc} modeSlug="verrouille" libelle="Suivant" onSaved={(a) => { remplacer(a); suivant(); }} />}
        {assoc && etape === 1 && <EtapeLogo assoc={assoc} onSaved={(a) => { remplacer(a); suivant(); }} onRetour={retour} />}
        {assoc && etape === 2 && <EtapeCaisses assoc={assoc} onSaved={suivant} onRetour={retour} />}
        {assoc && etape === 3 && <Regles assoc={assoc} libelle="Suivant" onSaved={(a) => { remplacer(a); suivant(); }} onRetour={retour} />}
        {assoc && etape === 4 && <Demarches assoc={assoc} libelle="Terminer" onSaved={(a) => void terminer(a)} onRetour={retour} />}
      </section>
    </main>
  );
}

function EtapeLogo({ assoc, onSaved, onRetour }: { assoc: Association; onSaved: (a: Association) => void; onRetour: () => void }) {
  const { caisses } = useCaisses(assoc.id);
  if (!caisses) return <p className="text-doux">Chargement…</p>;
  return <LogoCouleurs assoc={assoc} caisses={caisses} libelle="Suivant" onSaved={onSaved} onRetour={onRetour} />;
}

function EtapeCaisses({ assoc, onSaved, onRetour }: { assoc: Association; onSaved: () => void; onRetour: () => void }) {
  const { caisses, recharger } = useCaisses(assoc.id);
  if (!caisses) return <p className="text-doux">Chargement…</p>;
  return <Caisses assoc={assoc} caisses={caisses} libelle="Suivant" onSaved={() => { void recharger(); onSaved(); }} onRetour={onRetour} />;
}
