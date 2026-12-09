import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { DepensesService } from './depenses.service.js';
import {
  CreerCategorieDepenseDto, CreerDepenseDto, ListerDepensesDto, ModifierCategorieDepenseDto, MotifDepenseDto,
} from './dto/depense.dto.js';

/** L'en-tête Idempotency-Key évite la double dépense : le même envoi répété ne crée qu'UNE dépense. */
function lireCle(valeur: string | undefined): string {
  if (!valeur || !/^[A-Za-z0-9_-]{8,64}$/.test(valeur)) {
    throw new BadRequestException(
      "En-tête « Idempotency-Key » obligatoire (8 à 64 caractères : lettres, chiffres, _ ou -). Générez-en une nouvelle à chaque ouverture du formulaire.",
    );
  }
  return valeur;
}

/**
 * Administrateur du Budget : enregistre ses dépenses, annule SES dépenses en attente.
 * DG : valide ou refuse, gère les catégories. SGAC : consulte. Super Admin : tout, y compris annuler une dépense validée.
 */
@ApiTags('Dépenses')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('depenses')
export class DepensesController {
  constructor(private readonly depenses: DepensesService) {}

  // Les routes « fixes » (categories, mes-depenses, resume) doivent être AVANT « :id ».
  @Get('categories')
  @Roles('ADMIN_BUDGET', 'DG', 'SGAC')
  @ApiOperation({ summary: 'Catégories de dépenses de l’institut (les 9 par défaut sont créées au premier accès)' })
  categories(@InstitutCourant() institutId: number) {
    return this.depenses.categories(institutId);
  }

  @Post('categories')
  @Roles('DG')
  @ApiOperation({ summary: 'Ajouter une catégorie de dépenses' })
  creerCategorie(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: CreerCategorieDepenseDto, @Req() req: Request) {
    return this.depenses.creerCategorie(acteur, institutId, dto, contexteRequete(req));
  }

  @Patch('categories/:id')
  @Roles('DG')
  @ApiOperation({ summary: 'Renommer ou désactiver une catégorie' })
  modifierCategorie(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ModifierCategorieDepenseDto,
    @Req() req: Request,
  ) {
    return this.depenses.modifierCategorie(acteur, institutId, id, dto, contexteRequete(req));
  }

  @Get('mes-depenses')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: "Mes dépenses en attente de validation et celles enregistrées aujourd'hui" })
  mesDepenses(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number) {
    return this.depenses.mesDepenses(acteur, institutId);
  }

  @Get('resume')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Le badge : nombre et montants (par devise) des dépenses en attente de validation' })
  resume(@InstitutCourant() institutId: number) {
    return this.depenses.resume(institutId);
  }

  @Get()
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Lister les dépenses (filtres : statut, catégorie, mode, devise, dates, recherche)' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerDepensesDto) {
    return this.depenses.lister(institutId, filtres);
  }

  @Get(':id')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Détail d’une dépense' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.depenses.detail(institutId, id);
  }

  @Post()
  @Roles('ADMIN_BUDGET')
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Clé unique par formulaire (ex. un UUID). Rejouer le même envoi renvoie la dépense déjà créée.' })
  @ApiOperation({ summary: 'Enregistrer une dépense : elle reste EN ATTENTE jusqu’à la validation du DG' })
  async creer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() dto: CreerDepenseDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultat = await this.depenses.creer(acteur, institutId, lireCle(cle), dto, contexteRequete(req));
    if (resultat.dejaEnregistree) res.status(200); // un envoi répété n'est pas une nouvelle création
    return resultat;
  }

  @Post(':id/valider')
  @HttpCode(200)
  @Roles('DG')
  @ApiOperation({ summary: 'Valider une dépense en attente : la SORTIE est écrite dans le journal de caisse' })
  valider(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.depenses.valider(acteur, institutId, id, contexteRequete(req));
  }

  @Post(':id/refuser')
  @HttpCode(200)
  @Roles('DG')
  @ApiOperation({ summary: 'Refuser une dépense en attente (motif obligatoire)' })
  refuser(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotifDepenseDto,
    @Req() req: Request,
  ) {
    return this.depenses.refuser(acteur, institutId, id, dto.motif, contexteRequete(req));
  }

  @Post(':id/annuler')
  @HttpCode(200)
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Annuler MA dépense EN ATTENTE (motif obligatoire)' })
  annuler(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotifDepenseDto,
    @Req() req: Request,
  ) {
    return this.depenses.annuler(acteur, institutId, id, dto.motif, false, contexteRequete(req));
  }

  @Post(':id/annulation-validee')
  @HttpCode(200)
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Annuler une dépense VALIDÉE (Super Admin seulement) : une ligne inverse est écrite dans le journal' })
  annulerValidee(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotifDepenseDto,
    @Req() req: Request,
  ) {
    return this.depenses.annuler(acteur, institutId, id, dto.motif, true, contexteRequete(req));
  }
}