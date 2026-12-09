import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { CaisseService } from './caisse.service.js';
import { AjustementDto, CloturerDto, ListerCloturesDto, OuvertureDto } from './dto/caisse.dto.js';

/**
 * Soldes, ouvertures, clôtures (avec écarts) : DG et SGAC consultent ; le DG saisit les soldes d'ouverture.
 * Ajustements : Super Admin seulement. Clôture : Administrateur du Budget (comptage à l'aveugle).
 */
@ApiTags('Caisse centrale')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('caisse')
export class CaisseController {
  constructor(private readonly caisse: CaisseService) {}

  @Get('soldes')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Soldes de la caisse par devise et par poche (espèces, mobile money, chaque compte bancaire)' })
  soldes(@InstitutCourant() institutId: number) {
    return this.caisse.soldes(institutId);
  }

  @Get('ouvertures')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "Les soldes d'ouverture déjà saisis" })
  ouvertures(@InstitutCourant() institutId: number) {
    return this.caisse.ouvertures(institutId);
  }

  @Post('ouvertures')
  @Roles('DG')
  @ApiOperation({ summary: "Saisir le solde d'ouverture d'une poche de la caisse (une seule fois par poche)" })
  creerOuverture(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: OuvertureDto, @Req() req: Request) {
    return this.caisse.creerOuverture(acteur, institutId, dto, contexteRequete(req));
  }

  @Post('ajustements')
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Ajustement exceptionnel (entrée ou sortie, motif obligatoire) : le journal ne s’efface jamais' })
  creerAjustement(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: AjustementDto, @Req() req: Request) {
    return this.caisse.creerAjustement(acteur, institutId, dto, contexteRequete(req));
  }

  @Post('clotures')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Clôturer la journée : montant compté en espèces (USD et FC). Le Budget ne voit pas l’écart.' })
  cloturer(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: CloturerDto, @Req() req: Request) {
    return this.caisse.cloturer(acteur, institutId, dto, contexteRequete(req));
  }

  // Les routes « fixes » (mes-clotures) doivent être AVANT « clotures/:id ».
  @Get('mes-clotures')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: 'Mes dernières clôtures (sans attendu ni écart)' })
  mesClotures(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number) {
    return this.caisse.mesClotures(acteur, institutId);
  }

  @Get('clotures')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Lister les clôtures avec attendu, compté et écart (filtres : dates, avecEcart)' })
  clotures(@InstitutCourant() institutId: number, @Query() filtres: ListerCloturesDto) {
    return this.caisse.clotures(institutId, filtres);
  }

  @Get('clotures/:id')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Détail d’une clôture' })
  detailCloture(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.caisse.detailCloture(institutId, id);
  }
}