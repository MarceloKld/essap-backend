import { Controller, Get, Header, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { AnnuelDto, JournalierDto, MensuelDto } from './dto/rapport.dto.js';
import { RapportsService, type Periode } from './rapports.service.js';

const TYPE_EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Rapports financiers : Super Admin, DG et SGAC. L'Administrateur du Budget n'y a PAS accès.
 * Les rapports lisent le journal de caisse : ils ne peuvent pas contredire les soldes.
 */
@ApiTags('Rapports')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('rapports')
export class RapportsController {
  constructor(private readonly rapports: RapportsService) {}

  private async excel(acteur: PayloadAcces, institutId: number, periode: Periode, req: Request): Promise<StreamableFile> {
    const { tampon, nomFichier } = await this.rapports.exporter(acteur, institutId, periode, contexteRequete(req));
    return new StreamableFile(tampon, { type: TYPE_EXCEL, disposition: `attachment; filename="${nomFichier}"` });
  }

  @Get('journalier')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Rapport d’une journée : recettes, dépenses, résultat, analyses (JSON)' })
  journalier(@InstitutCourant() institutId: number, @Query() q: JournalierDto) {
    return this.rapports.rapport(institutId, this.rapports.periodeJour(q.date));
  }

  @Get('journalier/excel')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(TYPE_EXCEL)
  @ApiOperation({ summary: 'Rapport d’une journée en Excel' })
  excelJournalier(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: JournalierDto, @Req() req: Request) {
    return this.excel(acteur, institutId, this.rapports.periodeJour(q.date), req);
  }

  @Get('mensuel')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Rapport d’un mois, avec l’évolution jour par jour (JSON)' })
  mensuel(@InstitutCourant() institutId: number, @Query() q: MensuelDto) {
    return this.rapports.rapport(institutId, this.rapports.periodeMois(q));
  }

  @Get('mensuel/excel')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(TYPE_EXCEL)
  @ApiOperation({ summary: 'Rapport d’un mois en Excel' })
  excelMensuel(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: MensuelDto, @Req() req: Request) {
    return this.excel(acteur, institutId, this.rapports.periodeMois(q), req);
  }

  @Get('annuel')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Rapport d’une année scolaire (défaut : l’année active) ou civile, avec l’évolution mois par mois (JSON)' })
  async annuel(@InstitutCourant() institutId: number, @Query() q: AnnuelDto) {
    return this.rapports.rapport(institutId, await this.rapports.periodeAnnee(institutId, q));
  }

  @Get('annuel/excel')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(TYPE_EXCEL)
  @ApiOperation({ summary: 'Rapport d’une année en Excel' })
  async excelAnnuel(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: AnnuelDto, @Req() req: Request) {
    return this.excel(acteur, institutId, await this.rapports.periodeAnnee(institutId, q), req);
  }
}