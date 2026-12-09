import { Module } from '@nestjs/common';
import { CaisseController } from './caisse.controller.js';
import { CaisseService } from './caisse.service.js';

@Module({
  controllers: [CaisseController],
  providers: [CaisseService],
})
export class CaisseModule {}