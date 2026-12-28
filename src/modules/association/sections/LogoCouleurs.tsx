import { useEffect, useRef, useState, type FormEvent } from 'react';
import { majAssociation, televerserLogo } from '../api';
import { Apercu } from '../Apercu';
import { canvasVersPng, chargerImage, chargerImageUrl, dessinerRecadrage, pixelsDuCanvas, TAILLE_MAX_FICHIER } from '../logo';
import { assurerTexteBlanc, contraste, hexVersRgb } from '../../../lib/couleurs';
import { PALETTES } from '../../../lib/palettes';
import { proposerPalettes, type PropositionLogo } from '../../../lib/propositionsLogo';
import type { Caisse, PropsSection } from '../types';
import { Champ, PiedSection, useEnregistrer } from '../ui';

/** Étape 2 — Logo et couleurs : import, recadrage carré, 3 couleurs proposées, aperçu en direct. */
export function LogoCouleurs({ assoc, onSaved, libelle, onRetour, caisses }: PropsSection & { caisses: Caisse[] }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [recadre, setRecadre] = useState<Blob | null>(null);
  const [apercuLogo, setApercuLogo] = useState<string | null>(assoc.logo_url);
  const [principale, setPrincipale] = useState(assoc.couleur_principale);
  const [secondaire, setSecondaire] = useState(assoc.couleur_secondaire);
  const [accent, setAccent] = useState(assoc.couleur_accent);
  const [message, setMessage] = useState<string | null>(null);
  const [propositions, setPropositions] = useState<PropositionLogo[]>([]);
  const [analyse, setAnalyse] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  useEffect(() => { if (image && canvas.current) dessinerRecadrage(canvas.current, image, zoom, x, y, 240); }, [image, zoom, x, y]);
  useEffect(() => () => { if (apercuLogo?.startsWith('blob:')) URL.revokeObjectURL(apercuLogo); }, [apercuLogo]);

  async function choisir(fichier: File | undefined) {
    setErreur(null); setMessage(null);
    if (!fichier) return;
    if (!['image/png', 'image/jpeg'].includes(fichier.type)) { setErreur('Choisissez une image PNG ou JPG.'); return; }
    if (fichier.size > TAILLE_MAX_FICHIER) { setErreur('Image trop lourde (5 Mo maximum).'); return; }
    try { setImage(await chargerImage(fichier)); setZoom(1); setX(0); setY(0); }
    catch { setErreur("Cette image ne peut pas être lue. Essayez-en une autre."); }
  }

  async function validerRecadrage() {
    if (!image) return;
    const grand = document.createElement('canvas');
    dessinerRecadrage(grand, image, zoom, x, y);
    const png = await canvasVersPng(grand);
    setRecadre(png);
    setApercuLogo(URL.createObjectURL(png));
    proposerD(pixelsDuCanvas(grand), true);
    setImage(null);
  }

  /** Calcule les palettes d'après le logo ; `appliquer` choisit tout de suite la première (logo tout juste importé). */
  function proposerD(pixels: ArrayLike<number>, appliquer: boolean) {
    const liste = proposerPalettes(pixels);
    setPropositions(liste);
    if (liste.length === 0) { setMessage("Ce logo n'a pas de couleur nette (il est surtout blanc, noir ou gris) : choisissez une palette ou vos couleurs ci-dessous."); return; }
    if (appliquer) { choisirPalette(liste[0], false); setMessage(`${liste.length} palettes ont été proposées d'après votre logo ; la première est déjà choisie. Vous pouvez en prendre une autre ou modifier les couleurs.`); }
    else setMessage(`${liste.length} palettes proposées d'après votre logo : choisissez-en une.`);
  }

  function choisirPalette(pa: { principale: string; secondaire: string; accent: string; nom?: string }, annoncer = true) {
    setPrincipale(pa.principale); setSecondaire(pa.secondaire); setAccent(pa.accent);
    if (annoncer) setMessage(`Palette « ${pa.nom} » choisie : pensez à enregistrer.`);
  }

  /** Logo déjà enregistré : on relit ses pixels pour proposer des couleurs, sans le renvoyer. */
  async function analyserLogoEnregistre() {
    if (!assoc.logo_url) return;
    setErreur(null); setMessage(null); setAnalyse(true);
    try {
      const img = await chargerImageUrl(assoc.logo_url);
      const c = document.createElement('canvas');
      dessinerRecadrage(c, img, 1, 0, 0);
      proposerD(pixelsDuCanvas(c), false);
    } catch { setErreur("Le logo n'a pas pu être relu ici. Importez-le de nouveau pour obtenir des propositions de couleurs."); }
    finally { setAnalyse(false); }
  }

  const lisible = contraste(hexVersRgb(principale), { r: 255, g: 255, b: 255 }) >= 4.5;

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => {
      const patch: Record<string, unknown> = { couleur_principale: principale, couleur_secondaire: secondaire, couleur_accent: accent };
      if (recadre) patch.logo_url = await televerserLogo(assoc.id, recadre);
      onSaved(await majAssociation(assoc.id, patch));
      setRecadre(null);
    });
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <Champ label="Logo (PNG ou JPG)" aide="Il sera affiché en médaillon rond. Facultatif.">
        <input className="champ py-3" type="file" accept="image/png,image/jpeg" onChange={(e) => void choisir(e.target.files?.[0])} />
      </Champ>

      {image && (
        <div className="carte flex flex-col items-center gap-3">
          <canvas ref={canvas} width={240} height={240} className="rounded-full border-2 border-bord bg-white" aria-label="Recadrage du logo" />
          <label className="flex w-full flex-col gap-1 text-sm">Zoom<input type="range" min="1" max="3" step="0.05" value={zoom} onChange={(e) => setZoom(+e.target.value)} /></label>
          <label className="flex w-full flex-col gap-1 text-sm">Gauche ↔ droite<input type="range" min="-1" max="1" step="0.05" value={x} onChange={(e) => setX(+e.target.value)} /></label>
          <label className="flex w-full flex-col gap-1 text-sm">Haut ↕ bas<input type="range" min="-1" max="1" step="0.05" value={y} onChange={(e) => setY(+e.target.value)} /></label>
          <button type="button" className="btn" onClick={() => void validerRecadrage()}>Valider le recadrage</button>
        </div>
      )}
      {assoc.logo_url && !image && propositions.length === 0 && (
        <button type="button" className="btn btn-doux self-start" disabled={analyse} onClick={() => void analyserLogoEnregistre()} data-testid="proposer-logo">
          {analyse ? 'Analyse du logo…' : 'Proposer des couleurs d’après mon logo'}
        </button>
      )}
      {message && <p role="status" className="text-sm text-principale">{message}</p>}

      {propositions.length > 0 && (
        <fieldset className="flex flex-col gap-2" data-testid="propositions-logo">
          <legend className="mb-1 text-sm font-medium">D’après votre logo</legend>
          <div className="grid grid-cols-2 gap-2">
            {propositions.map((pa) => <BoutonPalette key={pa.id} pa={pa} id={pa.id} choisie={pa.principale === principale.toLowerCase() && pa.accent === accent.toLowerCase()} onChoisir={() => choisirPalette(pa)} />)}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Palettes toutes prêtes</legend>
        <div className="grid grid-cols-2 gap-2">
          {PALETTES.map((pa) => <BoutonPalette key={pa.id} pa={pa} id={pa.id} choisie={pa.principale === principale.toLowerCase() && pa.accent === accent.toLowerCase()} onChoisir={() => choisirPalette(pa)} />)}
        </div>
      </fieldset>

      <fieldset className="grid grid-cols-3 gap-3">
        <legend className="mb-2 text-sm font-medium">Couleurs</legend>
        {([['Principale', principale, setPrincipale], ['Secondaire', secondaire, setSecondaire], ['Accent', accent, setAccent]] as const).map(([nom, val, set]) => (
          <label key={nom} className="flex flex-col items-center gap-1 text-xs">
            <input type="color" value={val} onChange={(e) => set(e.target.value)} className="h-14 w-full cursor-pointer rounded-xl border-2 border-bord bg-transparent p-1" aria-label={`Couleur ${nom.toLowerCase()}`} />
            {nom}
          </label>
        ))}
      </fieldset>
      {!lisible && (
        <p role="alert" className="text-sm text-erreur">
          Le texte blanc sera difficile à lire sur la couleur principale.{' '}
          <button type="button" className="underline" onClick={() => setPrincipale(assurerTexteBlanc(principale))}>Corriger automatiquement</button>
        </p>
      )}

      <Apercu nom={assoc.nom} sousTitre={assoc.sous_titre} logoUrl={apercuLogo} devise={assoc.devise}
        principale={principale} secondaire={secondaire} accent={accent} caisses={caisses.filter((c) => c.active)} />
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} onRetour={onRetour} />
    </form>
  );
}

function BoutonPalette({ pa, id, choisie, onChoisir }: { pa: { nom: string; principale: string; secondaire: string; accent: string }; id: string; choisie: boolean; onChoisir: () => void }) {
  return (
    <button type="button" className="btn btn-doux flex-col gap-1 py-2 text-sm" aria-pressed={choisie} data-testid={`palette-${id}`}
      style={choisie ? { borderColor: 'var(--c-principale)', borderWidth: 3 } : undefined} onClick={onChoisir}>
      <span className="flex gap-1" aria-hidden="true">{[pa.principale, pa.secondaire, pa.accent].map((c) => <span key={c} className="h-5 w-5 rounded-full border border-bord" style={{ background: c }} />)}</span>
      {pa.nom}
    </button>
  );
}
