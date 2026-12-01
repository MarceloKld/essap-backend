import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { DemandesService } from './demandes.service.js';
import { FinaliserDemandeDto } from './dto/finaliser-demande.dto.js';
import { ListerDemandesDto } from './dto/lister-demandes.dto.js';
import { RefuserDemandeDto } from './dto/refuser-demande.dto.js';

/** Traitement des demandes par le DG et le SGAC, dans l'INSTITUT COURANT. */
@ApiTags('Demandes d’inscription (personnel)')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Roles('DG', 'SGAC')
@Controller('demandes-inscription')
export class DemandesController {
  constructor(private readonly demandes: DemandesService) {}

  // Cette route doit être AVANT « :id ».
  @Get('resume')
  @ApiOperation({ summary: 'Nombre de demandes en attente (badge) et de doublons possibles' })
  resume(@InstitutCourant() institutId: number) {
    return this.demandes.resume(institutId);
  }

  @Get()
  @ApiOperation({ summary: 'Lister les demandes (les plus anciennes d’abord) : recherche et filtre par statut' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerDemandesDto) {
    return this.demandes.lister(institutId, filtres);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’une demande, avec l’étudiant déjà connu s’il y en a un' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.demandes.detail(institutId, id);
  }

  @Post(':id/finaliser')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'FINALISER : crée l’étudiant, attribue le matricule et ouvre son compte' })
  finaliser(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinaliserDemandeDto,
    @Req() req: Request,
  ) {
    return this.demandes.finaliser(acteur, institutId, id, dto, contexteRequete(req));
  }

  @Post(':id/refuser')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refuser une demande (motif obligatoire)' })
  refuser(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefuserDemandeDto,
    @Req() req: Request,
  ) {
    return this.demandes.refuser(acteur, institutId, id, dto.motif, contexteRequete(req));
  }
}