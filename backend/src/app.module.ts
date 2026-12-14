import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { MailModule } from './mail/mail.module';
import { PushModule } from './push/push.module';
import { PrivacyModule } from './privacy/privacy.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { AssessmentModule } from './assessment/assessment.module';
import { PadelModule } from './padel/padel.module';
import { VideoAnalysisModule } from './video-analysis/video-analysis.module';
import { SwingSessionsModule } from './swing-sessions/swing-sessions.module';
import { HomeModule } from './home/home.module';
import { SupportModule } from './support/support.module';
import { ConnectionsModule } from './connections/connections.module';
import { SafetyModule } from './safety/safety.module';
import { MessagingModule } from './messaging/messaging.module';
import { PlayersModule } from './players/players.module';
import { MatchesModule } from './matches/matches.module';
import { CompetitionsModule } from './competitions/competitions.module';
import { CourtsModule } from './courts/courts.module';
import { BookingsModule } from './bookings/bookings.module';
import { ClubsModule } from './clubs/clubs.module';
import { CommunitiesModule } from './communities/communities.module';
import { ClubAdminModule } from './club-admin/club-admin.module';
import { ClubOnboardingModule } from './club-onboarding/club-onboarding.module';
import { PlatformAdminModule } from './platform-admin/platform-admin.module';
import { CompetitionHooksModule } from './competition-hooks.module';
import { ScheduleModule } from '@nestjs/schedule';
import { ClubFeedModule } from './club-feed/club-feed.module';
import { CoachesModule } from './coaches/coaches.module';
import { LearningModule } from './learning/learning.module';
import { NewsModule } from './news/news.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentsModule } from './payments/payments.module';
import { AchievementsModule } from './achievements/achievements.module';
import { GlobalSearchModule } from './global-search/global-search.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { TennisFactsModule } from './tennis-facts/tennis-facts.module';
import { MetricsModule } from './metrics/metrics.module';
import { validateEnvironment } from './config/environment';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    // Rate limiting (starter docs Phase 18 / PRD security NFR). Defaults are
    // production values; NODE_ENV=test relaxes them so the e2e suites' many
    // rapid auth round trips are never throttled by design.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            ttl: Number(config.get('THROTTLE_TTL_MS') ?? 60_000),
            // Under Jest (NODE_ENV=test) effectively unlimited, so the e2e
            // suites' rapid auth round trips never flake on the limiter.
            limit:
              process.env.NODE_ENV === 'test'
                ? 10_000
                : Number(config.get('THROTTLE_LIMIT') ?? 300),
          },
        ],
      }),
    }),
    PrismaModule,
    MailModule,
    PushModule,
    PrivacyModule,
    CompetitionHooksModule,
    ScheduleModule.forRoot(),
    AuthModule,
    UsersModule,
    AssessmentModule,
    PadelModule,
    VideoAnalysisModule,
    SwingSessionsModule,
    HomeModule,
    SupportModule,
    PlayersModule,
    ConnectionsModule,
    SafetyModule,
    MessagingModule,
    MatchesModule,
    CompetitionsModule,
    CourtsModule,
    BookingsModule,
    ClubsModule,
    CommunitiesModule,
    ClubAdminModule,
    ClubOnboardingModule,
    PlatformAdminModule,
    ClubFeedModule,
    CoachesModule,
    LearningModule,
    NewsModule,
    NotificationsModule,
    PaymentsModule,
    AchievementsModule,
    GlobalSearchModule,
    WaitlistModule,
    TennisFactsModule,
    MetricsModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
