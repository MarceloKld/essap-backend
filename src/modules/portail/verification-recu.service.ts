import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { egalEnTempsConstant } from '../../common/utils/securite.js';

/**
 * LE CODE DE VÉRIFICATION D'UN REÇU : une signature secrète de son numéro (16 caractères). Sans le secret du serveur, on ne peut ni
 * deviner le code d'un reçu ni fabriquer celui d'un faux : voilà pourquoi la page publique de vérification ne permet pas de
 * « parcourir » les reçus. Le code n'est jamais stocké : il se recalcule.
 */
@Injectable()
export class VerificationRecuService {
  private readonly cle: Buffer;

  constructor(config: ConfigService) {
    // Une clé dédiée, dérivée du secret du serveur : changer d'usage ne change pas le secret d'origine
    this.cle = createHmac('sha256', config.getOrThrow<string>('JWT_ACCES_SECRET')).update('verification-recu').digest();
  }

  coder(numero: string): string {
    return createHmac('sha256', this.cle).update(numero).digest('base64url').slice(0, 16);
  }

  verifier(numero: string, code: string): boolean {
    return code.length === 16 && egalEnTempsConstant(this.coder(numero), code);
  }
}