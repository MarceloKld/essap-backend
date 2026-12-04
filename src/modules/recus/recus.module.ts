import { Module } from '@nestjs/common';
import { RecusController } from './recus.controller.js';
import { RecusService } from './recus.service.js';

@Module({
  controllers: [RecusController],
  providers: [RecusService],
  exports: [RecusService], // PaiementsService émet les reçus dans sa transaction
})
export class RecusModule {}