import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { PaginationDto } from '../../common/dto/pagination.dto.js';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { ConvertirDto, CreerTauxDto } from './dto/taux-change.dto.js';
import { TauxChangeService } from './taux-change.service.js';

/** Lecture : DG, SGAC, Administrateur du Budget. Fixer un taux : Super Admin, DG, Administrateur du Budget. */
@ApiTags('Taux de change')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('taux-change')
export class TauxChangeController {
  constructor(private readonly taux: TauxChangeService) {}

  // Les routes « fixes » (courant, convertir) n'entrent pas en conflit avec la route de base.
  @Get('courant')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Le taux en vigueur maintenant (1 USD = X FC)' })
  courant(@InstitutCourant() institutId: number) {
    return this.taux.courant(institutId);
  }

  @Get('convertir')
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Convertir un montant (USD vers FC ou FC vers USD) au taux valable à une date' })
  convertir(@InstitutCourant() institutId: number, @Query() q: ConvertirDto) {
    return this.taux.convertir(institutId, q);
  }

  @Get()
  @Roles('DG', 'SGAC', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Historique des taux (le plus récent d’abord)' })
  historique(@InstitutCourant() institutId: number, @Query() p: PaginationDto) {
    return this.taux.historique(institutId, p);
  }

  @Post()
  @Roles('DG', 'ADMIN_BUDGET')
  @ApiOperation({ summary: 'Fixer un nouveau taux (il ne remplace pas l’ancien : l’historique est conservé)' })
  creer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Body() dto: CreerTauxDto,
    @Req() req: Request,
  ) {
    return this.taux.creer(acteur, institutId, dto, contexteRequete(req));
  }
}