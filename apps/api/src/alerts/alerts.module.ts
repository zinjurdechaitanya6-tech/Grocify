import { Module } from '@nestjs/common';
import { HouseholdsModule } from '../households/households.module';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  imports: [HouseholdsModule],
  controllers: [AlertsController],
  providers: [AlertsService],
})
export class AlertsModule {}
