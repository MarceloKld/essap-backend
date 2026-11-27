import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put, Req, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { FichierEnvoye } from '../../common/types/fichier-envoye.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { optionsUploadPhoto } from '../etudiants/photo.upload.js';
import { ConfirmerProfilDto } from './dto/confirmer-profil.dto.js';
import { EspaceEtudiantService } from './espace-etudiant.service.js';

/** Routes de l'ÉTUDIANT connecté, sur son propre profil. */
@ApiTags('Espace étudiant')
@ApiBearerAuth()
@Roles('ETUDIANT')
@Controller('etudiant')
export class EspaceEtudiantController {
  constructor(private readonly espace: EspaceEtudiantService) {}

  @Get('profil')
  @ApiOperation({ summary: 'Mon profil : informations, photo, indicateurs de première connexion' })
  profil(@UtilisateurCourant() utilisateur: PayloadAcces) {
    return this.espace.profil(utilisateur);
  }

  @Put('profil/photo')
  @Throttle({ defaut: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('fichier', optionsUploadPhoto))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { fichier: { type: 'string', format: 'binary' } } } })
  @ApiOperation({ summary: 'Envoyer ou remplacer ma photo (déjà compressée côté navigateur, 1 Mo max)' })
  definirPhoto(@UtilisateurCourant() utilisateur: PayloadAcces, @UploadedFile() fichier: FichierEnvoye | undefined, @Req() req: Request) {
    return this.espace.definirPhoto(utilisateur, fichier, contexteRequete(req));
  }

  @Delete('profil/photo')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer ma photo' })
  supprimerPhoto(@UtilisateurCourant() utilisateur: PayloadAcces, @Req() req: Request) {
    return this.espace.supprimerPhoto(utilisateur, contexteRequete(req));
  }

  @Post('profil/confirmer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirmer mes informations, ou signaler une erreur' })
  confirmer(@UtilisateurCourant() utilisateur: PayloadAcces, @Body() dto: ConfirmerProfilDto, @Req() req: Request) {
    return this.espace.confirmer(utilisateur, dto, contexteRequete(req));
  }
}