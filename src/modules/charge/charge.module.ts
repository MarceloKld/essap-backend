import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ChargeService } from './charge.service.js';
import { FiltreTropDeRequetes } from './filtre-trop-de-requetes.js';

@Global() // disponible partout, sans réimporter le module
@Module({
  providers: [ChargeService, { provide: APP_FILTER, useClass: FiltreTropDeRequetes }],
  exports: [ChargeService],
})
export class ChargeModule {}