declare module 'stripe' {
  export default class Stripe {
    constructor(secretKey: string);
    checkout: {
      sessions: {
        create(input: Record<string, unknown>): Promise<{ url?: string | null }>;
      };
    };
    subscriptions: {
      update(id: string, input: Record<string, unknown>): Promise<unknown>;
    };
    webhooks: {
      constructEvent(payload: string | Buffer, signature: string, secret: string): unknown;
    };
  }
}

declare module '@fastify/raw-body' {
  import type { FastifyPluginCallback } from 'fastify';
  const plugin: FastifyPluginCallback<{
    field?: string;
    global?: boolean;
    routes?: string[];
    runFirst?: boolean;
  }>;
  export default plugin;
}
