import { Module } from '@nestjs/common';
import { CaisseController } from './caisse.controller.js';
import { CaisseService } from './caisse.service.js';

@Module({
  controllers: [CaisseController],
  providers: [CaisseService],
  exports: [CaisseService], // le tableau de bord de trésorerie réutilise les soldes
})
export class CaisseModule {}