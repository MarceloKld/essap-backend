import { Body, Controller, Get, Header, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { contexteRequete } from '../../common/utils/contexte-requete.js';
import { CaptchaService } from './captcha.service.js';
import { DemandeEnLigneDto } from './dto/demande-en-ligne.dto.js';
import { SuiviDemandeDto } from './dto/suivi-demande.dto.js';
import { InscriptionPubliqueService } from './inscription-publique.service.js';

/**
 * Routes PUBLIQUES (sans connexion) : le candidat n'a pas de compte. Chaque route est protégée par
 * la limitation de débit, et l'envoi par la petite question, le champ piège et les limites du service.
 */
@ApiTags('Inscription en ligne (public)')
@Public()
@Controller('public/inscription')
export class InscriptionPubliqueController {
  constructor(
    private readonly inscription: InscriptionPubliqueService,
    private readonly captcha: CaptchaService,
  ) {}

  @Get(':codeInstitut')
  @ApiOperation({ summary: "Le formulaire : établissement, année en cours, filières et classes" })
  infos(@Param('codeInstitut') codeInstitut: string) {
    return this.inscription.infos(codeInstitut);
  }

  @Get(':codeInstitut/captcha')
  @Throttle({ defaut: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Une petite question (7 + 5) et son jeton signé, valable 10 minutes, à usage unique' })
  question() {
    return this.captcha.creer();
  }

  @Post(':codeInstitut')
  @Throttle({ defaut: { limit: 15, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: "Envoyer une demande d'inscription (statut EN_ATTENTE, à finaliser au guichet)" })
  soumettre(@Param('codeInstitut') codeInstitut: string, @Body() dto: DemandeEnLigneDto, @Req() req: Request) {
    return this.inscription.soumettre(codeInstitut, dto, contexteRequete(req));
  }

  @Get(':codeInstitut/suivi')
  @Throttle({ defaut: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Suivre sa demande (référence + date de naissance)' })
  suivi(@Param('codeInstitut') codeInstitut: string, @Query() q: SuiviDemandeDto) {
    return this.inscription.suivre(codeInstitut, q.reference, q.dateNaissance);
  }
}