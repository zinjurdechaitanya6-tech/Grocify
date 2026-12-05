import { Global, Module } from '@nestjs/common';
import { HouseholdsModule } from '../households/households.module';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

@Global()
@Module({
  imports: [HouseholdsModule],
  controllers: [JobsController],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
