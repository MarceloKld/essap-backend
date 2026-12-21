import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

const booleen = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class VerifierAuditDto {
  @ApiPropertyOptional({ description: "Vérifier seulement la chaîne de cet institut (sans filtre : toutes les chaînes)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  institutId?: number;

  @ApiPropertyOptional({ description: 'true = vérifier la chaîne globale (actions sans institut)' })
  @IsOptional()
  @Transform(booleen)
  @IsBoolean()
  globale?: boolean;
}