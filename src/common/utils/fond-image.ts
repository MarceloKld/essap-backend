import sharp from 'sharp';

/**
 * Rend TRANSPARENT le fond uni qui entoure un logo (typique d'un JPEG, qui n'a pas de transparence).
 *
 * Principe : on repère la couleur du fond dans les 4 coins, puis on « remplit » depuis les bords de l'image
 * tous les pixels de cette couleur qui sont reliés à l'extérieur. Ce qui est à l'intérieur du logo n'est jamais touché.
 *
 * Par prudence, l'image est renvoyée INCHANGÉE si :
 *  - elle a déjà de la transparence ;
 *  - les 4 coins n'ont pas la même couleur (fond dégradé ou photo) ;
 *  - le fond n'est pas clair ;
 *  - presque rien n'est à retirer.
 */
export async function retirerFondUni(source: Buffer, tolerance = 40): Promise<Buffer> {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) return source;
  const largeur = info.width;
  const hauteur = info.height;

  // 1) Couleur du fond = moyenne des 4 coins
  const coins = [
    [0, 0], [largeur - 1, 0], [0, hauteur - 1], [largeur - 1, hauteur - 1],
  ].map(([x, y]) => {
    const i = (y * largeur + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  });
  if (coins.some((c) => c[3] < 250)) return source; // le logo a déjà une transparence
  const fond = [0, 1, 2].map((k) => Math.round(coins.reduce((somme, c) => somme + c[k], 0) / 4));
  const ecartAuFond = (i: number): number =>
    Math.max(Math.abs(data[i] - fond[0]), Math.abs(data[i + 1] - fond[1]), Math.abs(data[i + 2] - fond[2]));
  if (coins.some((c) => Math.max(Math.abs(c[0] - fond[0]), Math.abs(c[1] - fond[1]), Math.abs(c[2] - fond[2])) > 12)) return source;
  if ((fond[0] + fond[1] + fond[2]) / 3 < 190) return source; // fond sombre : on ne touche pas

  // 2) Remplissage depuis les bords (on avance de pixel voisin en pixel voisin)
  const visite = new Uint8Array(largeur * hauteur);
  const pile = new Int32Array(largeur * hauteur);
  let sommet = 0;
  const empiler = (x: number, y: number): void => {
    const p = y * largeur + x;
    if (visite[p] === 1 || ecartAuFond(p * 4) > tolerance) return;
    visite[p] = 1;
    pile[sommet++] = p;
  };
  for (let x = 0; x < largeur; x++) {
    empiler(x, 0);
    empiler(x, hauteur - 1);
  }
  for (let y = 0; y < hauteur; y++) {
    empiler(0, y);
    empiler(largeur - 1, y);
  }
  while (sommet > 0) {
    const p = pile[--sommet];
    const x = p % largeur;
    const y = (p - x) / largeur;
    if (x > 0) empiler(x - 1, y);
    if (x < largeur - 1) empiler(x + 1, y);
    if (y > 0) empiler(x, y - 1);
    if (y < hauteur - 1) empiler(x, y + 1);
  }

  // 3) Les pixels du fond deviennent transparents
  let retires = 0;
  for (let p = 0; p < largeur * hauteur; p++) {
    if (visite[p] === 1) {
      data[p * 4 + 3] = 0;
      retires++;
    }
  }
  if (retires < largeur * hauteur * 0.02) return source; // presque rien à retirer

  // 4) Bord adouci : les pixels juste à côté du fond, presque de sa couleur, deviennent semi-transparents
  //    (évite un liseré clair autour du logo)
  for (let y = 0; y < hauteur; y++) {
    for (let x = 0; x < largeur; x++) {
      const p = y * largeur + x;
      if (visite[p] === 1) continue;
      const voisinRetire =
        (x > 0 && visite[p - 1] === 1) || (x < largeur - 1 && visite[p + 1] === 1) ||
        (y > 0 && visite[p - largeur] === 1) || (y < hauteur - 1 && visite[p + largeur] === 1);
      if (!voisinRetire) continue;
      const ecart = ecartAuFond(p * 4);
      if (ecart < tolerance * 2.5) {
        data[p * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, (ecart - tolerance) / (tolerance * 1.5))));
      }
    }
  }

  return sharp(data, { raw: { width: largeur, height: hauteur, channels: 4 } }).png().toBuffer();
}