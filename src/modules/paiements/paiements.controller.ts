import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { AnnulerPaiementDto, CreerPaiementDto, GuichetDto, JourDto, ListerPaiementsDto, SituationDto } from './dto/paiement.dto.js';
import { PaiementsService } from './paiements.service.js';

/** L'en-tête Idempotency-Key évite le double paiement : le même envoi répété ne crée qu'UN paiement. */
function lireCle(valeur: string | undefined): string {
  if (!valeur || !/^[A-Za-z0-9_-]{8,64}$/.test(valeur)) {
    throw new BadRequestException(
      "En-tête « Idempotency-Key » obligatoire (8 à 64 caractères : lettres, chiffres, _ ou -). Générez-en une nouvelle à chaque ouverture du formulaire de paiement.",
    );
  }
  return valeur;
}

/**
 * Administrateur du Budget : enregistre, valide, annule (en attente) et voit SES entrées du jour + la vue guichet.
 * DG et SGAC : voient tout (situations, journal, liste). Super Admin : tout, y compris annuler un paiement validé.
 */
@ApiTags('Paiements')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('paiements')
export class PaiementsController {
  constructor(private readonly paiements: PaiementsService) {}

  // Les routes « fixes » (guichet, mes-entrees-du-jour, journal-du-jour, situation) doivent être AVANT « :id ».
  @Get('guichet')
  @Roles('ADMIN_BUDGET', 'SGAC', 'DG')
  @ApiOperation({ summary: 'Vue guichet : reste à payer par frais pour UN étudiant (par matricule)' })
  guichet(@InstitutCourant() institutId: number, @Query() q: GuichetDto) {
    return this.paiements.guichet(institutId, q);
  }

  @Get('mes-entrees-du-jour')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: "Mes encaissements d'aujourd'hui (heure de Kinshasa), totaux par devise et mode, mes paiements en attente" })
  mesEntrees(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number) {
    return this.paiements.mesEntrees(acteur, institutId);
  }

  @Get('journal-du-jour')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "Journal de caisse de TOUTE l'institution pour une date (défaut : aujourd'hui)" })
  journal(@InstitutCourant() institutId: number, @Query() q: JourDto) {
    return this.paiements.journal(institutId, q.date);
  }

  @Get('situation/:etudiantId')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "Situation financière COMPLÈTE d'un étudiant : dû, payé, reste, retards, tranches, historique" })
  situation(@InstitutCourant() institutId: number, @Param('etudiantId', ParseUUIDPipe) etudiantId: string, @Query() q: SituationDto) {
    return this.paiements.situation(institutId, etudiantId, q.anneeId);
  }

  @Get()
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Lister les paiements (filtres : statut, mode, devise, frais, compte, dates, recherche)' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerPaiementsDto) {
    return this.paiements.lister(institutId, filtres);
  }

  @Get(':id')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Détail d’un paiement' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.paiements.detail(institutId, id);
  }

  @Post()
  @Roles('ADMIN_BUDGET')
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: "Clé unique par formulaire (ex. un UUID). Rejouer le même envoi renvoie le paiement déjà créé." })
  @ApiOperation({ summary: 'Enregistrer un paiement (espèces : validé tout de suite ; banque et mobile money : en attente)' })
  async creer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() dto: CreerPaiementDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultat = await this.paiements.creer(acteur, institutId, lireCle(cle), dto, contexteRequete(req));
    if (resultat.dejaEnregistre) res.status(200); // un envoi répété n'est pas une nouvelle création
    return resultat;
  }

  @Post(':id/valider')
  @HttpCode(200)
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Valider un paiement en attente (écrit l’entrée dans le journal de caisse)' })
  valider(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.paiements.valider(acteur, institutId, id, contexteRequete(req));
  }

  @Post(':id/annuler')
  @HttpCode(200)
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Annuler un paiement EN ATTENTE (motif obligatoire)' })
  annuler(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnnulerPaiementDto,
    @Req() req: Request,
  ) {
    return this.paiements.annuler(acteur, institutId, id, dto, false, contexteRequete(req));
  }

  @Post(':id/annulation-validee')
  @HttpCode(200)
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Annuler un paiement VALIDÉ (Super Admin seulement) : une ligne inverse est écrite dans le journal' })
  annulerValide(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnnulerPaiementDto,
    @Req() req: Request,
  ) {
    return this.paiements.annuler(acteur, institutId, id, dto, true, contexteRequete(req));
  }
}