export function estimateCost(inputLength: number, model: string = 'gpt-4o'): string {
  // Simple heuristic: token count is roughly characters / 4
  const estimatedTokens = Math.max(100, Math.ceil(inputLength / 4)) + 500; // base agency context ~500 tokens

  let costPer1kTokens = 0.01; // default fallback

  if (model.includes('gpt-4o')) {
    costPer1kTokens = 0.015; // e.g. blended input/output cost
  } else if (model.includes('gpt-4-turbo')) {
    costPer1kTokens = 0.02;
  } else if (model.includes('claude-3-5-sonnet')) {
    costPer1kTokens = 0.012;
  } else if (model.includes('gpt-3.5') || model.includes('haiku')) {
    costPer1kTokens = 0.0015;
  }

  // Create a min and max cost using a multiplier to account for output generation
  const minCost = (estimatedTokens * costPer1kTokens) / 1000;
  const maxCost = minCost * 3; // Output is usually larger and more expensive

  // Format as currency
  const formatCurrency = (val: number) => {
    if (val < 0.01) return '< $0.01';
    return `$${val.toFixed(2)}`;
  };

  if (minCost < 0.01 && maxCost < 0.01) {
    return '< $0.01';
  }

  return `${formatCurrency(minCost)} - ${formatCurrency(maxCost)}`;
}
