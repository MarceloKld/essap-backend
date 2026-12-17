import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { DettesService } from './dettes.service.js';
import { GuichetDettesDto, ListerDettesDto } from './dto/dette.dto.js';
import { ParcoursService } from './parcours.service.js';

/**
 * DG, SGAC, Super Admin : tout. Administrateur du Budget : SEULEMENT « dettes/guichet » (les années où l'étudiant doit de l'argent).
 * Une dette est visible mais ne bloque JAMAIS une inscription ni une réinscription.
 */
@ApiTags('Parcours et dettes')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller()
export class ParcoursController {
  constructor(
    private readonly parcours: ParcoursService,
    private readonly dettes: DettesService,
  ) {}

  // Les routes « fixes » (resume, guichet, etudiant/:id) n'entrent pas en conflit avec la route de base.
  @Get('dettes/resume')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Le badge : étudiants avec dette et montants, par année, et cumul des années précédentes' })
  resume(@InstitutCourant() institutId: number) {
    return this.dettes.resume(institutId);
  }

  @Get('dettes/guichet')
  @Header('Cache-Control', 'no-store')
  @Roles('ADMIN_BUDGET', 'DG', 'SGAC')
  @ApiOperation({ summary: 'Par matricule : les années où l’étudiant DOIT de l’argent (pour encaisser : GET /paiements/guichet?anneeId=)' })
  guichet(@InstitutCourant() institutId: number, @Query() q: GuichetDettesDto) {
    return this.dettes.guichet(institutId, q.matricule);
  }

  @Get('dettes/etudiant/:etudiantId')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "La dette d'un étudiant : année par année, frais par frais, tranche par tranche" })
  detailEtudiant(@InstitutCourant() institutId: number, @Param('etudiantId', ParseUUIDPipe) etudiantId: string) {
    return this.dettes.detailEtudiant(institutId, etudiantId);
  }

  @Get('dettes')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Liste nominative des débiteurs pour UNE année et UNE classe (OBLIGATOIRES) ; filtres : minimum, en retard ; tri ; totaux de la sélection' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerDettesDto) {
    return this.dettes.lister(institutId, filtres);
  }

  @Get('parcours/:etudiantId')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "Le parcours d'un étudiant : classe, décision, statut et situation financière, année par année" })
  parcoursEtudiant(@InstitutCourant() institutId: number, @Param('etudiantId', ParseUUIDPipe) etudiantId: string) {
    return this.parcours.parcours(institutId, etudiantId);
  }
}