import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export class FormatRecuDto {
  @ApiPropertyOptional({ enum: ['a4', '58', '80'], default: 'a4', description: 'a4 : page A4 ; 58 ou 80 : ticket thermique de 58 ou 80 mm' })
  @IsOptional()
  @IsIn(['a4', '58', '80'], { message: 'Format inconnu : a4, 58 ou 80.' })
  format?: 'a4' | '58' | '80';
}