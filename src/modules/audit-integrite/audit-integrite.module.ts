import { Module } from '@nestjs/common';
import { AuditIntegriteController } from './audit-integrite.controller.js';
import { AuditIntegriteService } from './audit-integrite.service.js';

@Module({
  controllers: [AuditIntegriteController],
  providers: [AuditIntegriteService],
})
export class AuditIntegriteModule {}