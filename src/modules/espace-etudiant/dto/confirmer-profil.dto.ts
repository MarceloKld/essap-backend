import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class ConfirmerProfilDto {
  @ApiProperty({ description: 'true = mes informations sont correctes ; false = il y a une erreur (à préciser)' })
  @IsBoolean()
  conforme!: boolean;

  @ApiPropertyOptional({ example: 'Mon prénom est mal écrit', description: 'Obligatoire si conforme = false' })
  @ValidateIf((o: ConfirmerProfilDto) => o.conforme === false)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Décrivez ce qui est incorrect (5 caractères minimum).' })
  @MaxLength(500)
  remarque?: string;
}