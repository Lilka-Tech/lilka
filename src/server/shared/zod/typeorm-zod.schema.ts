const ZOD_V4_TYPE_TO_V3_TYPE_NAME: Record<string, string> = {
  array: 'ZodArray',
  boolean: 'ZodBoolean',
  date: 'ZodDate',
  default: 'ZodDefault',
  enum: 'ZodEnum',
  nullable: 'ZodNullable',
  number: 'ZodNumber',
  object: 'ZodObject',
  optional: 'ZodOptional',
  pipe: 'ZodPipeline',
  string: 'ZodString',
  transform: 'ZodEffects',
};

type ZodV4Definition = {
  type?: unknown;
};

const objectPrototype = Object.prototype as object & { typeName?: string };

if (!Object.hasOwn(objectPrototype, 'typeName')) {
  Object.defineProperty(objectPrototype, 'typeName', {
    configurable: true,
    enumerable: false,
    get(this: ZodV4Definition) {
      if (typeof this.type !== 'string') return undefined;
      return ZOD_V4_TYPE_TO_V3_TYPE_NAME[this.type] ?? `Zod${this.type[0]?.toUpperCase() ?? ''}${this.type.slice(1)}`;
    },
  });
}
