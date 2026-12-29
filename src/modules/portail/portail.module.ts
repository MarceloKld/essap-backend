import { Module } from '@nestjs/common';
import { ParcoursModule } from '../parcours/parcours.module.js';
import { PhotoObligatoireService } from './photo-obligatoire.service.js';
import { PortailEtudiantController } from './portail-etudiant.controller.js';
import { PortailPublicController } from './portail-public.controller.js';
import { PortailService } from './portail.service.js';
import { VerificationRecuService } from './verification-recu.service.js';

@Module({
  imports: [ParcoursModule], // le calcul des frais et des dettes : une seule source de vérité
  controllers: [PortailPublicController, PortailEtudiantController],
  providers: [PortailService, VerificationRecuService, PhotoObligatoireService],
  exports: [VerificationRecuService], // B9b : le QR imprimé sur les PDF s'en servira
})
export class PortailModule {}