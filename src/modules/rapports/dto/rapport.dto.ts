import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

export class JournalierDto {
  @ApiPropertyOptional({ example: '2026-12-09', description: "Le jour (par défaut : aujourd'hui, heure de Kinshasa)" })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format AAAA-MM-JJ.' })
  date?: string;
}

export class MensuelDto {
  @ApiProperty({ example: '2026-12', description: 'Le mois, au format AAAA-MM' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Format AAAA-MM (par exemple 2026-12).' })
  mois!: string;
}

/** Une année scolaire OU une année civile. Sans rien : l'année scolaire active. */
export class AnnuelDto {
  @ApiPropertyOptional({ example: 2026, description: 'Année civile (du 1er janvier au 31 décembre)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  annee?: number;

  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeScolaireId?: number;
}