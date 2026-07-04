import { Injectable } from '@nestjs/common';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { BrowserService } from './browser.service';

const importProfileInputSchema = z.object({
  browser: z.string(),
  profilePath: z.string(),
  options: z.object({
    cookies: z.boolean(),
    bookmarks: z.boolean(),
    history: z.boolean(),
  }),
});

const commandOutputSchema = z.object({
  id: z.string(),
  type: z.string(),
  payload: z.object({
    url: z.string().optional(),
    selector: z.string().optional(),
    text: z.string().optional(),
    direction: z.string().optional(),
    tabId: z.string().optional(),
    html: z.string().optional(),
    title: z.string().optional(),
  }),
});

const reportCommandResultInputSchema = z.object({
  commandId: z.string(),
  success: z.boolean(),
  data: z.any().optional(),
  error: z.string().optional(),
});

@Injectable()
@Router()
export class BrowserRouter {
  constructor(private readonly browserService: BrowserService) {}

  @Query({
    output: z.array(
      z.object({
        browser: z.string(),
        name: z.string(),
        profilePath: z.string(),
      }),
    ),
  })
  async detectProfiles() {
    return this.browserService.detectProfiles();
  }

  @Mutation({
    input: importProfileInputSchema,
    output: z.object({
      cookies: z.array(
        z.object({
          domain: z.string(),
          name: z.string(),
          value: z.string(),
          path: z.string(),
          secure: z.boolean(),
          httpOnly: z.boolean(),
          expirationDate: z.number().optional(),
        }),
      ),
      bookmarks: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          folder: z.string().optional(),
        }),
      ),
      history: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          visitCount: z.number(),
          lastVisitTime: z.number(),
        }),
      ),
    }),
  })
  async importProfile(@Input() input: z.infer<typeof importProfileInputSchema>) {
    return this.browserService.importProfile(input.browser, input.profilePath, input.options);
  }

  @Mutation({
    input: reportCommandResultInputSchema,
    output: z.object({ success: z.boolean() }),
  })
  async reportCommandResult(@Input() input: z.infer<typeof reportCommandResultInputSchema>) {
    this.browserService.reportCommandResult(input.commandId, input.success, input.data, input.error);
    return { success: true };
  }

  @Query({
    output: z.object({
      hasSubscriber: z.boolean(),
      queuedCommandCount: z.number(),
      pendingCommandCount: z.number(),
    }),
  })
  getExecutorStatus() {
    return this.browserService.getExecutorStatus();
  }

  @Subscription({
    output: commandOutputSchema,
  })
  async *subscribeCommands(@Options() options: ProcedureOptions) {
    yield* this.browserService.subscribeCommands(options.signal);
  }
}
