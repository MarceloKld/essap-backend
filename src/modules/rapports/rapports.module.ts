import { Module } from '@nestjs/common';
import { RapportsController } from './rapports.controller.js';
import { RapportsService } from './rapports.service.js';

@Module({
  controllers: [RapportsController],
  providers: [RapportsService],
  exports: [RapportsService], // le tableau de bord de trésorerie réutilise les mêmes calculs
})
export class RapportsModule {}