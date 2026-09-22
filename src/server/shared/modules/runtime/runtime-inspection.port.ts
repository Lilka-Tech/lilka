import { Injectable } from '@nestjs/common';

export interface RuntimeInspectionAdapterContract {
  inspectCapabilities(request: any): Promise<any>;
  inspectClosedSession(request: any): Promise<any>;
  inspectOperation(request: any): Promise<any>;
}

@Injectable()
export class RuntimeInspectionPort implements RuntimeInspectionAdapterContract {
  private adapter?: RuntimeInspectionAdapterContract;
  register(adapter: RuntimeInspectionAdapterContract) {
    this.adapter = adapter;
  }
  unregister(adapter: RuntimeInspectionAdapterContract) {
    if (this.adapter === adapter) this.adapter = undefined;
  }
  inspectCapabilities(request: any) {
    return this.requireAdapter().inspectCapabilities(request);
  }
  inspectClosedSession(request: any) {
    return this.requireAdapter().inspectClosedSession(request);
  }
  inspectOperation(request: any) {
    return this.requireAdapter().inspectOperation(request);
  }
  private requireAdapter() {
    if (!this.adapter) throw new Error('Runtime inspection adapter unavailable');
    return this.adapter;
  }
}
