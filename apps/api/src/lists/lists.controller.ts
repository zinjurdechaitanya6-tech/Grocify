import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CreateListDto, CreateListEntryDto, UpdateListEntryDto } from './lists.dto';
import { ListsService } from './lists.service';

@UseGuards(AuthGuard)
@Controller('list')
export class ListsController {
  constructor(private readonly lists: ListsService) {}

  @Get()
  listForHousehold(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.lists.listForHousehold(householdId, req.user.id);
  }

  @Post()
  createList(@Req() req: AuthenticatedRequest, @Body() dto: CreateListDto) {
    return this.lists.createList(req.user.id, dto);
  }

  @Post(':listId/entries')
  addEntry(
    @Param('listId') listId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateListEntryDto,
  ) {
    return this.lists.addEntry(listId, req.user.id, dto);
  }

  @Patch('entries/:entryId')
  updateEntry(
    @Param('entryId') entryId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateListEntryDto,
  ) {
    return this.lists.updateEntry(entryId, req.user.id, dto);
  }

  @Delete('entries/:entryId')
  removeEntry(@Param('entryId') entryId: string, @Req() req: AuthenticatedRequest) {
    return this.lists.removeEntry(entryId, req.user.id);
  }
}
