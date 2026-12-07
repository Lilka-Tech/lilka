/**
 * Source files for the demo repository shown in website product tours.
 * Small, realistic, and English-only so any screen Lilka renders is presentable.
 */
export const demoRepoName = 'northwind-billing';

export const demoRepoFiles = {
  'package.json': `${JSON.stringify(
    {
      name: 'northwind-billing',
      version: '2.4.1',
      private: true,
      type: 'module',
      scripts: {
        test: 'vitest run',
        lint: 'biome check .',
        build: 'tsc -p tsconfig.json',
      },
      dependencies: {
        'decimal.js': '^10.4.3',
        fastify: '^5.2.0',
        pg: '^8.13.1',
        zod: '^3.24.1',
      },
      devDependencies: {
        '@biomejs/biome': '^1.9.4',
        typescript: '^5.7.2',
        vitest: '^2.1.8',
      },
    },
    null,
    2,
  )}\n`,
  'README.md': `# Northwind Billing

Invoice generation, tax calculation and payment reconciliation for Northwind Traders.

## Services

- \`src/invoices\` — builds invoices from orders and applies rounding rules.
- \`src/tax\` — VAT and sales-tax lookup by region.
- \`src/payments\` — reconciles Stripe payouts against open invoices.

## Rounding

All money is handled with \`decimal.js\`. Line items are rounded to cents **once**, at the invoice
total, never per line. See \`docs/rounding.md\`.
`,
  'docs/rounding.md': `# Rounding rules

1. Line amounts stay unrounded (\`Decimal\`).
2. Tax is computed on the unrounded subtotal.
3. The total is rounded half-even to two decimals, once.

Rounding per line drifts by up to 0.5 cent per line and was the cause of incident INC-2291.
`,
  'src/invoices/invoice.service.ts': `import Decimal from 'decimal.js';
import { lookupTaxRate } from '../tax/tax.service';
import type { Order, Invoice, InvoiceLine } from './invoice.types';

const CENTS = 2;

export function buildInvoice(order: Order): Invoice {
  const lines: InvoiceLine[] = order.items.map((item) => ({
    sku: item.sku,
    description: item.description,
    quantity: item.quantity,
    unitPrice: new Decimal(item.unitPrice),
    amount: new Decimal(item.unitPrice).times(item.quantity),
  }));

  const subtotal = lines.reduce((sum, line) => sum.plus(line.amount), new Decimal(0));
  const rate = lookupTaxRate(order.shipTo.region);
  const tax = subtotal.times(rate);
  const total = subtotal.plus(tax).toDecimalPlaces(CENTS, Decimal.ROUND_HALF_EVEN);

  return {
    id: \`INV-\${order.id}\`,
    customerId: order.customerId,
    currency: order.currency,
    lines,
    subtotal,
    tax,
    total,
    issuedAt: new Date().toISOString(),
  };
}
`,
  'src/invoices/invoice.types.ts': `import type Decimal from 'decimal.js';

export interface OrderItem {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: string;
}

export interface Order {
  id: string;
  customerId: string;
  currency: 'USD' | 'EUR' | 'GBP';
  shipTo: { region: string; country: string };
  items: OrderItem[];
}

export interface InvoiceLine {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: Decimal;
  amount: Decimal;
}

export interface Invoice {
  id: string;
  customerId: string;
  currency: Order['currency'];
  lines: InvoiceLine[];
  subtotal: Decimal;
  tax: Decimal;
  total: Decimal;
  issuedAt: string;
}
`,
  'src/tax/tax.service.ts': `import Decimal from 'decimal.js';
import { TAX_TABLE } from './tax.table';

export function lookupTaxRate(region: string): Decimal {
  const entry = TAX_TABLE[region.toUpperCase()];
  if (!entry) throw new Error(\`No tax rate configured for region \${region}\`);
  return new Decimal(entry.rate);
}

export function applyTax(amount: Decimal, region: string): Decimal {
  // NOTE: rounds per call. Callers that sum many lines should round once at the end instead.
  return amount.times(lookupTaxRate(region)).toDecimalPlaces(2);
}
`,
  'src/tax/tax.table.ts': `export const TAX_TABLE: Record<string, { rate: string; label: string }> = {
  'US-WA': { rate: '0.1025', label: 'Washington sales tax' },
  'US-OR': { rate: '0', label: 'Oregon (no sales tax)' },
  'DE-BE': { rate: '0.19', label: 'Germany VAT' },
  'GB-LND': { rate: '0.20', label: 'UK VAT' },
  'FR-IDF': { rate: '0.20', label: 'France VAT' },
};
`,
  'src/payments/reconcile.ts': `import type { Invoice } from '../invoices/invoice.types';

export interface Payout {
  id: string;
  invoiceId: string;
  amountCents: number;
}

export function reconcile(invoices: Invoice[], payouts: Payout[]) {
  const open = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const matched: string[] = [];
  const mismatched: Array<{ invoiceId: string; expectedCents: number; receivedCents: number }> = [];

  for (const payout of payouts) {
    const invoice = open.get(payout.invoiceId);
    if (!invoice) continue;
    const expectedCents = invoice.total.times(100).toNumber();
    if (expectedCents === payout.amountCents) matched.push(invoice.id);
    else mismatched.push({ invoiceId: invoice.id, expectedCents, receivedCents: payout.amountCents });
  }

  return { matched, mismatched };
}
`,
  'test/invoice.service.test.ts': `import { describe, expect, it } from 'vitest';
import { buildInvoice } from '../src/invoices/invoice.service';

describe('buildInvoice', () => {
  it('rounds the total once, half-even', () => {
    const invoice = buildInvoice({
      id: '1042',
      customerId: 'cus_9f2',
      currency: 'USD',
      shipTo: { region: 'US-WA', country: 'US' },
      items: [
        { sku: 'NW-001', description: 'Chai', quantity: 3, unitPrice: '18.005' },
        { sku: 'NW-014', description: 'Tofu', quantity: 1, unitPrice: '23.25' },
      ],
    });
    expect(invoice.total.toFixed(2)).toBe('85.16');
  });
});
`,
  'tsconfig.json': `${JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        outDir: 'dist',
        skipLibCheck: true,
      },
      include: ['src', 'test'],
    },
    null,
    2,
  )}\n`,
  '.gitignore': 'node_modules/\ndist/\n.env\n',
};
