import { v5 as uuidV5, validate as validUuid } from 'uuid';
import { parseHarnessRef } from '../helpers/harness-ref.helper';
import { UuidSchema } from '../zod/uuid.schema';

export function portableBackendId(ref: string) {
  const id = parseHarnessRef(ref).id;
  return UuidSchema.parse(validUuid(id) ? id.toLocaleLowerCase() : uuidV5(ref, uuidV5.URL));
}
