import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Min } from 'class-validator';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** Matricule + date de naissance : le même contrôle que la connexion étudiant. */
export class IdentifiantsPortailDto {
  @ApiProperty({ example: 'DM260001' })
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{4,30}$/, { message: 'Matricule invalide.' })
  matricule!: string;

  @ApiProperty({ example: '2004-03-15', description: 'Format AAAA-MM-JJ' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date de naissance : format AAAA-MM-JJ.' })
  dateNaissance!: string;
}

export class ConsultationPortailDto extends IdentifiantsPortailDto {
  @ApiPropertyOptional({ description: "L'année à afficher (sinon l'année active, sinon la plus récente)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;
}

export class AnneeQueryDto {
  @ApiPropertyOptional({ description: "L'année à afficher (sinon l'année active, sinon la plus récente)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;
}

export class VerificationQueryDto {
  @ApiProperty({ example: 'Ab3_xY9kLm2QpZ7w', description: 'Le code imprimé ou encodé dans le QR du reçu (16 caractères)' })
  @Matches(/^[A-Za-z0-9_-]{16}$/, { message: 'Code invalide.' })
  c!: string;
}