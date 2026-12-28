/** Déclenche le téléchargement d'un fichier généré dans le navigateur. */
export function telecharger(nom: string, contenu: Blob | string, type = 'text/csv;charset=utf-8'): void {
  const blob = typeof contenu === 'string' ? new Blob([contenu], { type }) : contenu;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nom; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
