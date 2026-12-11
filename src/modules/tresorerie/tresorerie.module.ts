import { Module } from '@nestjs/common';
import { CaisseModule } from '../caisse/caisse.module.js';
import { RapportsModule } from '../rapports/rapports.module.js';
import { TresorerieController } from './tresorerie.controller.js';
import { TresorerieService } from './tresorerie.service.js';

@Module({
  imports: [RapportsModule, CaisseModule], // on réutilise leurs calculs : une seule source de vérité
  controllers: [TresorerieController],
  providers: [TresorerieService],
})
export class TresorerieModule {}