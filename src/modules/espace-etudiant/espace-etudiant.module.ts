import { Module } from '@nestjs/common';
import { EtudiantsModule } from '../etudiants/etudiants.module.js';
import { EspaceEtudiantController } from './espace-etudiant.controller.js';
import { EspaceEtudiantService } from './espace-etudiant.service.js';

@Module({
  imports: [EtudiantsModule],
  controllers: [EspaceEtudiantController],
  providers: [EspaceEtudiantService],
})
export class EspaceEtudiantModule {}