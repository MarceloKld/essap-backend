import { createHmac, randomInt } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { egalEnTempsConstant } from '../../common/utils/securite.js';

const VALIDITE_MS = 10 * 60_000; // la question reste valable 10 minutes
const DELAI_MINIMUM_MS = 2_500; // un humain ne remplit pas un formulaire en moins de 2,5 secondes

/**
 * « Captcha léger » SANS base de données ni service externe.
 *
 * Le serveur pose une question (7 + 5) et renvoie un JETON signé avec sa clé secrète. Le jeton contient
 * l'heure d'émission et d'expiration, et la signature de la BONNE réponse. Au moment de l'envoi, le serveur
 * refait le calcul avec la réponse reçue : si la signature correspond, la réponse est bonne.
 *
 * Un jeton ne sert qu'UNE fois (mémorisé jusqu'à son expiration).
 */
@Injectable()
export class CaptchaService {
  private readonly cle: Buffer;
  private readonly utilises = new Map<string, number>(); // signature -> expiration

  constructor(config: ConfigService) {
    // Sous-clé dédiée, dérivée de la clé secrète de l'application
    this.cle = createHmac('sha256', config.getOrThrow<string>('JWT_ACCES_SECRET')).update('captcha-inscription').digest();
  }

  creer(): { question: string; jeton: string; validiteSecondes: number } {
    const a = randomInt(2, 10);
    const b = randomInt(2, 10);
    const iat = Date.now();
    const exp = iat + VALIDITE_MS;
    const signature = this.signer(a + b, iat, exp);
    const contenu = Buffer.from(JSON.stringify({ iat, exp })).toString('base64url');
    return { question: `Combien font ${a} + ${b} ?`, jeton: `${contenu}.${signature}`, validiteSecondes: VALIDITE_MS / 1000 };
  }

  /** Lève une erreur 400 si la vérification échoue. */
  verifier(jeton: string, reponse: number): void {
    const [contenu, signature] = jeton.split('.');
    let iat = 0;
    let exp = 0;
    try {
      const lu = JSON.parse(Buffer.from(contenu ?? '', 'base64url').toString('utf8')) as { iat?: unknown; exp?: unknown };
      iat = Number(lu.iat);
      exp = Number(lu.exp);
    } catch {
      throw new BadRequestException('Vérification invalide : actualisez la question.');
    }
    if (!signature || !Number.isFinite(iat) || !Number.isFinite(exp)) {
      throw new BadRequestException('Vérification invalide : actualisez la question.');
    }

    const maintenant = Date.now();
    if (maintenant > exp) throw new BadRequestException('Vérification expirée : actualisez la question.');
    if (maintenant - iat < DELAI_MINIMUM_MS) throw new BadRequestException('Vérification échouée : réessayez.');
    if (!egalEnTempsConstant(this.signer(reponse, iat, exp), signature)) {
      throw new BadRequestException('Réponse à la question incorrecte.');
    }

    // Usage unique : on oublie les jetons expirés, puis on refuse un jeton déjà utilisé.
    for (const [sig, expiration] of this.utilises) if (expiration < maintenant) this.utilises.delete(sig);
    if (this.utilises.has(signature)) throw new BadRequestException('Vérification déjà utilisée : actualisez la question.');
    this.utilises.set(signature, exp);
  }

  private signer(reponse: number, iat: number, exp: number): string {
    return createHmac('sha256', this.cle).update(`${reponse}|${iat}|${exp}`).digest('hex');
  }
}