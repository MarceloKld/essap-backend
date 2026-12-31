import { Controller, Get, Header } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { SurveillanceService } from './surveillance.service.js';

@ApiTags('Surveillance')
@ApiBearerAuth()
@Controller('surveillance')
export class SurveillanceController {
  constructor(private readonly surveillance: SurveillanceService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Roles('DG')
  @ApiOperation({ summary: 'Mesures du serveur : requêtes par seconde, latences, erreurs, retard de la boucle, CPU, mémoire, cache, file d’attente, base, historique de 15 minutes' })
  instantane() {
    return this.surveillance.instantane();
  }
}