import { Controller, ForbiddenException, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { AnneeQueryDto } from './dto/portail.dto.js';
import { PortailService, type Identite } from './portail.service.js';

/** ESPACE ÉTUDIANT CONNECTÉ : les mêmes données que le portail public, avec le jeton de la connexion étudiant. */
@ApiTags('Espace étudiant - finances')
@ApiBearerAuth()
@Roles('ETUDIANT')
@Controller('etudiant')
export class PortailEtudiantController {
  constructor(private readonly portail: PortailService) {}

  private identite(u: PayloadAcces): Identite {
    if (u.type !== 'ETUDIANT' || u.institutId === null) throw new ForbiddenException('Réservé aux étudiants.');
    return { etudiantId: u.sub, institutId: u.institutId };
  }

  @Get('finances')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Ma situation financière : frais, tranches, paiements, échéances, dettes antérieures (année choisie)' })
  finances(@UtilisateurCourant() u: PayloadAcces, @Query() q: AnneeQueryDto) {
    return this.portail.situation(this.identite(u), q.anneeId);
  }

  @Get('recus/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Mon reçu numérique (données à afficher en HTML)' })
  recu(@UtilisateurCourant() u: PayloadAcces, @Param('id', ParseUUIDPipe) id: string) {
    return this.portail.recu(this.identite(u), id);
  }
}