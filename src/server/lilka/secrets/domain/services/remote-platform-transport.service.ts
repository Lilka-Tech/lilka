import { Injectable } from '@nestjs/common';
import {
  platformRequest,
  platformRpcError,
  RemotePlatformError,
  RemotePlatformSessionService,
  type RemoteSessionSnapshot,
} from './remote-platform-session.service';
@Injectable()
export class RemotePlatformTransport {
  constructor(private readonly sessions: RemotePlatformSessionService) {}
  async request(
    snapshot: RemoteSessionSnapshot,
    input: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown; headers?: Record<string, string> },
  ): Promise<any> {
    await this.sessions.assertCurrent(snapshot);
    const result = await platformRequest(snapshot, input);
    await this.sessions.assertCurrent(snapshot);
    if (input.path.startsWith('/trpc/')) {
      if (result?.error) throw platformRpcError(result.error, result.error.json?.data?.httpStatus ?? result.error.data?.httpStatus ?? 403);
      if (!result || typeof result !== 'object' || !result.result || !Object.hasOwn(result.result, 'data')) throw new RemotePlatformError(502, true);
      const data = result.result.data;
      return data && Object.hasOwn(data, 'json') ? data.json : data;
    }
    return result;
  }
  async rpc(snapshot: RemoteSessionSnapshot, procedure: string, input?: Record<string, unknown>, mutation = false): Promise<any> {
    return this.request(snapshot, {
      method: mutation ? 'POST' : 'GET',
      path: `/trpc/${procedure}${!mutation && input ? `?input=${encodeURIComponent(JSON.stringify(input))}` : ''}`,
      ...(mutation ? { body: input ?? null } : {}),
    });
  }
}
