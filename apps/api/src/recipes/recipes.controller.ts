import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AddMissingIngredientsDto, CreateRecipeDto } from './recipes.dto';
import { RecipesService } from './recipes.service';

@UseGuards(AuthGuard)
@Controller('recipes')
export class RecipesController {
  constructor(private readonly recipes: RecipesService) {}

  @Get()
  list(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.recipes.listForHousehold(householdId, req.user.id);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateRecipeDto) {
    return this.recipes.create(req.user.id, dto);
  }

  @Post(':id/add-missing')
  addMissing(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: AddMissingIngredientsDto,
  ) {
    return this.recipes.addMissingToList(id, req.user.id, dto);
  }
}
