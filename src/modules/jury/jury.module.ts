import { Module } from '@nestjs/common';
import { ParcoursModule } from '../parcours/parcours.module.js';
import { LogoInstitutService } from './export/logo-institut.service.js';
import { JuryExportController } from './jury-export.controller.js';
import { JuryExportService } from './jury-export.service.js';
import { JuryController } from './jury.controller.js';
import { JuryService } from './jury.service.js';

@Module({
  imports: [ParcoursModule], // on réutilise le calcul des dettes : une seule source de vérité
  controllers: [JuryController, JuryExportController],
  providers: [JuryService, JuryExportService, LogoInstitutService],
  exports: [JuryService, JuryExportService], // les instantanés (B7b-3) s'en serviront
})
export class JuryModule {}