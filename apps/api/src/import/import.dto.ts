import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateReceiptImportDto {
  @IsString()
  @IsNotEmpty()
  householdId!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  storeId?: string;

  @IsString()
  @IsNotEmpty()
  rawText!: string;
}

export class CreateReceiptImageDto {
  @IsString()
  @IsNotEmpty()
  householdId!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  storeId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  filename!: string;

  @IsString()
  @IsIn(['image/png', 'image/jpeg', 'image/webp', 'text/plain'])
  contentType!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(7_000_000)
  imageBase64!: string;
}

export class ReviewReceiptLineDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  parsedName?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  quantity?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  unit?: string;

  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(0)
  priceCents?: number | null;

  @IsOptional()
  @IsIn(['PENDING', 'SKIPPED'])
  status?: 'PENDING' | 'SKIPPED';
}

export class ApplyReceiptImportDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  lineIds?: string[];
}
