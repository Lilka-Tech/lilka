const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const files = execSync('find src/server -type f -name "*.service.ts"').toString().split('\n').filter(Boolean);

let output = '';
for (const file of files) {
  const content = fs.readFileSync(file, 'utf-8');
  const classNameMatch = content.match(/export class (\w+Service)/);
  if (!classNameMatch) continue;

  output += `\nFile: ${file}\nClass: ${classNameMatch[1]}\nMethods:\n`;

  const methodRegex = /^[ \t]+(public |private |protected |async )*(?:async )?(\w+)\s*\(/gm;
  let match;
  while ((match = methodRegex.exec(content)) !== null) {
    if (match[2] !== 'constructor') {
      output += `  - ${match[2]}\n`;
    }
  }
}

fs.writeFileSync('services_methods.txt', output);
