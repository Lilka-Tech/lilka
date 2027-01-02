import { Injectable } from '@nestjs/common';

export interface RegisteredProjectPermissionsSeeder {
  seedForProject(projectId: string): Promise<void>;
}

@Injectable()
export class ProjectPermissionsSeederRegistry implements RegisteredProjectPermissionsSeeder {
  private delegate: RegisteredProjectPermissionsSeeder | null = null;

  register(seeder: RegisteredProjectPermissionsSeeder): void {
    this.delegate = seeder;
  }

  async seedForProject(projectId: string): Promise<void> {
    if (!this.delegate) return;
    await this.delegate.seedForProject(projectId);
  }
}
