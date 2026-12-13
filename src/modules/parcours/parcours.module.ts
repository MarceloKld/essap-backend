import { Module } from '@nestjs/common';
import { DettesService } from './dettes.service.js';
import { ParcoursController } from './parcours.controller.js';
import { ParcoursService } from './parcours.service.js';

@Module({
  controllers: [ParcoursController],
  providers: [DettesService, ParcoursService],
  exports: [DettesService], // le portail de l'étudiant et les délibérations s'en serviront
})
export class ParcoursModule {}