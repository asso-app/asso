// Recadrage carré du logo (zoom + position) et extraction des couleurs.
import { extraireCouleurs } from '../../lib/couleurs';

export const TAILLE_LOGO = 512;
export const TAILLE_MAX_FICHIER = 5 * 1024 * 1024;

export function chargerImage(fichier: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image illisible')); };
    img.src = url;
  });
}

/** zoom ≥ 1 ; x et y entre -1 et 1 (0 = centré). */
export function dessinerRecadrage(canvas: HTMLCanvasElement, img: HTMLImageElement, zoom: number, x: number, y: number, taille = TAILLE_LOGO) {
  canvas.width = taille; canvas.height = taille;
  const ctx = canvas.getContext('2d')!;
  const cote = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
  const jeuX = img.naturalWidth - cote, jeuY = img.naturalHeight - cote;
  const sx = jeuX / 2 + (x * jeuX) / 2, sy = jeuY / 2 + (y * jeuY) / 2;
  ctx.clearRect(0, 0, taille, taille);
  ctx.drawImage(img, sx, sy, cote, cote, 0, 0, taille, taille);
}

export const canvasVersPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));

/** Pixels du logo réduit à 64 × 64 : suffisant pour trouver les couleurs. */
export function pixelsDuCanvas(canvas: HTMLCanvasElement) {
  const petit = document.createElement('canvas');
  petit.width = 64; petit.height = 64;
  const ctx = petit.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, 64, 64);
  return ctx.getImageData(0, 0, 64, 64).data;
}

export const couleursDuCanvas = (canvas: HTMLCanvasElement) => extraireCouleurs(pixelsDuCanvas(canvas));

/** Logo déjà enregistré (adresse publique). Échoue proprement si le navigateur refuse d'en lire les pixels. */
export function chargerImageUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('logo illisible'));
    img.src = url;
  });
}
