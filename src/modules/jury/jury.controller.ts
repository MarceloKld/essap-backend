import { Body, Controller, Get, Header, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InstitutCourant } from '../../common/decorators/institut-courant.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UtilisateurCourant } from '../../common/decorators/utilisateur-courant.decorator.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { AffichageJuryDto, ListeJuryDto, ParametresJuryDto, StatistiquesJuryDto } from './dto/jury.dto.js';
import { JuryService } from './jury.service.js';

/**
 * AIDE AUX JURYS : SGAC, DG et Super Admin. Le DG règle les seuils. L'Administrateur du Budget n'y a PAS accès.
 * Ce module prépare des listes : il ne gère NI notes NI décisions (réservés au futur module de délibération).
 */
@ApiTags('Aide aux jurys')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Institut-Id', required: false, description: 'Obligatoire pour un DG (plusieurs instituts) et le Super Admin.' })
@Controller('jury')
export class JuryController {
  constructor(private readonly jury: JuryService) {}

  @Get('parametres')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Les seuils de l’institut (50, 80, 90, 100 par défaut)' })
  parametres(@InstitutCourant() institutId: number) {
    return this.jury.parametres(institutId);
  }

  @Put('parametres')
  @Roles('DG')
  @ApiOperation({ summary: 'Modifier les seuils (entiers de 1 à 100, strictement croissants : bas < moyen < haut < ordre)' })
  modifierSeuils(@UtilisateurCourant() acteur: PayloadAcces, @InstitutCourant() institutId: number, @Body() dto: ParametresJuryDto, @Req() req: Request) {
    return this.jury.modifierSeuils(acteur, institutId, dto, contexteRequete(req));
  }

  @Get('liste')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'La liste d’une classe pour une année : filtres de statut, fourchette, sexe, dette ancienne, date de référence ; totaux et statistiques' })
  liste(@InstitutCourant() institutId: number, @Query() q: ListeJuryDto) {
    return this.jury.liste(institutId, q);
  }

  @Get('statistiques')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'Statistiques par classe (effectifs et pourcentages par statut, taux global) pour une année' })
  statistiques(@InstitutCourant() institutId: number, @Query() q: StatistiquesJuryDto) {
    return this.jury.statistiques(institutId, q);
  }

  @Get('affichage')
  @Header('Cache-Control', 'no-store')
  @Roles('DG', 'SGAC')
  @ApiOperation({ summary: 'La liste « en ordre / non en ordre » à afficher : matricule et nom seulement, AUCUN montant' })
  affichage(@InstitutCourant() institutId: number, @Query() q: AffichageJuryDto) {
    return this.jury.affichage(institutId, q);
  }
}