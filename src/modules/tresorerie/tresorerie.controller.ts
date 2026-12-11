import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ListerFluxDto, TableauDeBordDto } from './dto/tresorerie.dto.js';
import { TresorerieService } from './tresorerie.service.js';

/** Super Admin, DG et SGAC. L'Administrateur du Budget n'y a PAS accès. Rien n'est mis en cache : ce sont les chiffres du moment. */
@ApiTags('Trésorerie')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('tresorerie')
export class TresorerieController {
  constructor(private readonly tresorerie: TresorerieService) {}

  @Get('tableau-de-bord')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Tableau de bord : soldes, aujourd’hui, mois, 14 jours, impayés par classe, échéances à venir, alertes' })
  tableauDeBord(@InstitutCourant() institutId: number, @Query() q: TableauDeBordDto) {
    return this.tresorerie.tableauDeBord(institutId, q);
  }

  @Get('flux')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Le journal de caisse : filtres (type, sens, mode, devise, compte, dates, libellé), pagination et totaux de la sélection' })
  flux(@InstitutCourant() institutId: number, @Query() filtres: ListerFluxDto) {
    return this.tresorerie.flux(institutId, filtres);
  }
}