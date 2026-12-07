import { Injectable } from '@nestjs/common';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';

@Injectable()
export class CloudRedactionService {
  sanitize(value: unknown, knownSecrets: string[] = []): unknown {
    return redactCloudValue(value, knownSecrets);
  }
}
