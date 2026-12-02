import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsPositive, Max, Min } from 'class-validator';

export class CreerTauxDto {
  @ApiProperty({ example: 2850, description: 'Nombre de francs (FC) pour 1 dollar (USD) : 6 décimales au maximum' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 }, { message: 'Le taux doit être un nombre avec 6 décimales au maximum.' })
  @IsPositive({ message: 'Le taux doit être supérieur à zéro.' })
  @Max(1_000_000, { message: 'Taux trop élevé.' })
  taux!: number;

  @ApiPropertyOptional({ example: '2026-12-01T00:00:00Z', description: 'Début de validité (par défaut : maintenant). Au plus 7 jours dans le futur.' })
  @IsOptional()
  @IsDateString()
  valideDepuis?: string;

  @ApiPropertyOptional({ description: "true = confirmer un taux qui s'écarte de plus de 50 % du taux actuel" })
  @IsOptional()
  @IsBoolean()
  confirmer?: boolean;
}

export class ConvertirDto {
  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999_999)
  montant!: number;

  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  de!: 'USD' | 'FC';

  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  vers!: 'USD' | 'FC';

  @ApiPropertyOptional({ example: '2026-09-15', description: 'Date de la conversion (par défaut : maintenant) : on utilise le taux valable ce jour-là' })
  @IsOptional()
  @IsDateString()
  le?: string;
}