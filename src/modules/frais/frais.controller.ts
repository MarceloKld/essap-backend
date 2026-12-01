import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { CreerCategorieDto } from './dto/creer-categorie.dto.js';
import { CreerFraisDto } from './dto/creer-frais.dto.js';
import { ApplicablesDto, ListerFraisDto } from './dto/lister-frais.dto.js';
import { ModifierFraisDto } from './dto/modifier-frais.dto.js';
import { PlanTranchesDto } from './dto/tranche.dto.js';
import { FraisService } from './frais.service.js';

/**
 * Lecture : DG, SGAC, Administrateur du Budget.
 * Création et modification des frais : SGAC et Super Admin SEULEMENT (cahier des charges).
 * Catégories : Super Admin (elles sont communes à tous les instituts).
 */
@ApiTags('Frais et tranches')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('frais')
export class FraisController {
  constructor(private readonly frais: FraisService) {}

  // Les routes « fixes » (categories, applicables) doivent être AVANT « :id ».
  @Get('categories')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Catégories de frais (académiques et annexes)' })
  categories() {
    return this.frais.categories();
  }

  @Post('categories')
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Ajouter une catégorie de frais (commune à tous les instituts)' })
  creerCategorie(@UtilisateurCourant() acteur: PayloadAcces, @Body() dto: CreerCategorieDto, @Req() req: Request) {
    return this.frais.creerCategorie(acteur, dto, contexteRequete(req));
  }

  @Get('applicables')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Les frais qui s’appliquent à une classe (sa classe, sa filière, et « toutes les classes »)' })
  applicables(@InstitutCourant() institutId: number, @Query() q: ApplicablesDto) {
    return this.frais.applicables(institutId, q);
  }

  @Get()
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Lister les frais (année active par défaut) : filtres nature, catégorie, classe, filière, actif' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerFraisDto) {
    return this.frais.lister(institutId, filtres);
  }

  @Get(':id')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Un frais avec son plan de tranches et sous-tranches' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.frais.detail(institutId, id);
  }

  @Post()
  @Roles('SGAC')
  @ApiOperation({ summary: 'Créer un frais (classe, filière ou toutes les classes), avec un plan de tranches facultatif' })
  creer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Body() dto: CreerFraisDto,
    @Req() req: Request,
  ) {
    return this.frais.creer(acteur, institutId, dto, contexteRequete(req));
  }

  @Patch(':id')
  @Roles('SGAC')
  @ApiOperation({ summary: 'Modifier un frais (libellé, description, activation ; montant sous conditions)' })
  modifier(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModifierFraisDto,
    @Req() req: Request,
  ) {
    return this.frais.modifier(acteur, institutId, id, dto, contexteRequete(req));
  }

  @Put(':id/tranches')
  @Roles('SGAC')
  @ApiOperation({ summary: 'Remplacer le plan de tranches et sous-tranches (liste vide = supprimer le plan)' })
  remplacerPlan(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PlanTranchesDto,
    @Req() req: Request,
  ) {
    return this.frais.remplacerPlan(acteur, institutId, id, dto, contexteRequete(req));
  }
}