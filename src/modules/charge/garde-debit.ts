import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { TropDeRequetesException } from './erreurs-charge.js';

/** Le limiteur par adresse existant, avec le message en français et l'en-tête Retry-After. */
@Injectable()
export class GardeDebit extends ThrottlerGuard {
  protected override async throwThrottlingException(_contexte: ExecutionContext, detail?: unknown): Promise<void> {
    const d = (detail ?? {}) as { timeToBlockExpire?: number; timeToExpire?: number };
    throw new TropDeRequetesException(Math.ceil(d.timeToBlockExpire ?? d.timeToExpire ?? 5));
  }
}