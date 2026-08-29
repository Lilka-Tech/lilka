import { readFile } from 'node:fs/promises';

type Gate = { id: string; status: 'blocked' | 'approved'; owner: string; requiredEvidence: string[]; evidence?: Record<string, string | boolean> };
async function main(): Promise<void> {
  const manifest = JSON.parse(await readFile(process.env.LILKA_LAUNCH_GATES_PATH ?? 'src/infrastructure/repo/cloud-launch-gates.json', 'utf8')) as {
    gates: Gate[];
  };
  const failures: string[] = [];
  for (const gate of manifest.gates) {
    if (!gate.owner.trim()) failures.push(`${gate.id}: missing owner`);
    const missing = gate.requiredEvidence.filter((key) => !gate.evidence?.[key]);
    if (gate.status !== 'approved') failures.push(`${gate.id}: status=${gate.status}`);
    if (missing.length) failures.push(`${gate.id}: missing evidence ${missing.join(', ')}`);
  }
  if (failures.length) {
    process.stderr.write(`Cloud launch blocked:\n${failures.map((item) => `- ${item}`).join('\n')}\n`);
    process.exitCode = 2;
  } else {
    process.stdout.write('All cloud launch gates are approved with evidence.\n');
  }
}

void main();
