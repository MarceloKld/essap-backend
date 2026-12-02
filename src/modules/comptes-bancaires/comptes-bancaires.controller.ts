import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { ComptesBancairesService } from './comptes-bancaires.service.js';
import { CreerCompteDto, ListerComptesDto, ModifierCompteDto } from './dto/compte-bancaire.dto.js';

/** Comptes bancaires de l'institut (FACULTATIFS). Lecture : DG, SGAC, Budget. Écriture : DG et Super Admin. */
@ApiTags('Comptes bancaires')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('comptes-bancaires')
export class ComptesBancairesController {
  constructor(private readonly comptes: ComptesBancairesService) {}

  @Get()
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Lister les comptes bancaires (filtres devise et actif)' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerComptesDto) {
    return this.comptes.lister(institutId, filtres);
  }

  @Get(':id')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Un compte bancaire' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.comptes.detail(institutId, id);
  }

  @Post()
  @Roles('DG')
  @ApiOperation({ summary: 'Ajouter un compte bancaire (facultatif)' })
  creer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Body() dto: CreerCompteDto,
    @Req() req: Request,
  ) {
    return this.comptes.creer(acteur, institutId, dto, contexteRequete(req));
  }

  @Patch(':id')
  @Roles('DG')
  @ApiOperation({ summary: 'Modifier (intitulé, agence, SWIFT, visibilité) ou désactiver. Banque, numéro et devise ne changent jamais.' })
  modifier(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModifierCompteDto,
    @Req() req: Request,
  ) {
    return this.comptes.modifier(acteur, institutId, id, dto, contexteRequete(req));
  }
}