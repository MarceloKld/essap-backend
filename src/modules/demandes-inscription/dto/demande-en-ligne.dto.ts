import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { IdentiteEtudiantDto } from '../../etudiants/dto/identite-etudiant.dto.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/**
 * Le formulaire PUBLIC : les sections 1 à 3 de la fiche papier. Le téléphone est obligatoire (contrôlé dans le service).
 * Aucune pièce jointe, aucune photo : la demande doit rester la plus simple possible.
 */
export class DemandeEnLigneDto extends IdentiteEtudiantDto {
  @ApiProperty({ example: 'L1', description: 'Classe visée (voir GET /public/inscription/:codeInstitut)' })
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/, { message: 'Code de classe invalide.' })
  classeCode!: string;

  @ApiPropertyOptional({ example: 'AP', description: 'Obligatoire seulement si plusieurs filières ont une classe du même code' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Code de filière invalide.' })
  filiereCode?: string;

  @ApiPropertyOptional({ enum: ['INSCRIPTION', 'REINSCRIPTION'], default: 'INSCRIPTION' })
  @IsOptional()
  @IsIn(['INSCRIPTION', 'REINSCRIPTION'])
  typeDemande?: 'INSCRIPTION' | 'REINSCRIPTION';

  @ApiPropertyOptional({ description: 'Réinscription : votre matricule actuel' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{5,30}$/, { message: 'Matricule invalide.' })
  matriculeActuel?: string;

  @ApiProperty({ description: 'Jeton reçu avec la question (GET .../captcha)' })
  @IsString()
  @MaxLength(300)
  captchaJeton!: string;

  @ApiProperty({ example: 12, description: 'Réponse à la question' })
  @Type(() => Number)
  @IsInt()
  captchaReponse!: number;

  @ApiPropertyOptional({ description: 'CHAMP PIÈGE, caché dans le formulaire : une personne ne le remplit jamais' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  siteWeb?: string;
}