import { Module } from '@nestjs/common';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
// Note: the class is `AgencyModule` (singular) but the path/feature dir is `agencies/`.
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { UserProfileModule } from '@/server/lilka/user-profile/user-profile.module';
import { ListingsModule } from '@/server/marketplace/listings/listings.module';
import { SEEDERS_TOKEN, type Seeder } from './seed.types';
import { AgencySeeder } from './seeders/agency.seeder';
import { AgentSeeder } from './seeders/agent.seeder';
import { ListingSeeder } from './seeders/listing.seeder';
import { SkillSeeder } from './seeders/skill.seeder';
import { UserSeeder } from './seeders/user.seeder';

@Module({
  imports: [UserProfileModule, SkillsModule, AgentsModule, AgencyModule, ListingsModule],
  providers: [
    UserSeeder,
    SkillSeeder,
    AgentSeeder,
    AgencySeeder,
    ListingSeeder,
    {
      provide: SEEDERS_TOKEN,
      useFactory: (u: UserSeeder, s: SkillSeeder, a: AgentSeeder, g: AgencySeeder, l: ListingSeeder): Seeder[] => [u, s, a, g, l],
      inject: [UserSeeder, SkillSeeder, AgentSeeder, AgencySeeder, ListingSeeder],
    },
  ],
})
export class SeedModule {}
