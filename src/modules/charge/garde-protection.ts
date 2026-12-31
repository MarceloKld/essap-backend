import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PortailIndisponibleException, TropDeRequetesException } from './erreurs-charge.js';
import { LimiteurFenetre } from './limiteur-fenetre.js';
import { CLE_PROTEGEE } from './protegee.decorator.js';
import { ProtectionService } from './protection.service.js';

const LIMITE_PAR_MINUTE_EN_NIVEAU_LIMITE = 10;

/**
 * Le garde du mode protection : il ne regarde QUE les routes marquées @Protegee() (le portail public). Les connexions, le guichet,
 * les paiements, les corrections et les reçus officiels n'en portent pas la marque : ils ne sont jamais touchés.
 */
@Injectable()
export class GardeProtection implements CanActivate {
  private readonly limiteur = new LimiteurFenetre({ maxCles: 50_000 });

  constructor(
    private readonly reflector: Reflector,
    private readonly protection: ProtectionService,
  ) {}

  canActivate(contexte: ExecutionContext): boolean {
    const protegee = this.reflector.getAllAndOverride<boolean | undefined>(CLE_PROTEGEE, [contexte.getHandler(), contexte.getClass()]);
    if (!protegee) return true;
    const niveau = this.protection.niveauEffectif();
    if (niveau === 'NORMAL') return true;
    if (niveau === 'BLOQUE') throw new PortailIndisponibleException(120);
    // LIMITÉ : une limite par adresse plus stricte, pour l'ensemble du portail
    const requete = contexte.switchToHttp().getRequest<{ ip?: string }>();
    const r = this.limiteur.essayer(`limite:${requete.ip ?? 'inconnue'}`, LIMITE_PAR_MINUTE_EN_NIVEAU_LIMITE, 60_000);
    if (!r.autorise) throw new TropDeRequetesException(Math.ceil(r.reessayerDansMs / 1000));
    return true;
  }
}