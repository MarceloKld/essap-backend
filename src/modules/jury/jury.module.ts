import { Module } from '@nestjs/common';
import { ParcoursModule } from '../parcours/parcours.module.js';
import { LogoInstitutService } from './export/logo-institut.service.js';
import { InstantanesJuryController } from './instantanes-jury.controller.js';
import { InstantanesJuryService } from './instantanes-jury.service.js';
import { JuryExportController } from './jury-export.controller.js';
import { JuryExportService } from './jury-export.service.js';
import { JuryController } from './jury.controller.js';
import { JuryService } from './jury.service.js';

@Module({
  imports: [ParcoursModule], // on réutilise le calcul des dettes : une seule source de vérité
  controllers: [JuryController, JuryExportController, InstantanesJuryController],
  providers: [JuryService, JuryExportService, LogoInstitutService, InstantanesJuryService],
  exports: [JuryService, JuryExportService],
})
export class JuryModule {}