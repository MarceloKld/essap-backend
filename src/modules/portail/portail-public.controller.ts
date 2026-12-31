import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { etagDe } from '../charge/etag.js';
import { ConsultationPortailDto, IdentifiantsPortailDto, VerificationQueryDto } from './dto/portail.dto.js';
import { PortailService } from './portail.service.js';
import { Protegee } from '../charge/protegee.decorator.js';

/**
 * PORTAIL PUBLIC : aucune connexion. Les identifiants voyagent dans le CORPS de la requête (jamais dans l'adresse, qui se retrouve
 * dans les journaux). Réponses jamais mises en mémoire côté navigateur : ce sont des données personnelles.
 */
@ApiTags('Portail étudiant public')
@Protegee()
@Controller('public')
export class PortailPublicController {
  constructor(private readonly portail: PortailService) {}

  @Public()
  @Post('portail/situation')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ defaut: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'La situation financière d’un étudiant pour une année (matricule + date de naissance, sans session)' })
  async situation(@Body() dto: ConsultationPortailDto, @Req() req: Request) {
    const identite = await this.portail.identifier(dto.matricule, dto.dateNaissance, contexteRequete(req));
    return this.portail.situation(identite, dto.anneeId);
  }

  @Public()
  @Post('portail/recus/:id')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ defaut: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Le reçu numérique (données à afficher en HTML) d’un reçu de l’étudiant' })
  async recu(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IdentifiantsPortailDto, @Req() req: Request) {
    const identite = await this.portail.identifier(dto.matricule, dto.dateNaissance, contexteRequete(req));
    return this.portail.recu(identite, id);
  }

  @Public()
  @Get('verification/:numero')
  @Header('Cache-Control', 'public, max-age=30')
  @Throttle({ defaut: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Vérifier l’authenticité d’un reçu avec son code signé (informations minimales). ETag : 304 si rien n’a changé.' })
  async verifier(@Param('numero') numero: string, @Query() q: VerificationQueryDto, @Res({ passthrough: true }) res: Response) {
    const corps = await this.portail.verifier(numero, q.c);
    res.setHeader('ETag', etagDe(JSON.stringify(corps))); // Express répond 304 sans corps si le navigateur présente le même ETag
    return corps;
  }
}