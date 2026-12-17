import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Le journal des exports : pagination héritée, plus trois filtres. */
export class ListerExportsDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['xlsx', 'docx', 'pdf'] })
  @IsOptional()
  @IsIn(['xlsx', 'docx', 'pdf'])
  format?: 'xlsx' | 'docx' | 'pdf';

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Exports faits à partir de ce jour (heure de Kinshasa)' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: "Exports faits jusqu'à ce jour inclus (heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;
}