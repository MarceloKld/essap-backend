import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreerCategorieDto {
  @ApiProperty({ example: 'BIBLIOTHEQUE' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9_-]{2,30}$/, { message: 'Code invalide (2 à 30 caractères : A-Z, 0-9, _ ou tiret).' })
  code!: string;

  @ApiProperty({ example: 'Frais de bibliothèque' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  libelle!: string;

  @ApiProperty({ enum: ['ACADEMIQUE', 'ANNEXE'], description: 'ACADEMIQUE : compte comme dette sur le reçu. ANNEXE : non.' })
  @IsIn(['ACADEMIQUE', 'ANNEXE'])
  nature!: 'ACADEMIQUE' | 'ANNEXE';
}