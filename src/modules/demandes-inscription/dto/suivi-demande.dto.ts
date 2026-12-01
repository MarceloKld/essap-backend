import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

export class SuiviDemandeDto {
  @ApiProperty({ example: 'D-7K3M9Q' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^D-[A-Z0-9]{6}$/, { message: 'Référence invalide.' })
  reference!: string;

  @ApiProperty({ example: '2005-04-20', description: 'AAAA-MM-JJ (deuxième facteur : sans elle, pas de suivi)' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La date de naissance doit être au format AAAA-MM-JJ.' })
  dateNaissance!: string;
}