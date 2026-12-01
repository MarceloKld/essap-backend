import { Module } from '@nestjs/common';
import { MediasModule } from '../medias/medias.module.js';
import { EtudiantsController } from './etudiants.controller.js';
import { EtudiantsService } from './etudiants.service.js';
import { FicheInscriptionService } from './fiche/fiche-inscription.service.js';
import { InscriptionsService } from './inscriptions.service.js';
import { MatriculeService } from './matricule.service.js';
import { PhotoEtudiantService } from './photo-etudiant.service.js';
import { PhotosEtudiantsController } from './photos.controller.js';

@Module({
  imports: [MediasModule],
  controllers: [EtudiantsController, PhotosEtudiantsController],
  providers: [EtudiantsService, InscriptionsService, MatriculeService, FicheInscriptionService, PhotoEtudiantService],
  exports: [PhotoEtudiantService, InscriptionsService], // l'espace étudiant et les demandes s'en servent
})
export class EtudiantsModule {}