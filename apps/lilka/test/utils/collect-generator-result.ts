export async function collectGeneratorResult<TYield, TReturn>(
  generator: AsyncGenerator<TYield, TReturn, unknown>,
): Promise<{ chunks: TYield[]; result: TReturn }> {
  const chunks: TYield[] = [];

  let next = await generator.next();

  while (!next.done) {
    chunks.push(next.value);
    next = await generator.next();
  }

  return { chunks, result: next.value };
}
