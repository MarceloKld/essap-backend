import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ChargeService } from './charge.service.js';
import { FiltreTropDeRequetes } from './filtre-trop-de-requetes.js';
import { GardeProtection } from './garde-protection.js';
import { MesureMiddleware } from './mesure.middleware.js';
import { MetriquesService } from './metriques.service.js';
import { ProtectionController } from './protection.controller.js';
import { ProtectionService } from './protection.service.js';
import { SurveillanceController } from './surveillance.controller.js';
import { SurveillanceService } from './surveillance.service.js';

@Global() // disponible partout, sans réimporter le module
@Module({
  controllers: [ProtectionController, SurveillanceController],
  providers: [
    ChargeService, MetriquesService, ProtectionService, SurveillanceService,
    { provide: APP_FILTER, useClass: FiltreTropDeRequetes },
    { provide: APP_GUARD, useClass: GardeProtection },
  ],
  exports: [ChargeService, ProtectionService, MetriquesService],
})
export class ChargeModule implements NestModule {
  configure(consommateur: MiddlewareConsumer): void {
    consommateur.apply(MesureMiddleware).forRoutes('*splat'); // toutes les routes
  }
}