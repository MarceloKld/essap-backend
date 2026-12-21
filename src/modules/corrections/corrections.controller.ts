import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { CorrectionsService } from './corrections.service.js';
import { DecisionCorrectionDto, DemanderCorrectionDto, ListerCorrectionsDto, RefusCorrectionDto } from './dto/correction.dto.js';

/**
 * Corrections de paiements : le Budget DEMANDE, le DG APPROUVE, le SGAC CONFIRME (la confirmation exécute la correction).
 * Le Super Admin corrige DIRECTEMENT. Le Budget ne voit que SES demandes ; DG, SGAC et Super Admin voient tout.
 */
@ApiTags('Corrections de paiements')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('corrections')
export class CorrectionsController {
  constructor(private readonly corrections: CorrectionsService) {}

  // Les routes « fixes » (resume, directe) doivent être AVANT « :id ».
  @Get('resume')
  @Header('Cache-Control', 'no-store')
  @Roles('ADMIN_BUDGET', 'DG', 'SGAC')
  @ApiOperation({ summary: 'Les compteurs des badges : demandes à traiter par étape, et celles en attente depuis 3 jours ou plus' })
  resume(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number) {
    return this.corrections.resume(acteur, institutId);
  }

  @Post('directe')
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Super Admin : corriger DIRECTEMENT un paiement validé (annule, et remplace si besoin), sans circuit' })
  directe(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: DemanderCorrectionDto, @Req() req: Request) {
    return this.corrections.directe(acteur, institutId, dto, contexteRequete(req));
  }

  @Post()
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Demander la correction d’un paiement VALIDÉ (le serveur simule la correction : une demande impossible est refusée tout de suite)' })
  demander(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: DemanderCorrectionDto, @Req() req: Request) {
    return this.corrections.demander(acteur, institutId, dto, contexteRequete(req));
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @Roles('ADMIN_BUDGET', 'DG', 'SGAC')
  @ApiOperation({ summary: 'Les demandes de correction (le Budget : les siennes ; DG, SGAC et Super Admin : toutes)' })
  lister(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() filtres: ListerCorrectionsDto) {
    return this.corrections.lister(acteur, institutId, filtres);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @Roles('ADMIN_BUDGET', 'DG', 'SGAC')
  @ApiOperation({ summary: 'Une demande : le paiement, le remplacement, qui a décidé quoi et quand, le résultat' })
  detail(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.corrections.detail(acteur, institutId, id);
  }

  @Get(':id/apercu')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Simule l’exécution (sans rien écrire) : la correction passerait-elle maintenant ?' })
  apercu(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.corrections.apercu(institutId, id, acteur);
  }

  @Post(':id/retirer')
  @HttpCode(200)
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Retirer SA demande, tant que le DG ne l’a pas traitée' })
  retirer(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.corrections.retirer(acteur, institutId, id, contexteRequete(req));
  }

  @Post(':id/approuver')
  @HttpCode(200)
  @Roles('DG')
  @ApiOperation({ summary: 'DG : approuver la demande (elle passe à l’étape du SGAC)' })
  approuver(
    @UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionCorrectionDto, @Req() req: Request,
  ) {
    return this.corrections.approuver(acteur, institutId, id, dto, contexteRequete(req));
  }

  @Post(':id/refuser')
  @HttpCode(200)
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'DG (à son étape) ou SGAC (à la sienne) : refuser, avec un motif obligatoire. Définitif.' })
  refuser(
    @UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefusCorrectionDto, @Req() req: Request,
  ) {
    return this.corrections.refuser(acteur, institutId, id, dto, contexteRequete(req));
  }

  @Post(':id/confirmer')
  @HttpCode(200)
  @Roles('SGAC')
  @ApiOperation({ summary: 'SGAC : confirmer. La correction s’EXÉCUTE aussitôt, en une seule transaction (sinon rien ne change)' })
  confirmer(
    @UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionCorrectionDto, @Req() req: Request,
  ) {
    return this.corrections.confirmer(acteur, institutId, id, dto, contexteRequete(req));
  }
}