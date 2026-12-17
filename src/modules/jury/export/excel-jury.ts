/**
 * LA LISTE POUR LE JURY EN EXCEL (ExcelJS). Deux feuilles : « Liste » et « Statistiques ».
 * Les montants sont de vrais nombres ; les totaux sont des formules SOUS.TOTAL : ils suivent les filtres appliqués dans Excel.
 */
import ExcelJS from 'exceljs';
import { libelleStatut } from '../calculs-jury.js';
import type { ListeJury } from '../types-jury.js';
import { dateHeure, lignesFiltre, nomInstitut, texteDetteAncienne, titreListe } from './libelles-jury.js';

const BLEU = 'FF1F3A5F';
const GRIS = 'FF5F6B7A';
const JAUNE = 'FFFFF2CC';
const VERT = 'FFE2F0D9';
const ROSE = 'FFF8D7DA';
const ROUGE = 'FFB3261E';
const FORMAT_MONTANT = '#,##0.00';
const FORMAT_POURCENT = '0.0%';

const remplir = (couleur: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: couleur } });
const echapper = (texte: string): string => texte.replace(/&/g, '&&'); // « & » est un caractère spécial des pieds de page Excel

export async function construireExcelJury(l: ListeJury, utilisateur: string, extraitLe: Date): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = utilisateur;
  wb.created = extraitLe;

  // ------------------------------------------------------------------ Feuille « Liste »
  const ws = wb.addWorksheet('Liste');
  ws.getCell('A1').value = nomInstitut(l);
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: BLEU } };
  ws.getCell('A2').value = titreListe(l);
  ws.getCell('A2').font = { bold: true, size: 12 };
  ws.getCell('A3').value = `Extrait le ${dateHeure(extraitLe)} (heure de Kinshasa) par ${utilisateur}`;
  ws.getCell('A3').font = { italic: true, color: { argb: GRIS } };
  let ligne = 3;
  for (const texte of lignesFiltre(l)) {
    ligne += 1;
    ws.getCell(ligne, 1).value = texte;
    ws.getCell(ligne, 1).font = { size: 9, color: { argb: GRIS } };
  }
  ligne += 2;
  const entete = ligne;

  const colonnes = [
    { titre: 'N°', largeur: 6 }, { titre: 'Matricule', largeur: 14 }, { titre: 'Nom', largeur: 36 }, { titre: 'Sexe', largeur: 7 },
    { titre: 'Classe', largeur: 9 }, { titre: 'Total dû (USD)', largeur: 15 }, { titre: 'Total payé (USD)', largeur: 16 },
    { titre: 'Reste (USD)', largeur: 15 }, { titre: '% payé', largeur: 9 }, { titre: 'Situation', largeur: 26 },
    { titre: 'Dette ancienne (USD)', largeur: 19 }, { titre: "Détail de la dette ancienne (année, classe)", largeur: 48 },
  ];
  colonnes.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.largeur;
    const cellule = ws.getCell(entete, i + 1);
    cellule.value = c.titre;
    cellule.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cellule.fill = remplir(BLEU);
    cellule.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.getRow(entete).height = 30;

  const premiere = entete + 1;
  const derniere = entete + l.donnees.length;
  l.donnees.forEach((d, i) => {
    const r = premiere + i;
    const valeurs: (string | number | null)[] = [
      i + 1, d.matricule ?? '', d.nom, d.sexe, d.classe, Number(d.totalDu), Number(d.totalPaye), Number(d.reste), d.pourcentage / 100,
      d.libelleTranche, d.detteAncienne ? Number(d.detteAncienne.equivalentUsd) : null, texteDetteAncienne(d.detteAncienne),
    ];
    valeurs.forEach((v, j) => {
      const cellule = ws.getCell(r, j + 1);
      cellule.value = v;
      if (j === 5 || j === 6 || j === 7 || j === 10) cellule.numFmt = FORMAT_MONTANT;
      if (j === 8) cellule.numFmt = FORMAT_POURCENT;
      if (d.detteAncienne) cellule.fill = remplir(JAUNE); // mise en évidence : dette ancienne
    });
    if (d.detteAncienne) {
      ws.getCell(r, 11).font = { bold: true, color: { argb: ROUGE } };
      ws.getCell(r, 12).font = { bold: true, color: { argb: ROUGE } };
    } else if (d.tranche === 'EN_ORDRE') ws.getCell(r, 10).fill = remplir(VERT);
    else if (d.tranche === 'AUCUN_PAIEMENT') ws.getCell(r, 10).fill = remplir(ROSE);
  });

  if (l.donnees.length === 0) {
    ws.getCell(premiere, 1).value = 'Aucun étudiant ne correspond à ce filtre.';
    ws.getCell(premiere, 1).font = { italic: true, color: { argb: GRIS } };
  } else {
    const total = derniere + 1;
    const lettre = (colonne: number): string => ws.getColumn(colonne).letter;
    const sousTotal = (colonne: number, resultat: number) => ({ formula: `SUBTOTAL(109,${lettre(colonne)}${premiere}:${lettre(colonne)}${derniere})`, result: resultat });
    ws.getCell(total, 3).value = `Total de la sélection (${l.totaux.etudiants} étudiant${l.totaux.etudiants > 1 ? 's' : ''})`;
    ws.getCell(total, 6).value = sousTotal(6, Number(l.totaux.totalDu));
    ws.getCell(total, 7).value = sousTotal(7, Number(l.totaux.totalPaye));
    ws.getCell(total, 8).value = sousTotal(8, Number(l.totaux.reste));
    // ROUNDDOWN : même troncature que les lignes (99,99 % s'affiche 99,9 %, jamais 100 %)
    ws.getCell(total, 9).value = { formula: `IF(F${total}=0,0,ROUNDDOWN(G${total}/F${total},3))`, result: l.totaux.pourcentage / 100 };
    for (let c = 1; c <= colonnes.length; c++) {
      const cellule = ws.getCell(total, c);
      cellule.font = { bold: true };
      cellule.border = { top: { style: 'thin', color: { argb: BLEU } } };
      if (c === 6 || c === 7 || c === 8) cellule.numFmt = FORMAT_MONTANT;
      if (c === 9) cellule.numFmt = FORMAT_POURCENT;
    }
    ws.autoFilter = { from: { row: entete, column: 1 }, to: { row: derniere, column: colonnes.length } };
  }

  ws.views = [{ state: 'frozen', ySplit: entete, xSplit: 3 }];
  ws.pageSetup.orientation = 'landscape';
  ws.pageSetup.paperSize = 9; // A4
  ws.pageSetup.fitToPage = true;
  ws.pageSetup.fitToWidth = 1;
  ws.pageSetup.fitToHeight = 0;
  ws.pageSetup.printTitlesRow = `${entete}:${entete}`;
  ws.headerFooter.oddFooter = `&L&8${echapper(`Extrait le ${dateHeure(extraitLe)} par ${utilisateur}`)}&R&8Page &P / &N`;

  // ------------------------------------------------------------------ Feuille « Statistiques »
  const st = wb.addWorksheet('Statistiques');
  [46, 14, 18].forEach((largeur, i) => { st.getColumn(i + 1).width = largeur; });
  st.getCell('A1').value = nomInstitut(l);
  st.getCell('A1').font = { bold: true, size: 14, color: { argb: BLEU } };
  st.getCell('A2').value = `Statistiques - ${l.classe.code} - ${l.anneeScolaire.libelle}`;
  st.getCell('A2').font = { bold: true, size: 12 };
  st.getCell('A3').value = l.dateReference ? `Situation arrêtée à la fin du ${l.dateReference.split('-').reverse().join('/')}` : 'Situation actuelle';
  st.getCell('A3').font = { italic: true, color: { argb: GRIS } };
  ['Indicateur', 'Nombre', "% de l'effectif"].forEach((titre, i) => {
    const cellule = st.getCell(5, i + 1);
    cellule.value = titre;
    cellule.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cellule.fill = remplir(BLEU);
  });
  const s = l.statistiques;
  const lignesStat: [string, number, number | null][] = [
    ['Effectif de la classe', s.effectif, null],
    [libelleStatut('EN_ORDRE', l.seuils), s.enOrdre.nombre, s.enOrdre.pourcentage],
    [libelleStatut('NON_EN_ORDRE', l.seuils), s.nonEnOrdre.nombre, s.nonEnOrdre.pourcentage],
    [libelleStatut('AUCUN', l.seuils), s.aucunPaiement.nombre, s.aucunPaiement.pourcentage],
    [libelleStatut('MOINS_BAS', l.seuils), s.moinsBas.nombre, s.moinsBas.pourcentage],
    [libelleStatut('AU_MOINS_BAS', l.seuils), s.auMoinsBas.nombre, s.auMoinsBas.pourcentage],
    [libelleStatut('AU_MOINS_MOYEN', l.seuils), s.auMoinsMoyen.nombre, s.auMoinsMoyen.pourcentage],
    [libelleStatut('AU_MOINS_HAUT', l.seuils), s.auMoinsHaut.nombre, s.auMoinsHaut.pourcentage],
    ['Avec une dette ancienne', s.avecDetteAncienne.nombre, s.avecDetteAncienne.pourcentage],
  ];
  lignesStat.forEach(([libelle, nombre, pct], i) => {
    st.getCell(6 + i, 1).value = libelle;
    st.getCell(6 + i, 2).value = nombre;
    if (pct !== null) {
      st.getCell(6 + i, 3).value = pct / 100;
      st.getCell(6 + i, 3).numFmt = FORMAT_POURCENT;
    }
  });
  let r = 6 + lignesStat.length + 1;
  const fin = s.financier;
  const financiers: [string, number, string][] = [
    ['Total dû de la classe (USD)', Number(fin.du), FORMAT_MONTANT],
    ['Total payé (USD)', Number(fin.paye), FORMAT_MONTANT],
    ['Reste à payer (USD)', Number(fin.reste), FORMAT_MONTANT],
    ['Taux de paiement global', fin.pourcentage / 100, FORMAT_POURCENT],
  ];
  for (const [libelle, valeur, format] of financiers) {
    st.getCell(r, 1).value = libelle;
    st.getCell(r, 1).font = { bold: true };
    st.getCell(r, 2).value = valeur;
    st.getCell(r, 2).numFmt = format;
    r += 1;
  }
  st.getCell(r + 1, 1).value = 'Les statistiques portent sur toute la classe, avant le filtre de statut de la feuille « Liste ».';
  st.getCell(r + 1, 1).font = { italic: true, size: 9, color: { argb: GRIS } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}