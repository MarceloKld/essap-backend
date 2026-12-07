import { Module } from '@nestjs/common';
import { RecusController } from './recus.controller.js';
import { RecusPdfService } from './recus-pdf.service.js';
import { RecusService } from './recus.service.js';

@Module({
  controllers: [RecusController],
  providers: [RecusService, RecusPdfService],
  exports: [RecusService], // PaiementsService émet les reçus dans sa transaction
})
export class RecusModule {}