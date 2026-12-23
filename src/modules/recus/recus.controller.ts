import { Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { FormatRecuDto } from './dto/format-recu.dto.js';
import { ListerRecusDto, RecusDuJourDto } from './dto/recu.dto.js';
import type { FormatRecu } from './pdf/recu.pdf.js';
import { RecusPdfService } from './recus-pdf.service.js';
import { RecusService } from './recus.service.js';
import type { SnapshotRecu } from './snapshot-recu.js';

type Impression = Awaited<ReturnType<RecusService['imprimer']>>;

/**
 * Administrateur du Budget : SES reçus du jour (routes « mes-recus-du-jour »).
 * DG, SGAC et Super Admin : tous les reçus de l'institut.
 * Il n'y a AUCUNE route pour créer ou modifier un reçu : il est émis automatiquement par la validation d'un paiement.
 */
@ApiTags('Reçus')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('recus')
export class RecusController {
  constructor(
    private readonly recus: RecusService,
    private readonly pdfs: RecusPdfService,
  ) {}

  /** Fabrique la réponse PDF d'une impression (le compteur ORIGINAL / DUPLICATA est déjà à jour). */
  private async pdf(r: Impression, format: FormatRecu | undefined): Promise<StreamableFile> {
    const tampon = await this.pdfs.generer(
      {
        numero: r.recu.numero, mention: r.mention, annule: r.recu.annule, motifAnnulation: r.recu.motifAnnulation,
        contenu: r.recu.contenu as unknown as SnapshotRecu, emisPar: r.recu.emisPar,
        lien: r.recu.remplace ? `Remplace le reçu ${r.recu.remplace.numero}` : r.recu.remplacePar ? `Remplacé par le reçu ${r.recu.remplacePar.numero}` : null,
      },
      format ?? 'a4',
    );
    return new StreamableFile(tampon, { type: 'application/pdf', disposition: `inline; filename="${r.recu.numero}.pdf"` });
  }

  // Les routes « fixes » (mes-recus-du-jour) doivent être AVANT « :id ».
  @Get('mes-recus-du-jour')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: "Mes reçus d'aujourd'hui (option : le reçu d'un paiement précis)" })
  mesRecus(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Query() q: RecusDuJourDto) {
    return this.recus.mesRecusDuJour(acteur, institutId, q.paiementId);
  }

  @Get('mes-recus-du-jour/:id')
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: "Un de mes reçus d'aujourd'hui" })
  monRecu(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.recus.detail(institutId, id, { acteurId: acteur.sub });
  }

  @Post('mes-recus-du-jour/:id/imprimer')
  @HttpCode(200)
  @Roles('ADMIN_BUDGET')
  @ApiOperation({ summary: "Imprimer un de mes reçus d'aujourd'hui (JSON) : ORIGINAL la première fois, puis DUPLICATA n° X" })
  monImpression(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.recus.imprimer(acteur, institutId, id, { acteurId: acteur.sub }, contexteRequete(req));
  }

  @Post('mes-recus-du-jour/:id/pdf')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles('ADMIN_BUDGET')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: "PDF d'un de mes reçus d'aujourd'hui (a4, 58 ou 80 mm). Compte comme une impression." })
  async monPdf(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FormatRecuDto,
    @Req() req: Request,
  ) {
    const impression = await this.recus.imprimer(acteur, institutId, id, { acteurId: acteur.sub }, contexteRequete(req));
    return this.pdf(impression, q.format);
  }

  @Get()
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Lister les reçus (filtres : paiement, dates, recherche par numéro, matricule ou nom)' })
  lister(@InstitutCourant() institutId: number, @Query() filtres: ListerRecusDto) {
    return this.recus.lister(institutId, filtres);
  }

  @Get(':id')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: "Un reçu avec son instantané (le contenu tel qu'au moment du paiement)" })
  detail(@InstitutCourant() institutId: number, @Param('id', ParseUUIDPipe) id: string) {
    return this.recus.detail(institutId, id);
  }

  @Post(':id/imprimer')
  @HttpCode(200)
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Imprimer un reçu (JSON) : ORIGINAL la première fois, puis DUPLICATA n° X (ANNULÉ si le paiement est annulé)' })
  imprimer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.recus.imprimer(acteur, institutId, id, undefined, contexteRequete(req));
  }

  @Post(':id/pdf')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'PDF d’un reçu (a4, 58 ou 80 mm). Compte comme une impression : ORIGINAL, DUPLICATA n° X ou ANNULÉ.' })
  async pdfRecu(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FormatRecuDto,
    @Req() req: Request,
  ) {
    const impression = await this.recus.imprimer(acteur, institutId, id, undefined, contexteRequete(req));
    return this.pdf(impression, q.format);
  }
}