import { Controller, ForbiddenException, Get, Header, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { etagDe } from '../charge/etag.js';
import { AnneeQueryDto } from './dto/portail.dto.js';
import { PhotoObligatoireService } from './photo-obligatoire.service.js';
import { PortailService, type Identite } from './portail.service.js';
import { Protegee } from '../charge/protegee.decorator.js';

/**
 * ESPACE ÉTUDIANT CONNECTÉ : les mêmes données que le portail public, avec le jeton de la connexion étudiant ET une photo de profil.
 * « private, no-cache » : le navigateur garde une copie mais la REVALIDE à chaque fois (ETag) : 304 sans corps si rien n'a changé.
 */
@ApiTags('Espace étudiant - finances')
@ApiBearerAuth()
@Roles('ETUDIANT')
@Protegee()
@Controller('etudiant')
export class PortailEtudiantController {
  constructor(
    private readonly portail: PortailService,
    private readonly photo: PhotoObligatoireService,
  ) {}

  private identite(u: PayloadAcces): Identite {
    if (u.type !== 'ETUDIANT' || u.institutId === null) throw new ForbiddenException('Réservé aux étudiants.');
    return { etudiantId: u.sub, institutId: u.institutId };
  }

  @Get('finances')
  @Header('Cache-Control', 'private, no-cache')
  @ApiOperation({ summary: 'Ma situation financière (année choisie). 403 PHOTO_REQUISE tant que ma photo de profil manque.' })
  async finances(@UtilisateurCourant() u: PayloadAcces, @Query() q: AnneeQueryDto, @Res({ passthrough: true }) res: Response) {
    const identite = this.identite(u);
    await this.photo.exiger(identite.etudiantId);
    const donnees = await this.portail.situation(identite, q.anneeId);
    res.setHeader('ETag', etagDe(JSON.stringify(donnees)));
    return donnees;
  }

  @Get('recus/:id')
  @Header('Cache-Control', 'private, no-cache')
  @ApiOperation({ summary: 'Mon reçu numérique (données à afficher en HTML, avec le logo et ma photo). 403 PHOTO_REQUISE sans photo.' })
  async recu(@UtilisateurCourant() u: PayloadAcces, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const identite = this.identite(u);
    await this.photo.exiger(identite.etudiantId);
    const donnees = await this.portail.recu(identite, id);
    res.setHeader('ETag', etagDe(JSON.stringify(donnees)));
    return donnees;
  }
}