/**
 * DESSIN DU REÇU : A4 ou ticket thermique 58 / 80 mm.
 * pdfkit n'embarque que des polices « Latin » (Helvetica) : on évite donc les symboles exotiques
 * et on formate nous-mêmes les nombres et les dates (le formatage « fr » du système met des
 * espaces insécables que Helvetica ne sait pas dessiner).
 */
import PDFDocument from 'pdfkit';
import type { SnapshotRecu } from '../snapshot-recu.js';

type Doc = PDFKit.PDFDocument;
export type FormatRecu = 'a4' | '58' | '80';

export interface DonneesPdfRecu {
  numero: string;
  mention: string; // ORIGINAL | DUPLICATA n°X | ANNULÉ
  annule: boolean;
  motifAnnulation: string | null;
  contenu: SnapshotRecu;
  caissier: string | null;
  logo: Buffer | null; // PNG
  lien: string | null; // « Remplace le reçu R-… » ou « Remplacé par le reçu R-… »
  photo: Buffer | null; // JPEG : la photo de l'étudiant, pour que le surveillant vérifie son identité
}

const BLEU = '#1F3A5F';
const NOIR = '#111111';
const GRIS = '#5F6B7A';
const ROUGE = '#B3261E';
const VERT = '#1B7F3B';
const ORANGE = '#B26A00';
const BLANC = '#FFFFFF';

const MODES: Record<string, string> = { ESPECES: 'Espèces', MOBILE_MONEY: 'Mobile money', BANQUE: 'Dépôt ou virement bancaire' };

// ---------------------------------------------------------------------------------------
//  Mise en forme
// ---------------------------------------------------------------------------------------
const groupes = (entier: string): string => entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** « 20000.00 » + FC devient « 20 000,00 FC » */
export function montant(texte: string, devise: string): string {
  const [entier = '0', decimales = '00'] = texte.split('.');
  return `${groupes(entier)},${decimales.padEnd(2, '0').slice(0, 2)} ${devise}`;
}

/** « 2900.000000 » devient « 2 900 » (les zéros inutiles disparaissent) */
function tauxTexte(taux: string): string {
  const [entier = '0', decimales = ''] = taux.split('.');
  const utiles = decimales.replace(/0+$/, '');
  return utiles ? `${groupes(entier)},${utiles}` : groupes(entier);
}

const estZero = (texte: string): boolean => Number(texte) === 0;

/** Date et heure de Kinshasa : « 05/12/2026 14:32 » */
function dateHeure(iso: string): string {
  const parties = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Kinshasa', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const v = (type: string): string => parties.find((p) => p.type === type)?.value ?? '';
  return `${v('day')}/${v('month')}/${v('year')} ${v('hour')}:${v('minute')}`;
}

const couleurMention = (d: DonneesPdfRecu): string => (d.annule ? ROUGE : d.mention === 'ORIGINAL' ? VERT : ORANGE);

function enBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const morceaux: Buffer[] = [];
    doc.on('data', (m: Buffer) => morceaux.push(m));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);
  });
}

/** Grand texte en diagonale, très pâle, par-dessus le reçu (ANNULÉ, DUPLICATA). */
function filigrane(doc: Doc, texte: string, couleur: string, taille: number, largeur: number, hauteur: number): void {
  doc.save();
  doc.fillColor(couleur).fillOpacity(0.14).font('Helvetica-Bold').fontSize(taille);
  doc.rotate(-35, { origin: [largeur / 2, hauteur / 2] });
  const lg = doc.widthOfString(texte);
  doc.text(texte, (largeur - lg) / 2, hauteur / 2 - taille / 2, { lineBreak: false });
  doc.restore();
}

// ---------------------------------------------------------------------------------------
//  A4
// ---------------------------------------------------------------------------------------
/** Photo de l'étudiant (carrée), ou un cadre « Photo non disponible » : le surveillant sait alors qu'il doit vérifier autrement. */
function cadrePhoto(doc: Doc, photo: Buffer | null, x: number, y: number, taille: number, corps: number): void {
  if (photo) {
    try {
      doc.image(photo, x, y, { fit: [taille, taille], align: 'center', valign: 'center' });
      doc.save().rect(x, y, taille, taille).lineWidth(0.8).stroke(GRIS).restore();
      return;
    } catch {
      /* photo illisible : on affiche le cadre vide */
    }
  }
  doc.save().rect(x, y, taille, taille).lineWidth(0.6).dash(2, { space: 2 }).stroke(GRIS).restore();
  doc.font('Helvetica').fontSize(corps).fillColor(GRIS).text('Photo non disponible', x + 3, y + taille / 2 - corps, { width: taille - 6, align: 'center' });
}

function dessinerA4(doc: Doc, d: DonneesPdfRecu): void {
  const c = d.contenu;
  const LARGEUR_PAGE = 595.28;
  const HAUTEUR_PAGE = 841.89;
  const M = 40;
  const W = LARGEUR_PAGE - 2 * M;
  let y = 40;

  // ---- En-tête : logo, nom, adresse, téléphones
  let xTexte = M;
  let largeurTexte = W;
  if (d.logo) {
    try {
      doc.image(d.logo, M, y, { fit: [84, 84] });
      xTexte = M + 98;
      largeurTexte = W - 98;
    } catch {
      /* logo illisible : on continue sans */
    }
  }
  const aligne = xTexte === M ? 'center' : 'left';
  doc.font('Helvetica-Bold').fontSize(13).fillColor(NOIR).text(c.institut.nom ?? '', xTexte, y + 4, { width: largeurTexte, align: aligne });
  if (c.institut.sigle) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(BLEU).text(c.institut.sigle, xTexte, doc.y + 2, { width: largeurTexte, align: aligne });
  }
  const tels = [c.institut.telephone, c.institut.telephone2].filter((t): t is string => Boolean(t));
  const coordonnees = [c.institut.adresse, tels.length > 0 ? `Tél : ${tels.join(' / ')}` : null].filter((l): l is string => Boolean(l));
  doc.font('Helvetica').fontSize(8.5).fillColor(GRIS).text(coordonnees.join('\n'), xTexte, doc.y + 4, { width: largeurTexte, align: aligne });
  y = Math.max(doc.y, d.logo ? y + 84 : y) + 14;

  // ---- Bandeau du titre
  doc.save().rect(M, y, W, 36).fill(BLEU).restore();
  doc.font('Helvetica-Bold').fontSize(16).fillColor(BLANC).text('REÇU DE PAIEMENT', M + 14, y + 10, { width: W / 2 });
  doc.font('Helvetica-Bold').fontSize(12).fillColor(BLANC).text(`N° ${d.numero}`, M + W / 2, y + 12, { width: W / 2 - 14, align: 'right' });
  y += 36 + 10;

  // ---- Date et mention (ORIGINAL, DUPLICATA, ANNULÉ)
  const couleur = couleurMention(d);
  doc.font('Helvetica').fontSize(10).fillColor(NOIR).text(`Émis le ${dateHeure(c.paiement.valideLe ?? c.paiement.payeLe)}`, M, y + 7, { width: W / 2 });
  doc.save().roundedRect(M + W - 170, y, 170, 26, 4).lineWidth(1.5).stroke(couleur).restore();
  doc.font('Helvetica-Bold').fontSize(12).fillColor(couleur).text(d.mention, M + W - 170, y + 7, { width: 170, align: 'center' });
  y += 26 + 14;
  if (d.lien) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(ORANGE).text(d.lien, M, y - 6, { width: W });
    y += 14;
  }

  if (d.annule) {
    const texte = `PAIEMENT ANNULÉ${d.motifAnnulation ? ` - Motif : ${d.motifAnnulation}` : ''}`;
    doc.font('Helvetica-Bold').fontSize(10);
    const h = doc.heightOfString(texte, { width: W - 20 }) + 14;
    doc.save().roundedRect(M, y, W, h, 4).lineWidth(1).stroke(ROUGE).restore();
    doc.fillColor(ROUGE).text(texte, M + 10, y + 7, { width: W - 20 });
    y += h + 12;
  }

  const section = (titre: string): void => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(BLEU).text(titre.toUpperCase(), M, y, { width: W });
    y += 13;
    doc.save().moveTo(M, y).lineTo(M + W, y).lineWidth(0.7).stroke(BLEU).restore();
    y += 7;
  };
  const rangee = (g: string, v: string, gras = false, largeur = W - 160): void => {
    doc.font('Helvetica').fontSize(9.5).fillColor(GRIS).text(g, M, y, { width: 150 });
    doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(10.5).fillColor(NOIR);
    const h = doc.heightOfString(v, { width: largeur });
    doc.text(v, M + 160, y, { width: largeur });
    y += Math.max(h, 13) + 5;
  };

  // ---- Étudiant
  section('Étudiant');
  const yPhoto = y;
  cadrePhoto(doc, d.photo, M + W - 96, yPhoto, 96, 8);
  const largeurNom = W - 160 - 108; // on laisse la place à la photo
  rangee('Matricule', c.etudiant.matricule ?? '-', true, largeurNom);
  rangee('Nom complet', c.etudiant.nom, false, largeurNom);
  rangee('Classe', `${c.classe.code} - ${c.classe.filiere}`, false, largeurNom);
  rangee('Année académique', c.annee, false, largeurNom);
  y = Math.max(y, yPhoto + 96 + 8);
  y += 6;

  // ---- Paiement
  section('Paiement');
  rangee('Frais payé', c.frais.libelle, true);
  rangee('Mode de paiement', MODES[c.paiement.mode] ?? c.paiement.mode);
  if (c.paiement.reference) rangee('Référence', c.paiement.reference);
  if (c.paiement.compte) rangee('Compte bancaire', `${c.paiement.compte.banque} - ${c.paiement.compte.numero}`);
  y += 4;
  doc.save().roundedRect(M, y, W, 48, 6).fill('#EEF3F8').restore();
  doc.font('Helvetica').fontSize(9.5).fillColor(GRIS).text('MONTANT REÇU', M + 14, y + 19, { width: W / 2 });
  doc.font('Helvetica-Bold').fontSize(20).fillColor(NOIR).text(montant(c.paiement.montant, c.paiement.devise), M + 14, y + 13, { width: W - 28, align: 'right' });
  y += 48 + 10;
  if (c.conversion) {
    rangee('Taux appliqué', `1 USD = ${tauxTexte(c.conversion.taux)} FC`);
    rangee('Montant crédité au frais', montant(c.conversion.montantCredite, c.conversion.deviseFrais), true);
  }
  y += 6;

  // ---- Situation après ce paiement
  section('Situation après ce paiement');
  const s = c.situation;
  rangee('Reste à payer sur ce frais', estZero(s.resteFrais) ? 'Frais soldé' : montant(s.resteFrais, s.deviseFrais), true);
  const dettes = s.detteAcademique.filter((x) => !estZero(x.montant));
  if (dettes.length === 0) rangee('Dette académique totale', 'Aucune');
  else for (const x of dettes) rangee('Dette académique totale', montant(x.montant, x.devise), true);
  for (const x of s.retardAcademique.filter((r) => !estZero(r.montant))) rangee('Dont en retard de paiement', montant(x.montant, x.devise));

  // ---- Caissier, cachet et signature
  const ySign = Math.max(y + 16, 600);
  doc.font('Helvetica').fontSize(9.5).fillColor(GRIS).text('Caissier(ère)', M, ySign, { width: 220 });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(NOIR).text(d.caissier ?? '-', M, ySign + 14, { width: 240 });
  doc.save().roundedRect(M + W - 200, ySign, 200, 80, 6).lineWidth(0.8).dash(3, { space: 3 }).stroke(GRIS).restore();
  doc.font('Helvetica').fontSize(8).fillColor(GRIS).text('Cachet et signature', M + W - 200, ySign + 66, { width: 200, align: 'center' });

  // ---- Pied de page
  const nomLogiciel = c.institut.sigle ?? c.institut.nom ?? '';
  doc.font('Helvetica').fontSize(7.5).fillColor(GRIS).text(
    `Reçu généré par le système de gestion ${nomLogiciel}. Toute surcharge ou modification le rend invalide. Imprimé le ${dateHeure(new Date().toISOString())}.`,
    M, HAUTEUR_PAGE - 50, { width: W, align: 'center' },
  );

  // ---- Filigrane
  if (d.annule) filigrane(doc, 'ANNULÉ', ROUGE, 120, LARGEUR_PAGE, HAUTEUR_PAGE);
  else if (d.mention.startsWith('DUPLICATA')) filigrane(doc, 'DUPLICATA', GRIS, 90, LARGEUR_PAGE, HAUTEUR_PAGE);
}

// ---------------------------------------------------------------------------------------
//  Ticket thermique : le papier est un rouleau continu, la hauteur s'adapte au contenu.
//  Retourne la position verticale de fin de contenu.
// ---------------------------------------------------------------------------------------
function dessinerThermique(doc: Doc, d: DonneesPdfRecu, largeur: number, marge: number, base: number): number {
  const c = d.contenu;
  const x = marge;
  const w = largeur - 2 * marge;
  doc.x = x;
  doc.y = marge;

  const centre = (s: string, taille: number, gras = false, couleur = NOIR): void => {
    doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(taille).fillColor(couleur).text(s, x, doc.y, { width: w, align: 'center' });
  };
  const separateur = (): void => {
    const y = doc.y + 2;
    doc.save().moveTo(x, y).lineTo(x + w, y).lineWidth(0.5).dash(1.5, { space: 1.5 }).stroke(GRIS).restore();
    doc.y = y + 5;
  };
  // Libellé à gauche, valeur à droite ; si c'est trop long pour une ligne, on passe sur deux
  const paire = (g: string, v: string, gras = false): void => {
    doc.font('Helvetica').fontSize(base);
    const lg = doc.widthOfString(g);
    doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(base);
    const lv = doc.widthOfString(v);
    const y = doc.y;
    if (lg + lv + 6 <= w) {
      doc.font('Helvetica').fontSize(base).fillColor(GRIS).text(g, x, y, { width: w, align: 'left', lineBreak: false });
      doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(base).fillColor(NOIR).text(v, x, y, { width: w, align: 'right' });
    } else {
      doc.font('Helvetica').fontSize(base - 0.5).fillColor(GRIS).text(g, x, y, { width: w });
      doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(base).fillColor(NOIR).text(v, x, doc.y, { width: w, align: 'right' });
    }
    doc.y += 1.5;
  };

  // ---- En-tête
  if (d.logo) {
    try {
      const yLogo = doc.y;
      const h = Math.min(46, w * 0.5);
      doc.image(d.logo, x, yLogo, { fit: [w, h], align: 'center' });
      doc.y = yLogo + h + 4;
    } catch {
      /* logo illisible : on continue sans */
    }
  }
  centre(c.institut.nom ?? '', base + 1.5, true);
  if (c.institut.sigle) centre(c.institut.sigle, base + 0.5, true, BLEU);
  if (c.institut.adresse) centre(c.institut.adresse, base - 1, false, GRIS);
  const tels = [c.institut.telephone, c.institut.telephone2].filter((t): t is string => Boolean(t));
  if (tels.length > 0) centre(`Tél : ${tels.join(' / ')}`, base - 1, false, GRIS);
  separateur();

  // ---- Titre, numéro, date, mention
  centre('REÇU DE PAIEMENT', base + 1, true);
  centre(`N° ${d.numero}`, base, true);
  if (d.lien) centre(d.lien, base - 1, true, ORANGE);
  centre(dateHeure(c.paiement.valideLe ?? c.paiement.payeLe), base - 0.5, false, GRIS);
  const couleur = couleurMention(d);
  const yM = doc.y + 3;
  const hM = base + 9;
  doc.save().rect(x, yM, w, hM).lineWidth(1).stroke(couleur).restore();
  doc.font('Helvetica-Bold').fontSize(base + 1.5).fillColor(couleur).text(d.mention, x, yM + 4, { width: w, align: 'center' });
  doc.y = yM + hM + 4;
  if (d.annule && d.motifAnnulation) centre(`Motif : ${d.motifAnnulation}`, base - 1, false, ROUGE);
  separateur();

  // ---- Étudiant
  const taillePhoto = Math.min(Math.round(w * 0.4), 64);
  const yPhoto = doc.y + 2;
  cadrePhoto(doc, d.photo, x + (w - taillePhoto) / 2, yPhoto, taillePhoto, base - 2);
  doc.y = yPhoto + taillePhoto + 6;
  paire('Matricule', c.etudiant.matricule ?? '-', true);
  paire('Étudiant', c.etudiant.nom);
  paire('Classe', c.classe.code);
  paire('Année', c.annee);
  separateur();

  // ---- Paiement
  paire('Frais', c.frais.libelle);
  paire('Mode', MODES[c.paiement.mode] ?? c.paiement.mode);
  if (c.paiement.reference) paire('Réf.', c.paiement.reference);
  if (c.paiement.compte) {
    paire('Banque', c.paiement.compte.banque);
    paire('Compte', c.paiement.compte.numero);
  }
  doc.y += 2;
  centre('MONTANT REÇU', base - 0.5, false, GRIS);
  centre(montant(c.paiement.montant, c.paiement.devise), base + 6, true);
  if (c.conversion) {
    paire('Taux', `1 USD = ${tauxTexte(c.conversion.taux)} FC`);
    paire('Crédité', montant(c.conversion.montantCredite, c.conversion.deviseFrais), true);
  }
  separateur();

  // ---- Situation
  const s = c.situation;
  paire('Reste sur ce frais', estZero(s.resteFrais) ? 'Frais soldé' : montant(s.resteFrais, s.deviseFrais), true);
  const dettes = s.detteAcademique.filter((v) => !estZero(v.montant));
  if (dettes.length === 0) paire('Dette académique', 'Aucune');
  else for (const v of dettes) paire('Dette académique', montant(v.montant, v.devise), true);
  for (const v of s.retardAcademique.filter((r) => !estZero(r.montant))) paire('Dont en retard', montant(v.montant, v.devise));
  separateur();

  // ---- Caissier, cachet et signature
  paire('Caissier(ère)', d.caissier ?? '-');
  const yS = doc.y + 3;
  doc.save().rect(x, yS, w, 36).lineWidth(0.5).dash(2, { space: 2 }).stroke(GRIS).restore();
  doc.font('Helvetica').fontSize(base - 1.5).fillColor(GRIS).text('Cachet et signature', x, yS + 26, { width: w, align: 'center' });
  doc.y = yS + 36 + 6;
  centre('Conservez ce reçu.', base - 1.5, false, GRIS);
  centre(`Imprimé le ${dateHeure(new Date().toISOString())}`, base - 1.5, false, GRIS);
  return doc.y;
}

// ---------------------------------------------------------------------------------------
//  Point d'entrée
// ---------------------------------------------------------------------------------------
export async function rendreRecu(format: FormatRecu, d: DonneesPdfRecu): Promise<Buffer> {
  const info = { Title: `Reçu ${d.numero}`, Author: d.contenu.institut.nom ?? 'ESSAP' };

  if (format === 'a4') {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info });
    const fin = enBuffer(doc);
    dessinerA4(doc, d);
    doc.end();
    return fin;
  }

  // Papier thermique : 58 mm (zone imprimable de 48 mm) ou 80 mm (72 mm), converti en points (1 mm = 2,835 pt)
  const largeur = format === '58' ? 164.4 : 226.8;
  const marge = format === '58' ? 14 : 11;
  const base = format === '58' ? 7.5 : 8.5;
  const marges = { top: marge, bottom: marge, left: marge, right: marge };

  // Passe 1 : on dessine sur une page très haute pour MESURER le contenu (le rouleau n'a pas de hauteur fixe)
  const essai = new PDFDocument({ size: [largeur, 4000], margins: marges });
  essai.on('data', () => undefined);
  const hauteurContenu = dessinerThermique(essai, d, largeur, marge, base);
  essai.end();

  // Passe 2 : la vraie page, à la hauteur exacte du contenu
  const doc = new PDFDocument({ size: [largeur, Math.ceil(hauteurContenu + marge + 6)], margins: marges, info });
  const fin = enBuffer(doc);
  dessinerThermique(doc, d, largeur, marge, base);
  doc.end();
  return fin;
}