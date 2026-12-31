import { Body, Controller, Get, Header, HttpCode, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { DefinirProtectionDto } from './dto/protection.dto.js';
import { ProtectionService } from './protection.service.js';

@ApiTags('Protection du serveur')
@ApiBearerAuth()
@Controller('protection')
export class ProtectionController {
  constructor(private readonly protection: ProtectionService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Roles('DG')
  @ApiOperation({ summary: 'Le niveau de protection actuel (NORMAL, LIMITE, BLOQUE), sa raison et ses seuils (DG et Super Admin, lecture)' })
  etat() {
    return this.protection.etat();
  }

  @Put()
  @HttpCode(200)
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'SUPER ADMIN SEULEMENT : forcer un niveau pour tout le serveur (NORMAL = revenir à l’automatique). Écrit dans l’audit.' })
  definir(@UtilisateurCourant() acteur: PayloadAcces, @Body() dto: DefinirProtectionDto, @Req() req: Request) {
    return this.protection.definirManuel(acteur, dto, contexteRequete(req));
  }
}