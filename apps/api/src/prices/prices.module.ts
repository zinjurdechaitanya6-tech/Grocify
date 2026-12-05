import { Module } from '@nestjs/common';
import { HouseholdsModule } from '../households/households.module';
import { PricesController } from './prices.controller';
import { PricesService } from './prices.service';

@Module({
  imports: [HouseholdsModule],
  controllers: [PricesController],
  providers: [PricesService],
})
export class PricesModule {}
