import { Module } from '@nestjs/common';
import { HouseholdsModule } from '../households/households.module';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';

@Module({
  imports: [HouseholdsModule],
  controllers: [ImportController],
  providers: [ImportService],
})
export class ImportModule {}
