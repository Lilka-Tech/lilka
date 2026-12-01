/**  Per real getWSConnectionHandler client, not a fake WebSocket. */
import type WebSocket from 'ws';
import { reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { reserveTransportConnection, reserveTransportPacket } from './transport-budget-state';
import { associatePayload, jsonEncodingAllowance, payloadOwnedBy, TransportOwner, takePayloadOwner, transportStage } from './transport-owner';

export const WS_SESSION = Symbol('Lilka bounded websocket session');
type SendOptions = { mask?: boolean; binary?: boolean; compress?: boolean; fin?: boolean };
type SendData = Parameters<WebSocket['send']>[0];
type SendCallback = (error?: Error) => void;
type Packet = { encoded: string; release: () => void; source: Set<TransportOwner> };

export class BoundedWsSession {
  closed = false;
  private resolveSettlement!: () => void;
  private rejectSettlement!: (error: Error) => void;
  private cleanupFailure: Error | undefined;
  readonly settled = new Promise<void>((resolve, reject) => {
    this.resolveSettlement = resolve;
    this.rejectSettlement = reject;
  });
  private readonly held = new Set<Packet>();
  private readonly primitiveOwners = new Map<unknown, TransportOwner[]>();
  private readonly owners = new Set<TransportOwner>();
  private nextPacket: Packet | undefined;
  private readonly releaseBase: () => void;
  private readonly releaseConnection: () => void;
  private baseReleased = false;
  constructor(private readonly client: WebSocket) {
    // Observe rejection immediately; shutdown remains responsible for reporting it.
    void this.settled.catch(() => {});
    this.releaseConnection = reserveTransportConnection();
    try {
      this.releaseBase = reserveStreamBytes(transportStage, 4096);
    } catch (error) {
      this.releaseConnection();
      throw error;
    }
    const original = client.send.bind(client);
    const session = this;
    function send(data: SendData, callback?: SendCallback): void;
    function send(data: SendData, options: SendOptions, callback?: SendCallback): void;
    function send(data: SendData, options?: SendOptions | SendCallback, callback?: SendCallback): void {
      const cb = typeof options === 'function' ? options : callback;
      let packet = session.nextPacket;
      session.nextPacket = undefined;
      if (session.closed) {
        if (packet) session.settle(packet);
        cb?.(new Error('TRANSPORT_CLOSED'));
        return;
      }
      // Encoded tRPC messages must match the immediately preceding encoder call.
      // Only the installed keepalive's fixed PING/PONG bypasses encoder.
      if ((!packet || packet.encoded !== data) && data !== 'PING' && data !== 'PONG') {
        if (packet) session.settle(packet);
        session.fail();
        cb?.(new Error('UNOWNED_WS_PAYLOAD'));
        return;
      }
      if (!packet && typeof data === 'string' && (data === 'PING' || data === 'PONG')) {
        let release: (() => void) | undefined;
        try {
          release = reserveStreamBytes(transportStage, 288);
          const releaseCount = reserveTransportPacket();
          const control: Packet = {
            encoded: data,
            release: () => {
              releaseCount();
              release?.();
            },
            source: new Set(),
          };
          packet = control;
          session.held.add(control);
        } catch {
          release?.();
          session.fail();
          cb?.(new Error('LOCAL_RESOURCE_CAPACITY_EXCEEDED'));
          return;
        }
      }
      const finish = (error?: Error) => {
        if (packet) session.settle(packet);
        cb?.(error);
      };
      try {
        if (typeof options === 'object') original(data, options, finish);
        else original(data, finish);
      } catch (error) {
        if (packet) session.settle(packet);
        throw error;
      }
    }
    client.send = send;
    client.once('close', () => this.close());
    client.once('error', () => this.close());
  }
  createOwner() {
    if (this.closed) throw new Error('TRANSPORT_CLOSED');
    const owner = new TransportOwner('ws', () => {
      this.owners.delete(owner);
      this.reclaimBase();
    });
    this.owners.add(owner);
    return owner;
  }
  captureResult(value: unknown, owner: TransportOwner) {
    owner.assertOpen();
    if (value && typeof value === 'object' && payloadOwnedBy(value, owner)) return;
    const bytes = jsonEncodingAllowance(value);
    owner.register(reserveStreamBytes(transportStage, bytes), bytes);
    if (value && typeof value === 'object') {
      associatePayload(value, owner);
      return;
    }
    const list = this.primitiveOwners.get(value) ?? [];
    list.push(owner);
    this.primitiveOwners.set(value, list);
    owner.addCleanup(() => {
      const at = list.indexOf(owner);
      if (at >= 0) list.splice(at, 1);
      if (!list.length && this.primitiveOwners.get(value) === list) this.primitiveOwners.delete(value);
    });
  }
  private close() {
    this.closed = true;
    const unsent = this.nextPacket;
    this.nextPacket = undefined;
    if (unsent) queueMicrotask(() => this.settle(unsent));
    for (const owner of this.owners) {
      owner.requestClose();
      if (!owner.hasPayload) owner.transportEnded();
    }
    this.reclaimBase();
  }
  readonly encoder = {
    decode: (data: string | ArrayBuffer | Uint8Array): unknown => {
      if (typeof data === 'string') return JSON.parse(data);
      return JSON.parse(Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data).toString('utf8'));
    },
    encode: (value: unknown): string => {
      let release: (() => void) | undefined;
      const source = new Set<TransportOwner>();
      try {
        if (this.nextPacket) throw new Error('WS_ENCODER_SEND_MISMATCH');
        // Entire serialized string+UTF8/frame allowance is acquired BEFORE stringify.
        // Installed WS query envelope is exactly result.data. Never scan a
        // potentially wide payload before acquiring preflight scratch credit.
        const result = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'result') : undefined;
        const body =
          result && 'value' in result && result.value && typeof result.value === 'object' ? Object.getOwnPropertyDescriptor(result.value, 'data') : undefined;
        if (body && 'value' in body) {
          const value = body.value;
          const list = this.primitiveOwners.get(value);
          const owner = value && typeof value === 'object' ? takePayloadOwner(value) : list?.shift();
          if (list && !list.length) this.primitiveOwners.delete(value);
          if (owner) source.add(owner);
        }
        if (this.closed) {
          // Non-subscription adapter responds synchronously after callProcedure
          // even if socket closed. No body is encoded/copied on this path.
          queueMicrotask(() => {
            for (const owner of source) owner.transportEnded();
          });
          return '';
        }
        release = reserveStreamBytes(transportStage, jsonEncodingAllowance(value));
        const encoded = JSON.stringify(value);
        if (typeof encoded !== 'string') throw new Error('WS_ENCODING_UNDEFINED');
        const releaseCount = reserveTransportPacket();
        const releaseBytes = release;
        const packet = {
          encoded,
          release: () => {
            releaseCount();
            releaseBytes();
          },
          source,
        };
        this.held.add(packet);
        this.nextPacket = packet;
        return encoded;
      } catch {
        release?.();
        // No fabricated successful result, no retry or new inference. Closing the
        // connection forces client's existing durable replay/reconciliation path.
        queueMicrotask(() => {
          for (const owner of source) owner.transportEnded();
        });
        this.fail();
        return '';
      }
    },
  };
  private fail() {
    if (this.closed) return;
    this.close();
    // Immediate destruction, rather than waiting a close handshake while the
    // adapter drains a hot iterator. Consumer wrapper also fences next().
    this.client.terminate();
    this.reclaimBase();
  }
  private settle(packet: Packet) {
    if (!this.held.delete(packet)) return;
    packet.release();
    for (const owner of packet.source) owner.transportEnded();
    this.reclaimBase();
  }
  private reclaimBase() {
    // A socket close is not evidence a retained send callback has settled.
    if (!this.closed || this.held.size || this.owners.size || this.baseReleased) return;
    this.baseReleased = true;
    this.releaseBase();
    this.releaseConnection();
    if (this.cleanupFailure) this.rejectSettlement(this.cleanupFailure);
    else this.resolveSettlement();
  }
  wrap<T>(iterable: AsyncIterable<T>, owner?: TransportOwner): AsyncIterable<T> {
    const lifetime = owner?.holdWork('work');
    let iterator: AsyncIterator<T>;
    try {
      iterator = owner ? owner.run(() => iterable[Symbol.asyncIterator]()) : iterable[Symbol.asyncIterator]();
    } catch (error) {
      lifetime?.();
      owner?.transportEnded();
      throw error;
    }
    let finishing: Promise<IteratorResult<T>> | undefined;
    const finish = (): Promise<IteratorResult<T>> =>
      (finishing ??= (async (): Promise<IteratorResult<T>> => {
        try {
          return (await (owner ? owner.run(() => iterator.return?.()) : iterator.return?.())) ?? { done: true, value: undefined };
        } catch (error) {
          this.cleanupFailure ??= new Error('WS_SUBSCRIPTION_CLEANUP_FAILED');
          throw error;
        } finally {
          lifetime?.();
          owner?.transportEnded();
        }
      })());
    const session = this;
    return {
      [Symbol.asyncIterator]() {
        return {
          async next(): Promise<IteratorResult<T>> {
            try {
              if (session.closed || finishing) {
                await finish();
                return { done: true, value: undefined };
              }
              const item = await (owner ? owner.run(() => iterator.next()) : iterator.next());
              if (session.closed) {
                await finish();
                throw Error('TRANSPORT_CLOSED');
              }
              if (item.done) await finish();
              return item;
            } catch (error) {
              await finish();
              throw error;
            }
          },
          return: finish,
        };
      },
    };
  }
}
