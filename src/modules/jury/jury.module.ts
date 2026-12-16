import { Module } from '@nestjs/common';
import { ParcoursModule } from '../parcours/parcours.module.js';
import { JuryController } from './jury.controller.js';
import { JuryService } from './jury.service.js';

@Module({
  imports: [ParcoursModule], // on réutilise le calcul des dettes : une seule source de vérité
  controllers: [JuryController],
  providers: [JuryService],
  exports: [JuryService], // les exports (B7b-2) et les instantanés (B7b-3) s'en serviront
})
export class JuryModule {}