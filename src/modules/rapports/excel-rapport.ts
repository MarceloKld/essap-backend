/**
 * EXPORT EXCEL DU RAPPORT FINANCIER (bibliothèque ExcelJS).
 * Huit feuilles ; « Données » est un TABLEAU Excel avec une ligne par opération : on peut faire un tableau croisé dynamique
 * en deux clics. Les montants sont de vrais nombres (pas du texte), donc les formules et les graphiques fonctionnent.
 */
import ExcelJS from 'exceljs';
import type { Worksheet } from 'exceljs';
import { equivalentUsd, MODES, NATURES_FRAIS, cleMois, type LigneAnalyse, type LigneOperation, type RapportAgrege, type TauxA } from './agregation.js';

export interface DonneesExcel {
  institut: { nom: string; sigle: string | null };
  periode: { type: string; libelle: string; du: string; au: string };
  genereLe: Date;
  rapport: RapportAgrege;
  operations: LigneOperation[];
  tauxA: TauxA;
}

const BLEU = 'FF1F3A5F';
const GRIS = 'FF5F6B7A';
const FORMAT_MONTANT = '#,##0.00;[Red]-#,##0.00';
const FORMAT_DATE_HEURE = 'dd/mm/yyyy hh:mm';
const DECALAGE_KINSHASA_MS = 3_600_000;

type Cellule = string | number | Date | null;
interface Colonne { nom: string; largeur: number; format?: string }

const TYPES: Record<string, string> = {
  ENCAISSEMENT: 'Encaissement', ANNULATION_ENCAISSEMENT: "Annulation d'encaissement", DEPENSE: 'Dépense',
  ANNULATION_DEPENSE: 'Annulation de dépense', OUVERTURE: "Solde d'ouverture", AJUSTEMENT: 'Ajustement',
};
const NATURES: Record<string, string> = {
  ENCAISSEMENT: 'Recette', ANNULATION_ENCAISSEMENT: 'Recette', DEPENSE: 'Dépense', ANNULATION_DEPENSE: 'Dépense', OUVERTURE: 'Hors résultat', AJUSTEMENT: 'Hors résultat',
};

const frDate = (iso: string): string => iso.split('-').reverse().join('/');
const nombre = (texte: string): number => Number(texte);

/** Écrit un tableau Excel (avec filtres) à partir de la ligne indiquée, et renvoie la première ligne libre en dessous. */
function ecrireTableau(ws: Worksheet, nomTable: string, ligneDebut: number, colonnes: Colonne[], lignes: Cellule[][]): number {
  colonnes.forEach((c, i) => { ws.getColumn(i + 1).width = c.largeur; });
  if (lignes.length === 0) {
    colonnes.forEach((c, i) => {
      const cellule = ws.getCell(ligneDebut, i + 1);
      cellule.value = c.nom;
      cellule.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cellule.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
    });
    const vide = ws.getCell(ligneDebut + 1, 1);
    vide.value = 'Aucune donnée pour cette période.';
    vide.font = { italic: true, color: { argb: GRIS } };
    return ligneDebut + 2;
  }
  ws.addTable({
    name: nomTable,
    ref: `A${ligneDebut}`,
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: colonnes.map((c) => ({ name: c.nom, filterButton: true })),
    rows: lignes,
  });
  colonnes.forEach((c, j) => {
    if (!c.format) return;
    for (let i = 0; i < lignes.length; i++) ws.getCell(ligneDebut + 1 + i, j + 1).numFmt = c.format;
  });
  return ligneDebut + lignes.length + 1;
}

function feuilleAnalyse(wb: ExcelJS.Workbook, feuille: string, table: string, lignes: LigneAnalyse[], avecNature: boolean): void {
  const ws = wb.addWorksheet(feuille);
  const colonnes: Colonne[] = [
    { nom: 'Libellé', largeur: 38 },
    ...(avecNature ? [{ nom: 'Nature', largeur: 14 }] : []),
    { nom: 'Opérations', largeur: 12 },
    { nom: 'Montant en USD', largeur: 18, format: FORMAT_MONTANT },
    { nom: 'Montant en FC', largeur: 18, format: FORMAT_MONTANT },
    { nom: 'Équivalent USD', largeur: 18, format: FORMAT_MONTANT },
  ];
  ecrireTableau(ws, table, 1, colonnes, lignes.map((l) => [
    l.libelle, ...(avecNature ? [l.nature ?? ''] : []), l.operations, nombre(l.enUsd), nombre(l.enFc), nombre(l.equivalentUsd),
  ]));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function construireExcel(d: DonneesExcel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.institut.sigle ?? d.institut.nom;
  wb.created = d.genereLe;
  const r = d.rapport;
  const maintenant = new Date(d.genereLe.getTime() + DECALAGE_KINSHASA_MS);

  // ------------------------------------------------------------------ Résumé
  const resume = wb.addWorksheet('Résumé', { views: [{ showGridLines: false }] });
  [42, 20, 20, 20].forEach((l, i) => { resume.getColumn(i + 1).width = l; });
  resume.getCell('A1').value = `${d.institut.sigle ?? d.institut.nom} - Rapport financier`;
  resume.getCell('A1').font = { bold: true, size: 16, color: { argb: BLEU } };
  resume.getCell('A2').value = d.periode.libelle;
  resume.getCell('A2').font = { bold: true, size: 12 };
  resume.getCell('A3').value = `Du ${frDate(d.periode.du)} au ${frDate(d.periode.au)}`;
  resume.getCell('A4').value = `Généré le ${maintenant.toISOString().slice(8, 10)}/${maintenant.toISOString().slice(5, 7)}/${maintenant.toISOString().slice(0, 4)} à ${maintenant.toISOString().slice(11, 16)} (heure de Kinshasa)`;
  resume.getCell('A4').font = { color: { argb: GRIS } };

  let ligne = 6;
  ['Devise', 'Recettes', 'Dépenses', 'Résultat'].forEach((titre, i) => {
    const c = resume.getCell(ligne, i + 1);
    c.value = titre;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
  });
  for (const p of r.parDevise) {
    ligne += 1;
    resume.getCell(ligne, 1).value = p.devise;
    [p.recettes, p.depenses, p.resultat].forEach((v, i) => {
      const c = resume.getCell(ligne, i + 2);
      c.value = nombre(v);
      c.numFmt = FORMAT_MONTANT;
    });
  }
  ligne += 1;
  resume.getCell(ligne, 1).value = 'Total consolidé (équivalent USD)';
  [r.consolide.recettes, r.consolide.depenses, r.consolide.resultat].forEach((v, i) => {
    const c = resume.getCell(ligne, i + 2);
    c.value = nombre(v);
    c.numFmt = FORMAT_MONTANT;
  });
  for (let col = 1; col <= 4; col++) {
    const c = resume.getCell(ligne, col);
    c.font = { bold: true };
    c.border = { top: { style: 'thin', color: { argb: BLEU } } };
  }

  ligne += 2;
  resume.getCell(ligne, 1).value = 'Hors résultat (non comptés dans les recettes ni les dépenses)';
  resume.getCell(ligne, 1).font = { bold: true };
  for (const o of r.horsResultat.ouvertures) {
    ligne += 1;
    resume.getCell(ligne, 1).value = `Soldes d'ouverture en ${o.devise}`;
    resume.getCell(ligne, 2).value = nombre(o.montant);
    resume.getCell(ligne, 2).numFmt = FORMAT_MONTANT;
  }
  for (const a of r.horsResultat.ajustements) {
    ligne += 1;
    resume.getCell(ligne, 1).value = `Ajustements en ${a.devise} (net)`;
    resume.getCell(ligne, 2).value = nombre(a.montant);
    resume.getCell(ligne, 2).numFmt = FORMAT_MONTANT;
  }

  const note = (texte: string, couleur: string, hauteur: number): void => {
    ligne += 2;
    resume.mergeCells(`A${ligne}:D${ligne}`);
    const c = resume.getCell(ligne, 1);
    c.value = texte;
    c.font = { color: { argb: couleur }, italic: true };
    c.alignment = { wrapText: true, vertical: 'top' };
    resume.getRow(ligne).height = hauteur;
  };
  note('Recettes = encaissements validés moins les paiements annulés. Dépenses = dépenses validées moins leurs annulations. Résultat = recettes moins dépenses.', GRIS, 32);
  ligne -= 1;
  note('Les montants en FC sont convertis en USD au taux enregistré avec chaque paiement, sinon au taux en vigueur à la date de l\'opération.', GRIS, 32);
  if (r.operationsSansTaux > 0) {
    ligne -= 1;
    note(`ATTENTION : ${r.operationsSansTaux} opération(s) en FC n'ont pas pu être converties (aucun taux enregistré à leur date). Elles ne sont pas dans le total consolidé : fixez un taux de change.`, 'FFB3261E', 46);
  }

  // ------------------------------------------------------------------ Évolution (mensuel et annuel)
  if (r.evolution.length > 0) {
    const ws = wb.addWorksheet('Évolution');
    const colonnes: Colonne[] = [
      { nom: 'Période', largeur: 14 },
      { nom: 'Recettes USD', largeur: 16, format: FORMAT_MONTANT }, { nom: 'Recettes FC', largeur: 16, format: FORMAT_MONTANT },
      { nom: 'Recettes (éq. USD)', largeur: 20, format: FORMAT_MONTANT },
      { nom: 'Dépenses USD', largeur: 16, format: FORMAT_MONTANT }, { nom: 'Dépenses FC', largeur: 16, format: FORMAT_MONTANT },
      { nom: 'Dépenses (éq. USD)', largeur: 20, format: FORMAT_MONTANT },
      { nom: 'Résultat (éq. USD)', largeur: 20, format: FORMAT_MONTANT },
    ];
    ecrireTableau(ws, 'T_Evolution', 1, colonnes, r.evolution.map((e) => [
      e.cle, nombre(e.recettes.enUsd), nombre(e.recettes.enFc), nombre(e.recettes.equivalentUsd),
      nombre(e.depenses.enUsd), nombre(e.depenses.enFc), nombre(e.depenses.equivalentUsd), nombre(e.resultatEquivalentUsd),
    ]));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }

  // ------------------------------------------------------------------ Analyses
  feuilleAnalyse(wb, 'Recettes par catégorie', 'T_RecCategorie', r.recettes.parCategorie, true);
  feuilleAnalyse(wb, 'Recettes par classe', 'T_RecClasse', r.recettes.parClasse, false);
  feuilleAnalyse(wb, 'Recettes par mode', 'T_RecMode', r.recettes.parMode, false);
  feuilleAnalyse(wb, 'Dépenses par catégorie', 'T_DepCategorie', r.depenses.parCategorie, false);
  feuilleAnalyse(wb, 'Dépenses par mode', 'T_DepMode', r.depenses.parMode, false);

  // ------------------------------------------------------------------ Données : une ligne par opération
  const donnees = wb.addWorksheet('Données');
  const colonnes: Colonne[] = [
    { nom: 'Date et heure', largeur: 18, format: FORMAT_DATE_HEURE }, { nom: 'Mois', largeur: 10 }, { nom: "Type d'opération", largeur: 24 },
    { nom: 'Nature', largeur: 14 }, { nom: 'Sens', largeur: 9 }, { nom: 'Devise', largeur: 8 }, { nom: 'Mode', largeur: 14 },
    { nom: 'Montant signé', largeur: 16, format: FORMAT_MONTANT }, { nom: 'Taux (FC pour 1 USD)', largeur: 18, format: '#,##0.00' },
    { nom: 'Équivalent USD signé', largeur: 20, format: FORMAT_MONTANT },
    { nom: 'Matricule', largeur: 12 }, { nom: 'Étudiant', largeur: 30 }, { nom: 'Classe', largeur: 9 }, { nom: 'Filière', largeur: 26 },
    { nom: 'Frais', largeur: 26 }, { nom: 'Catégorie', largeur: 24 }, { nom: 'Nature du frais', largeur: 14 },
    { nom: 'Bénéficiaire', largeur: 26 }, { nom: 'Libellé', largeur: 44 }, { nom: 'Référence', largeur: 20 },
  ];
  const lignesDonnees: Cellule[][] = d.operations.map((o) => {
    const signe = o.sens === 'ENTREE' ? 1 : -1;
    const eq = equivalentUsd(o, d.tauxA);
    const taux = o.devise === 'FC' ? o.tauxPaiement ?? d.tauxA(o.quand) : null;
    return [
      new Date(o.quand.getTime() + DECALAGE_KINSHASA_MS), // l'heure de Kinshasa, telle qu'Excel l'affiche
      cleMois(o.quand), TYPES[o.type] ?? o.type, NATURES[o.type] ?? '', o.sens === 'ENTREE' ? 'Entrée' : 'Sortie', o.devise, MODES[o.mode] ?? o.mode,
      (signe * o.centimes) / 100, taux, eq === null ? null : (signe * eq) / 100,
      o.matricule, o.etudiant, o.classe, o.filiere, o.frais, o.categorie, o.natureFrais ? NATURES_FRAIS[o.natureFrais] ?? o.natureFrais : null,
      o.beneficiaire, o.libelle, o.reference,
    ];
  });
  ecrireTableau(donnees, 'T_Donnees', 1, colonnes, lignesDonnees);
  donnees.views = [{ state: 'frozen', ySplit: 1 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}