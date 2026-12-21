import { Module } from '@nestjs/common';
import { PaiementsModule } from '../paiements/paiements.module.js';
import { TauxChangeModule } from '../taux-change/taux-change.module.js';
import { CorrectionsController } from './corrections.controller.js';
import { CorrectionsService } from './corrections.service.js';

@Module({
  imports: [PaiementsModule, TauxChangeModule], // les règles des paiements et le taux de change
  controllers: [CorrectionsController],
  providers: [CorrectionsService],
})
export class CorrectionsModule {}