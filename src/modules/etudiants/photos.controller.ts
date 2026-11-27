import {
  Controller, Delete, HttpCode, HttpStatus, Param, ParseUUIDPipe, Put, Req, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { FichierEnvoye } from '../../common/types/fichier-envoye.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { optionsUploadPhoto } from './photo.upload.js';
import { PhotoEtudiantService } from './photo-etudiant.service.js';

/** Photo d'un étudiant, envoyée par le PERSONNEL (au guichet, par exemple). Même chemin « etudiants » que l'autre contrôleur. */
@ApiTags('Étudiants')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('etudiants')
export class PhotosEtudiantsController {
  constructor(private readonly photos: PhotoEtudiantService) {}

  @Put(':id/photo')
  @Roles('DG', 'SGAC')
  @Throttle({ defaut: { limit: 20, ttl: 60_000 } }) // plafonne les envois vers Cloudinary
  @UseInterceptors(FileInterceptor('fichier', optionsUploadPhoto))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { fichier: { type: 'string', format: 'binary' } } } })
  @ApiOperation({ summary: "Envoyer la photo d'un étudiant (PNG/JPEG/WebP, 1 Mo max) : recadrée 480x480 et convertie en WebP" })
  definir(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() fichier: FichierEnvoye | undefined,
    @Req() req: Request,
  ) {
    return this.photos.definir(acteur.sub, institutId, id, fichier, contexteRequete(req));
  }

  @Delete(':id/photo')
  @Roles('DG', 'SGAC')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Supprimer la photo d'un étudiant" })
  supprimer(
    @UtilisateurCourant() acteur: PayloadAcces,
    @InstitutCourant() institutId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.photos.supprimer(acteur.sub, institutId, id, contexteRequete(req));
  }
}