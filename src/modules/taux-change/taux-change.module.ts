import { Module } from '@nestjs/common';
import { TauxChangeController } from './taux-change.controller.js';
import { TauxChangeService } from './taux-change.service.js';

@Module({
  controllers: [TauxChangeController],
  providers: [TauxChangeService],
  exports: [TauxChangeService], // les paiements s'en serviront (B6c)
})
export class TauxChangeModule {}