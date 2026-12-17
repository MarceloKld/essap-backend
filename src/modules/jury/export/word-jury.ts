/**
 * LA LISTE POUR LE JURY EN WORD (bibliothèque « docx »). A4 paysage, logo de l'institut en haut à gauche, en-tête de tableau
 * répété sur chaque page, lignes à dette ancienne en jaune, numéros de page.
 */
import {
  AlignmentType, Document, Footer, ImageRun, PageNumber, PageOrientation, Packer, Paragraph, ShadingType, Table, TableBorders, TableCell, TableRow,
  TextRun, WidthType,
} from 'docx';
import { libelleStatut } from '../calculs-jury.js';
import type { ListeJury } from '../types-jury.js';
import { dateHeure, lignesFiltre, montantFr, nomInstitut, pourcentageFr, texteDetteAncienne, titreListe } from './libelles-jury.js';
import { tailleLogo, type LogoInstitut } from './logo.js';

const BLEU = '1F3A5F';
const GRIS = '5F6B7A';
const JAUNE = 'FFF2CC';
const VERT = 'E2F0D9';
const ROSE = 'F8D7DA';
const TOTAL = 'E8EEF5';

interface Options { gras?: boolean; droite?: boolean; fond?: string; couleur?: string }

function cellule(texte: string, largeur: number, options: Options = {}): TableCell {
  return new TableCell({
    width: { size: largeur, type: WidthType.DXA },
    margins: { top: 40, bottom: 40, left: 70, right: 70 },
    ...(options.fond ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: options.fond } } : {}),
    children: [
      new Paragraph({
        alignment: options.droite ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [new TextRun({ text: texte, bold: options.gras === true, size: 16, ...(options.couleur ? { color: options.couleur } : {}) })],
      }),
    ],
  });
}

const ligneTexte = (texte: string, taille: number, options: { gras?: boolean; couleur?: string; italique?: boolean; apres?: number } = {}): Paragraph =>
  new Paragraph({
    spacing: { after: options.apres ?? 40 },
    children: [new TextRun({ text: texte, size: taille, bold: options.gras === true, italics: options.italique === true, ...(options.couleur ? { color: options.couleur } : {}) })],
  });

export async function construireWordJury(l: ListeJury, utilisateur: string, extraitLe: Date, logo: LogoInstitut | null = null): Promise<Buffer> {
  const largeurs = [500, 1400, 3700, 800, 1300, 1300, 1300, 900, 1900, 2298]; // total : 15 398 (A4 paysage, marges de 1,27 cm)
  const titres = ['N°', 'Matricule', 'Nom', 'Classe', 'Total dû (USD)', 'Total payé (USD)', 'Reste (USD)', '% payé', 'Situation', 'Dette ancienne (année, classe)'];
  const droites = [true, false, false, false, true, true, true, true, false, false];

  const enTete = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: titres.map((t, i) => cellule(t, largeurs[i] ?? 1000, { gras: true, fond: BLEU, couleur: 'FFFFFF', droite: droites[i] === true })),
  });
  const lignes = l.donnees.map((d, i) => {
    const fond = d.detteAncienne ? JAUNE : d.tranche === 'EN_ORDRE' ? VERT : d.tranche === 'AUCUN_PAIEMENT' ? ROSE : undefined;
    const textes = [
      String(i + 1), d.matricule ?? '', d.nom, d.classe, montantFr(d.totalDu), montantFr(d.totalPaye), montantFr(d.reste),
      pourcentageFr(d.pourcentage), d.libelleTranche, texteDetteAncienne(d.detteAncienne),
    ];
    return new TableRow({
      cantSplit: true,
      children: textes.map((t, j) => cellule(t, largeurs[j] ?? 1000, { droite: droites[j] === true, ...(fond ? { fond } : {}) })),
    });
  });
  const total = new TableRow({
    cantSplit: true,
    children: [
      '', '', `Total de la sélection (${l.totaux.etudiants} étudiant${l.totaux.etudiants > 1 ? 's' : ''})`, '',
      montantFr(l.totaux.totalDu), montantFr(l.totaux.totalPaye), montantFr(l.totaux.reste), pourcentageFr(l.totaux.pourcentage), '', '',
    ].map((t, j) => cellule(t, largeurs[j] ?? 1000, { gras: true, fond: TOTAL, droite: droites[j] === true })),
  });

  const s = l.statistiques;
  const lignesStat: [string, string, string][] = [
    ['Effectif de la classe', String(s.effectif), ''],
    [libelleStatut('EN_ORDRE', l.seuils), String(s.enOrdre.nombre), pourcentageFr(s.enOrdre.pourcentage)],
    [libelleStatut('NON_EN_ORDRE', l.seuils), String(s.nonEnOrdre.nombre), pourcentageFr(s.nonEnOrdre.pourcentage)],
    [libelleStatut('AUCUN', l.seuils), String(s.aucunPaiement.nombre), pourcentageFr(s.aucunPaiement.pourcentage)],
    [libelleStatut('MOINS_BAS', l.seuils), String(s.moinsBas.nombre), pourcentageFr(s.moinsBas.pourcentage)],
    [libelleStatut('AU_MOINS_BAS', l.seuils), String(s.auMoinsBas.nombre), pourcentageFr(s.auMoinsBas.pourcentage)],
    [libelleStatut('AU_MOINS_MOYEN', l.seuils), String(s.auMoinsMoyen.nombre), pourcentageFr(s.auMoinsMoyen.pourcentage)],
    [libelleStatut('AU_MOINS_HAUT', l.seuils), String(s.auMoinsHaut.nombre), pourcentageFr(s.auMoinsHaut.pourcentage)],
    ['Avec une dette ancienne', String(s.avecDetteAncienne.nombre), pourcentageFr(s.avecDetteAncienne.pourcentage)],
    ['Total dû de la classe (USD)', montantFr(s.financier.du), ''],
    ['Total payé (USD)', montantFr(s.financier.paye), ''],
    ['Reste à payer (USD)', montantFr(s.financier.reste), ''],
    ['Taux de paiement global', pourcentageFr(s.financier.pourcentage), ''],
  ];
  const largeursStat = [6000, 2200, 2200];
  const tableStat = new Table({
    width: { size: 10400, type: WidthType.DXA },
    columnWidths: largeursStat,
    rows: [
      new TableRow({ tableHeader: true, children: ['Indicateur', 'Nombre', "% de l'effectif"].map((t, i) => cellule(t, largeursStat[i] ?? 2000, { gras: true, fond: BLEU, couleur: 'FFFFFF', droite: i > 0 })) }),
      ...lignesStat.map((ligne) => new TableRow({ cantSplit: true, children: ligne.map((t, i) => cellule(t, largeursStat[i] ?? 2000, { droite: i > 0 })) })),
    ],
  });

  const enTeteDocument: Paragraph[] = [
    ligneTexte(nomInstitut(l), 28, { gras: true, couleur: BLEU }),
    ligneTexte(titreListe(l), 24, { gras: true }),
    ligneTexte(`Extrait le ${dateHeure(extraitLe)} (heure de Kinshasa) par ${utilisateur}`, 18, { italique: true, couleur: GRIS }),
    ...lignesFiltre(l).map((t) => ligneTexte(t, 17, { couleur: GRIS, apres: 10 })),
    ligneTexte('', 12, { apres: 80 }),
  ];

  // Avec un logo : un tableau SANS bordure à deux cases (logo à gauche, textes à droite)
  const tl = logo ? tailleLogo(logo, 96, 80) : null;
  const blocEnTete: (Paragraph | Table)[] =
    logo && tl
      ? [
          new Table({
            width: { size: 15398, type: WidthType.DXA },
            columnWidths: [1900, 13498],
            borders: TableBorders.NONE,
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: 1900, type: WidthType.DXA },
                    children: [new Paragraph({ children: [new ImageRun({ type: 'png', data: logo.png, transformation: { width: tl.largeur, height: tl.hauteur } })] })],
                  }),
                  new TableCell({ width: { size: 13498, type: WidthType.DXA }, children: enTeteDocument }),
                ],
              }),
            ],
          }),
        ]
      : enTeteDocument;

  const doc = new Document({
    creator: utilisateur,
    title: titreListe(l),
    styles: { default: { document: { run: { font: 'Calibri' } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: `Extrait le ${dateHeure(extraitLe)} par ${utilisateur}  -  Page `, size: 14, color: GRIS }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 14, color: GRIS }),
                  new TextRun({ text: ' / ', size: 14, color: GRIS }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: GRIS }),
                ],
              }),
            ],
          }),
        },
        children: [
          ...blocEnTete,
          l.donnees.length > 0
            ? new Table({ width: { size: 15398, type: WidthType.DXA }, columnWidths: largeurs, rows: [enTete, ...lignes, total] })
            : ligneTexte('Aucun étudiant ne correspond à ce filtre.', 20, { italique: true, couleur: GRIS }),
          ligneTexte('', 12, { apres: 160 }),
          ligneTexte('Statistiques de la classe (avant le filtre de statut)', 22, { gras: true, couleur: BLEU }),
          tableStat,
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}