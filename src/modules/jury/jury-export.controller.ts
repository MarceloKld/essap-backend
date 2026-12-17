import { Controller, Get, Header, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { ListerExportsDto } from './dto/export.dto.js';
import { AffichageJuryDto, ListeJuryDto } from './dto/jury.dto.js';
import { JuryExportService, type FichierExporte, type FormatExport } from './jury-export.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Exports de l'aide aux jurys : SGAC, DG et Super Admin. Le JOURNAL des exports : DG et Super Admin seulement.
 * Les fichiers sont générés à la volée avec la date, l'heure, le filtre et le nom de l'utilisateur ; chaque export est tracé.
 */
@ApiTags('Aide aux jurys - exports')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('jury')
export class JuryExportController {
  constructor(private readonly exports: JuryExportService) {}

  private fichier(f: FichierExporte): StreamableFile {
    return new StreamableFile(f.tampon, { type: f.type, disposition: `attachment; filename="${f.nomFichier}"` });
  }

  private async liste(acteur: PayloadAcces, institutId: number, q: ListeJuryDto, format: FormatExport, req: Request): Promise<StreamableFile> {
    return this.fichier(await this.exports.liste(acteur, institutId, q, format, contexteRequete(req)));
  }

  @Get('liste/excel')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(XLSX)
  @ApiOperation({ summary: 'La liste d’une classe en Excel (mêmes filtres que GET /jury/liste ; la pagination est ignorée). Export tracé.' })
  excel(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: ListeJuryDto, @Req() req: Request) {
    return this.liste(acteur, institutId, q, 'xlsx', req);
  }

  @Get('liste/word')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces(DOCX)
  @ApiOperation({ summary: 'La liste d’une classe en Word (A4 paysage). Export tracé.' })
  word(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: ListeJuryDto, @Req() req: Request) {
    return this.liste(acteur, institutId, q, 'docx', req);
  }

  @Get('liste/pdf')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'La liste d’une classe en PDF (A4 paysage). Export tracé.' })
  pdf(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: ListeJuryDto, @Req() req: Request) {
    return this.liste(acteur, institutId, q, 'pdf', req);
  }

  @Get('affichage/pdf')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'La liste « en ordre / non en ordre » prête à imprimer pour l’affichage : aucun montant. Export tracé.' })
  async affichage(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: AffichageJuryDto, @Req() req: Request) {
    return this.fichier(await this.exports.affichagePdf(acteur, institutId, q, contexteRequete(req)));
  }

  @Get('exports')
  @Header('Cache-Control', 'no-store')
  @Roles('DG')
  @ApiOperation({ summary: 'Le journal des exports : qui a exporté quoi, quand, avec quel filtre (DG et Super Admin)' })
  historique(@InstitutCourant() institutId: number, @Query() filtres: ListerExportsDto) {
    return this.exports.historique(institutId, filtres);
  }
}