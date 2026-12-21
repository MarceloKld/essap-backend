import { Module } from '@nestjs/common';
import { TauxChangeModule } from '../taux-change/taux-change.module.js';
import { RecusModule } from '../recus/recus.module.js';
import { PaiementsController } from './paiements.controller.js';
import { PaiementsService } from './paiements.service.js';

@Module({
  imports: [TauxChangeModule, RecusModule], // pour le taux du jour
  controllers: [PaiementsController],
  providers: [PaiementsService],
  exports: [PaiementsService], // les corrections de paiements s'en servent
})
export class PaiementsModule {}