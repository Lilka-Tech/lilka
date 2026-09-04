import { Module } from '@nestjs/common';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { ReviewRouterService } from './domain/services/review-router.service';
import { SilenceDetectionService } from './domain/services/silence-detection.service';
import { TimelineMapperService } from './domain/services/timeline-mapper.service';
import { VideoCompilerService } from './domain/services/video-compiler.service';
import { VideoRendererService } from './domain/services/video-renderer.service';

@Module({
  imports: [GlobalModule],
  providers: [TimelineMapperService, VideoCompilerService, VideoRendererService, ReviewRouterService, SilenceDetectionService],
  exports: [TimelineMapperService, VideoCompilerService, VideoRendererService, ReviewRouterService, SilenceDetectionService],
})
export class VideoEditingModule {}
