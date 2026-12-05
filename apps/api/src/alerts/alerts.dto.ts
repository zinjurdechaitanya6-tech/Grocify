import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdateAlertPreferencesDto {
  @IsString()
  @IsNotEmpty()
  householdId!: string;

  @IsOptional()
  @IsBoolean()
  expiryAlerts?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  expiryLeadDays?: number;

  @IsOptional()
  @IsBoolean()
  restockAlerts?: boolean;
}
