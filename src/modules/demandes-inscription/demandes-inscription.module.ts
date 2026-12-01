import { Module } from '@nestjs/common';
import { EtudiantsModule } from '../etudiants/etudiants.module.js';
import { CaptchaService } from './captcha.service.js';
import { DemandesController } from './demandes.controller.js';
import { DemandesService } from './demandes.service.js';
import { InscriptionPubliqueController } from './inscription-publique.controller.js';
import { InscriptionPubliqueService } from './inscription-publique.service.js';

@Module({
  imports: [EtudiantsModule],
  controllers: [InscriptionPubliqueController, DemandesController],
  providers: [CaptchaService, InscriptionPubliqueService, DemandesService],
})
export class DemandesInscriptionModule {}