import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { AuditIntegriteService } from './audit-integrite.service.js';
import { VerifierAuditDto } from './dto/verifier-audit.dto.js';

/** Intégrité du journal d'audit : réservée au Super Admin. */
@ApiTags('Audit - intégrité')
@ApiBearerAuth()
@Controller('audit-integrite')
export class AuditIntegriteController {
  constructor(private readonly integrite: AuditIntegriteService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Roles('SUPER_ADMIN')
  @ApiOperation({
    summary: 'Vérifie le chaînage du journal d’audit (toutes les chaînes, ou celle d’un institut) et désigne la première ligne altérée. Renvoie aussi la tête de chaque chaîne : à conserver hors de la base.',
  })
  verifier(@UtilisateurCourant() acteur: PayloadAcces, @Query() q: VerifierAuditDto, @Req() req: Request) {
    return this.integrite.verifier(acteur, q, contexteRequete(req));
  }
}