import { Module } from '@nestjs/common';
import { DepensesController } from './depenses.controller.js';
import { DepensesService } from './depenses.service.js';

@Module({
  controllers: [DepensesController],
  providers: [DepensesService],
})
export class DepensesModule {}