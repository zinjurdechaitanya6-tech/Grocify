import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateInventoryItemDto {
  @IsString()
  @IsNotEmpty()
  householdId!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  threshold?: number;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsDateString()
  expiry?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  storeId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  aisleId?: string;
}

export class UpdateInventoryItemDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  category?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber()
  @Min(0)
  quantity?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  unit?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber()
  @Min(0)
  threshold?: number;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsDateString()
  expiry?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  storeId?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  aisleId?: string | null;
}

export class CreateInventoryLotDto {
  @IsNumber()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  unit?: string;

  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsDateString()
  expiry?: string | null;
}

export class ConsumeInventoryLotDto {
  @IsNumber()
  @IsPositive()
  quantity!: number;
}
