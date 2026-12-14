import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { GrowthHubSupport } from './growth-hub-support';
import { SupportController } from './support.controller';

@Module({
  imports: [PrismaModule],
  controllers: [SupportController],
  providers: [{ provide: GrowthHubSupport, useFactory: () => new GrowthHubSupport() }],
})
export class SupportModule {}
