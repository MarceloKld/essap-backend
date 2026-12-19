import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator.js';
import { PublicInstitutsService } from './public-instituts.service.js';

/**
 * Route PUBLIQUE (aucune connexion) : les instituts parmi lesquels un visiteur peut choisir.
 * Ensuite, toutes les routes publiques désignent l'institut par son code : /public/inscription/:codeInstitut.
 */
@ApiTags('Public - instituts')
@Controller('public/instituts')
export class PublicInstitutsController {
  constructor(private readonly instituts: PublicInstitutsService) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'Les instituts qui accueillent des inscriptions : code, nom, sigle, logo, adresse, téléphones (informations publiques seulement)' })
  lister() {
    return this.instituts.lister();
  }
}