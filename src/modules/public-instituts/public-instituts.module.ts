import { Module } from '@nestjs/common';
import { PublicInstitutsController } from './public-instituts.controller.js';
import { PublicInstitutsService } from './public-instituts.service.js';

@Module({
  controllers: [PublicInstitutsController],
  providers: [PublicInstitutsService],
})
export class PublicInstitutsModule {}