import { Module } from '@nestjs/common';
import { ComptesBancairesController } from './comptes-bancaires.controller.js';
import { ComptesBancairesService } from './comptes-bancaires.service.js';

@Module({
  controllers: [ComptesBancairesController],
  providers: [ComptesBancairesService],
})
export class ComptesBancairesModule {}