import { Module } from '@nestjs/common';
import { FraisController } from './frais.controller.js';
import { FraisService } from './frais.service.js';

@Module({
  controllers: [FraisController],
  providers: [FraisService],
})
export class FraisModule {}