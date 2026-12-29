import { Controller, ForbiddenException, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { AnneeQueryDto } from './dto/portail.dto.js';
import { PhotoObligatoireService } from './photo-obligatoire.service.js';
import { PortailService, type Identite } from './portail.service.js';

/** ESPACE ÉTUDIANT CONNECTÉ : les mêmes données que le portail public, avec le jeton de la connexion étudiant ET une photo de profil. */
@ApiTags('Espace étudiant - finances')
@ApiBearerAuth()
@Roles('ETUDIANT')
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
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Ma situation financière (année choisie). 403 PHOTO_REQUISE tant que ma photo de profil manque.' })
  async finances(@UtilisateurCourant() u: PayloadAcces, @Query() q: AnneeQueryDto) {
    const identite = this.identite(u);
    await this.photo.exiger(identite.etudiantId);
    return this.portail.situation(identite, q.anneeId);
  }

  @Get('recus/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Mon reçu numérique (données à afficher en HTML, avec le logo et ma photo). 403 PHOTO_REQUISE sans photo.' })
  async recu(@UtilisateurCourant() u: PayloadAcces, @Param('id', ParseUUIDPipe) id: string) {
    const identite = this.identite(u);
    await this.photo.exiger(identite.etudiantId);
    return this.portail.recu(identite, id);
  }
}