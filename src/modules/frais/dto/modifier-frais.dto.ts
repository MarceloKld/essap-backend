import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsPositive, IsString, Max, MaxLength, MinLength } from 'class-validator';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** La catégorie, la devise, l'année et la portée ne changent jamais : on supprime le frais (désactivation) et on en crée un autre. */
export class ModifierFraisDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  libelle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ description: 'Impossible dès qu’un paiement existe, ou si un plan de tranches est défini (supprimez-le d’abord).' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(99_999_999_999)
  montantTotal?: number;

  @ApiPropertyOptional({ description: 'false = désactiver (le frais n’est plus proposé, mais l’historique est conservé)' })
  @IsOptional()
  @IsBoolean()
  actif?: boolean;
}