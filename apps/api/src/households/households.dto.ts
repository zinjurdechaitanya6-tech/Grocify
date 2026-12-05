import { HouseholdRole } from '@prisma/client';
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateHouseholdDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  timezone?: string;
}

export class AddMemberDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsEnum(HouseholdRole)
  role?: HouseholdRole;
}

export class UpdateMemberRoleDto {
  @IsEnum(HouseholdRole)
  role!: HouseholdRole;
}
