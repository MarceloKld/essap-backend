/**
 * LA LISTE POUR LE JURY EN PDF (pdfkit) et LA LISTE D'AFFICHAGE « en ordre / non en ordre », avec le logo de l'institut.
 * pdfkit n'embarque que des polices « Latin » (Helvetica) : pas de symboles exotiques. Les tableaux se coupent proprement en
 * plusieurs pages, avec l'en-tête répété et des numéros de page « Page X / Y ».
 */
import PDFDocument from 'pdfkit';
import { libelleStatut } from '../calculs-jury.js';
import type { AffichageJury, ListeJury } from '../types-jury.js';
import { dateFr, dateHeure, lignesFiltre, montantFr, nomInstitut, pourcentageFr, texteDetteAncienne, titreListe } from './libelles-jury.js';
import { tailleLogo, type LogoInstitut } from './logo.js';

type Doc = PDFKit.PDFDocument;

const BLEU = '#1F3A5F';
const GRIS = '#5F6B7A';
const NOIR = '#111111';
const BLANC = '#FFFFFF';
const JAUNE = '#FFF2CC';
const VERT = '#E2F0D9';
const ROSE = '#F8D7DA';
const TOTAL = '#E8EEF5';
const VERT_FONCE = '#1B7F3B';
const ROUGE = '#B3261E';

interface Colonne { titre: string; largeur: number; droite?: boolean }
interface LignePdf { cellules: string[]; fond?: string; gras?: boolean }

function enBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const morceaux: Buffer[] = [];
    doc.on('data', (m: Buffer) => morceaux.push(m));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);
  });
}

/**
 * Dessine un tableau à partir de (x, y) et renvoie la position verticale de fin.
 * basMax : au-delà, on passe à la page suivante ; suite() dessine l'en-tête de la nouvelle page et renvoie son y.
 */
function tableau(doc: Doc, colonnes: Colonne[], lignes: LignePdf[], x0: number, y0: number, taille: number, basMax: number, suite: () => number): number {
  const largeurTotale = colonnes.reduce((somme, c) => somme + c.largeur, 0);
  const hauteurEntete = taille + 9;
  let y = y0;

  const entete = (): void => {
    doc.save().rect(x0, y, largeurTotale, hauteurEntete).fill(BLEU).restore();
    doc.font('Helvetica-Bold').fontSize(taille).fillColor(BLANC);
    let x = x0;
    for (const c of colonnes) {
      doc.text(c.titre, x + 4, y + 4, { width: c.largeur - 8, align: c.droite ? 'right' : 'left', lineBreak: false });
      x += c.largeur;
    }
    y += hauteurEntete;
  };

  entete();
  for (const l of lignes) {
    const police = (): void => { doc.font(l.gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(taille); };
    police();
    const hauteurs = l.cellules.map((t, i) => doc.heightOfString(t, { width: (colonnes[i]?.largeur ?? 60) - 8 }));
    const h = Math.max(taille, ...hauteurs) + 6;
    if (y + h > basMax) {
      doc.addPage();
      y = suite();
      entete();
      police();
    }
    if (l.fond) doc.save().rect(x0, y, largeurTotale, h).fill(l.fond).restore();
    doc.fillColor(NOIR);
    let x = x0;
    l.cellules.forEach((t, i) => {
      const c = colonnes[i];
      if (!c) return;
      doc.text(t, x + 4, y + 3, { width: c.largeur - 8, align: c.droite ? 'right' : 'left' });
      x += c.largeur;
    });
    doc.save().moveTo(x0, y + h).lineTo(x0 + largeurTotale, y + h).lineWidth(0.3).stroke('#C9D1DA').restore();
    y += h;
  }
  return y;
}

/** « Extrait le ... par ... » et « Page X / Y » au bas de CHAQUE page (à appeler avant doc.end()). */
function pieds(doc: Doc, marge: number, extraitLe: Date, utilisateur: string): void {
  const plage = doc.bufferedPageRange();
  for (let i = 0; i < plage.count; i++) {
    doc.switchToPage(plage.start + i);
    const margeBas = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // sans cela, écrire si bas ouvrirait une nouvelle page
    const largeur = doc.page.width - 2 * marge;
    doc.font('Helvetica').fontSize(7).fillColor(GRIS);
    doc.text(`Extrait le ${dateHeure(extraitLe)} (heure de Kinshasa) par ${utilisateur}`, marge, doc.page.height - 22, { width: largeur - 90, lineBreak: false });
    doc.text(`Page ${i + 1} / ${plage.count}`, marge + largeur - 90, doc.page.height - 22, { width: 90, align: 'right', lineBreak: false });
    doc.page.margins.bottom = margeBas;
  }
}

// ---------------------------------------------------------------------------------------
//  LA LISTE POUR LE JURY
// ---------------------------------------------------------------------------------------
export async function construirePdfJury(l: ListeJury, utilisateur: string, extraitLe: Date, logo: LogoInstitut | null = null): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true, info: { Title: titreListe(l), Author: utilisateur } });
  const fin = enBuffer(doc);
  const M = 28;
  const W = doc.page.width - 2 * M;
  const basMax = doc.page.height - M - 26;

  // Le logo à gauche, les textes à sa droite
  const tl = logo ? tailleLogo(logo, 70, 56) : null;
  if (logo && tl) doc.image(logo.png, M, M, { width: tl.largeur, height: tl.hauteur });
  const xTexte = M + (tl ? tl.largeur + 12 : 0);
  const wTexte = W - (tl ? tl.largeur + 12 : 0);

  doc.font('Helvetica-Bold').fontSize(13).fillColor(NOIR).text(nomInstitut(l), xTexte, M, { width: wTexte });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(BLEU).text(titreListe(l), xTexte, doc.y + 2, { width: wTexte });
  doc.font('Helvetica').fontSize(8).fillColor(GRIS);
  doc.text(`Extrait le ${dateHeure(extraitLe)} (heure de Kinshasa) par ${utilisateur}`, xTexte, doc.y + 3, { width: wTexte });
  for (const t of lignesFiltre(l)) doc.text(t, xTexte, doc.y + 1, { width: wTexte });
  const yTableau = Math.max(doc.y, tl ? M + tl.hauteur : 0) + 8;

  const suite = (): number => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(BLEU).text(`${titreListe(l)} (suite)`, M, M, { width: W });
    return doc.y + 6;
  };

  const fixes = 24 + 62 + 190 + 40 + 66 + 66 + 66 + 44 + 100;
  const colonnes: Colonne[] = [
    { titre: 'N°', largeur: 24, droite: true }, { titre: 'Matricule', largeur: 62 }, { titre: 'Nom', largeur: 190 }, { titre: 'Classe', largeur: 40 },
    { titre: 'Total dû', largeur: 66, droite: true }, { titre: 'Total payé', largeur: 66, droite: true }, { titre: 'Reste', largeur: 66, droite: true },
    { titre: '% payé', largeur: 44, droite: true }, { titre: 'Situation', largeur: 100 }, { titre: 'Dette ancienne (année, classe)', largeur: W - fixes },
  ];

  let y = yTableau;
  if (l.donnees.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(10).fillColor(GRIS).text('Aucun étudiant ne correspond à ce filtre.', M, y, { width: W });
    y = doc.y + 10;
  } else {
    const lignes: LignePdf[] = l.donnees.map((d, i) => ({
      cellules: [
        String(i + 1), d.matricule ?? '', d.nom, d.classe, montantFr(d.totalDu), montantFr(d.totalPaye), montantFr(d.reste),
        pourcentageFr(d.pourcentage), d.libelleTranche, texteDetteAncienne(d.detteAncienne),
      ],
      ...(d.detteAncienne ? { fond: JAUNE } : d.tranche === 'EN_ORDRE' ? { fond: VERT } : d.tranche === 'AUCUN_PAIEMENT' ? { fond: ROSE } : {}),
    }));
    lignes.push({
      cellules: [
        '', '', `Total de la sélection (${l.totaux.etudiants} étudiant${l.totaux.etudiants > 1 ? 's' : ''})`, '',
        montantFr(l.totaux.totalDu), montantFr(l.totaux.totalPaye), montantFr(l.totaux.reste), pourcentageFr(l.totaux.pourcentage), '', '',
      ],
      fond: TOTAL, gras: true,
    });
    y = tableau(doc, colonnes, lignes, M, yTableau, 8, basMax, suite);
  }

  // Légende et statistiques
  y += 8;
  if (y + 150 > basMax) {
    doc.addPage();
    y = suite();
  }
  doc.font('Helvetica').fontSize(7).fillColor(GRIS).text('Jaune : étudiant avec une dette ancienne   |   Vert : en ordre   |   Rose : aucun paiement', M, y, { width: W });
  y = doc.y + 8;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(BLEU).text('Statistiques de la classe (avant le filtre de statut)', M, y, { width: W });
  y = doc.y + 4;
  const s = l.statistiques;
  const colonnesStat: Colonne[] = [{ titre: 'Indicateur', largeur: 220 }, { titre: 'Nombre', largeur: 70, droite: true }, { titre: "% de l'effectif", largeur: 90, droite: true }];
  const lignesStat: LignePdf[] = [
    { cellules: ['Effectif de la classe', String(s.effectif), ''] },
    { cellules: [libelleStatut('EN_ORDRE', l.seuils), String(s.enOrdre.nombre), pourcentageFr(s.enOrdre.pourcentage)] },
    { cellules: [libelleStatut('NON_EN_ORDRE', l.seuils), String(s.nonEnOrdre.nombre), pourcentageFr(s.nonEnOrdre.pourcentage)] },
    { cellules: [libelleStatut('AUCUN', l.seuils), String(s.aucunPaiement.nombre), pourcentageFr(s.aucunPaiement.pourcentage)] },
    { cellules: [libelleStatut('MOINS_BAS', l.seuils), String(s.moinsBas.nombre), pourcentageFr(s.moinsBas.pourcentage)] },
    { cellules: [libelleStatut('AU_MOINS_BAS', l.seuils), String(s.auMoinsBas.nombre), pourcentageFr(s.auMoinsBas.pourcentage)] },
    { cellules: [libelleStatut('AU_MOINS_MOYEN', l.seuils), String(s.auMoinsMoyen.nombre), pourcentageFr(s.auMoinsMoyen.pourcentage)] },
    { cellules: [libelleStatut('AU_MOINS_HAUT', l.seuils), String(s.auMoinsHaut.nombre), pourcentageFr(s.auMoinsHaut.pourcentage)] },
    { cellules: ['Avec une dette ancienne', String(s.avecDetteAncienne.nombre), pourcentageFr(s.avecDetteAncienne.pourcentage)] },
    { cellules: ['Total dû / payé / reste (USD)', `${montantFr(s.financier.du)} / ${montantFr(s.financier.paye)} / ${montantFr(s.financier.reste)}`, pourcentageFr(s.financier.pourcentage)], gras: true, fond: TOTAL },
  ];
  tableau(doc, colonnesStat, lignesStat, M, y, 8, basMax, suite);

  pieds(doc, M, extraitLe, utilisateur);
  doc.end();
  return fin;
}

// ---------------------------------------------------------------------------------------
//  LA LISTE D'AFFICHAGE : EN ORDRE / NON EN ORDRE, SANS AUCUN MONTANT, prête à imprimer
// ---------------------------------------------------------------------------------------
export async function construirePdfAffichage(a: AffichageJury, utilisateur: string, extraitLe: Date, logo: LogoInstitut | null = null): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: a.titre, Author: utilisateur } });
  const fin = enBuffer(doc);
  const M = 40;
  const W = doc.page.width - 2 * M;
  const basMax = doc.page.height - M - 20;

  // Le logo, centré au-dessus du titre
  const tl = logo ? tailleLogo(logo, 90, 70) : null;
  if (logo && tl) doc.image(logo.png, M + (W - tl.largeur) / 2, M, { width: tl.largeur, height: tl.hauteur });

  doc.font('Helvetica-Bold').fontSize(14).fillColor(NOIR).text(nomInstitut(a), M, tl ? M + tl.hauteur + 8 : M, { width: W, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(13).fillColor(BLEU).text(a.titre, M, doc.y + 4, { width: W, align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor(GRIS);
  doc.text(`${a.classe.filiere}  -  Année scolaire ${a.anneeScolaire.libelle}`, M, doc.y + 4, { width: W, align: 'center' });
  doc.text(a.dateReference ? `Situation arrêtée à la fin du ${dateFr(a.dateReference)}` : `Situation au ${dateHeure(extraitLe)}`, M, doc.y + 2, { width: W, align: 'center' });
  doc.text(
    `${a.effectifs.total} étudiant${a.effectifs.total > 1 ? 's' : ''} : ${a.effectifs.enOrdre} en ordre, ${a.effectifs.nonEnOrdre} non en ordre.  Est « en ordre » l'étudiant qui a payé au moins ${a.seuilOrdre} % de ses frais académiques.`,
    M, doc.y + 6, { width: W, align: 'center' },
  );
  let y = doc.y + 14;

  const suite = (): number => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(BLEU).text(`${a.titre} (suite)`, M, M, { width: W });
    return doc.y + 6;
  };
  const colonnes: Colonne[] = [{ titre: 'N°', largeur: 34, droite: true }, { titre: 'Matricule', largeur: 100 }, { titre: 'Nom', largeur: W - 134 }];

  const section = (titre: string, couleur: string, liste: { matricule: string | null; nom: string }[]): void => {
    if (y + 60 > basMax) {
      doc.addPage();
      y = suite();
    }
    doc.save().rect(M, y, W, 22).fill(couleur).restore();
    doc.font('Helvetica-Bold').fontSize(11).fillColor(BLANC).text(`${titre} (${liste.length})`, M + 8, y + 6, { width: W - 16, lineBreak: false });
    y += 26;
    if (liste.length === 0) {
      doc.font('Helvetica-Oblique').fontSize(10).fillColor(GRIS).text('Aucun étudiant.', M + 8, y, { width: W - 16 });
      y = doc.y + 14;
      return;
    }
    y = tableau(doc, colonnes, liste.map((e, i) => ({ cellules: [String(i + 1), e.matricule ?? '', e.nom] })), M, y, 10, basMax, suite) + 16;
  };
  section('EN ORDRE', VERT_FONCE, a.enOrdre);
  section('NON EN ORDRE', ROUGE, a.nonEnOrdre);

  pieds(doc, M, extraitLe, utilisateur);
  doc.end();
  return fin;
}