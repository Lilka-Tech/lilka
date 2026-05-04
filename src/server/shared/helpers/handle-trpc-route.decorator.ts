type WithLogger = {
  logger?: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
};

export function HandleTRPCRoute() {
  return (_target: object, propertyKey: string | symbol, descriptor: PropertyDescriptor) => {
    const originalMethod = descriptor.value;

    descriptor.value = async function (input: unknown) {
      const self = this as WithLogger;
      const logger = self.logger;
      const methodName = String(propertyKey);

      try {
        logger?.info({ input }, methodName);
        const result = await originalMethod.call(this, input);
        logger?.info('completed', methodName);
        return result;
      } catch (error) {
        logger?.error({ error }, methodName);
        throw error;
      }
    };

    return descriptor;
  };
}
