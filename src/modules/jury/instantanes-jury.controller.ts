import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { AffichageInstantaneDto, CreerInstantaneDto, FiltresInstantaneDto, ListerInstantanesDto } from './dto/instantane.dto.js';
import type { FichierExporte, FormatExport } from './jury-export.service.js';
import { InstantanesJuryService } from './instantanes-jury.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Instantanés figés de l'aide aux jurys : SGAC, DG et Super Admin. Un instantané ne se modifie et ne se supprime JAMAIS. */
@ApiTags('Aide aux jurys - instantanés')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('jury/instantanes')
export class InstantanesJuryController {
  constructor(private readonly instantanes: InstantanesJuryService) {}

  private fichier(f: FichierExporte): StreamableFile {
    return new StreamableFile(f.tampon, { type: f.type, disposition: `attachment; filename="${f.nomFichier}"` });
  }

  private async liste(acteur: PayloadAcces, institutId: number, id: string, q: FiltresInstantaneDto, format: FormatExport, req: Request): Promise<StreamableFile> {
    return this.fichier(await this.instantanes.exporter(acteur, institutId, id, q, format, contexteRequete(req)));
  }

  @Post()
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Figer la liste d’une classe pour une année (éventuellement à la fin d’une date de référence). Définitif.' })
  creer(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: CreerInstantaneDto, @Req() req: Request) {
    return this.instantanes.creer(acteur, institutId, dto, contexteRequete(req));
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Les instantanés figés (du plus récent au plus ancien) : année, classe, date, auteur, effectif, taux' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerInstantanesDto) {
    return this.instantanes.lister(institutId, filtres);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'La liste figée, avec les mêmes filtres que GET /jury/liste (appliqués aux données figées)' })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: FiltresInstantaneDto) {
    return this.instantanes.detail(institutId, id, q);
  }

  @Get(':id/affichage')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'La liste « en ordre / non en ordre » de l’instantané : matricule et nom seulement' })
  affichage(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: AffichageInstantaneDto) {
    return this.instantanes.affichage(institutId, id, q);
  }

  @Get(':id/excel')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(XLSX)
  @ApiOperation({ summary: 'La liste figée en Excel. Export tracé.' })
  excel(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: FiltresInstantaneDto, @Req() req: Request) {
    return this.liste(acteur, institutId, id, q, 'xlsx', req);
  }

  @Get(':id/word')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(DOCX)
  @ApiOperation({ summary: 'La liste figée en Word. Export tracé.' })
  word(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: FiltresInstantaneDto, @Req() req: Request) {
    return this.liste(acteur, institutId, id, q, 'docx', req);
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'La liste figée en PDF. Export tracé.' })
  pdf(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: FiltresInstantaneDto, @Req() req: Request) {
    return this.liste(acteur, institutId, id, q, 'pdf', req);
  }

  @Get(':id/affichage/pdf')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'La liste d’affichage de l’instantané en PDF : aucun montant. Export tracé.' })
  async affichagePdf(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string, @Query() q: AffichageInstantaneDto, @Req() req: Request) {
    return this.fichier(await this.instantanes.exporterAffichage(acteur, institutId, id, q, contexteRequete(req)));
  }
}