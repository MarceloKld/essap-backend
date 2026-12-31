import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { NIVEAUX, type NiveauProtection } from '../calculs-protection.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class DefinirProtectionDto {
  @ApiProperty({ enum: NIVEAUX, description: 'NORMAL remet le mode automatique ; LIMITE ou BLOQUE forcent le niveau' })
  @IsIn(NIVEAUX)
  niveau!: NiveauProtection;

  @ApiProperty({ example: 'Pic de connexions des résultats' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(5, { message: 'La raison doit faire au moins 5 caractères.' })
  @MaxLength(200)
  raison!: string;

  @ApiPropertyOptional({ example: 120, description: 'Durée du mode forcé, en minutes (2 heures par défaut, 24 heures au plus)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1440)
  dureeMinutes?: number;
}