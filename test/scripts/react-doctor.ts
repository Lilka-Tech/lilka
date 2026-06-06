import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
let passed = 0;
let failed = 0;
let warned = 0;

function pass(msg: string) {
  console.log(`${msg}`);
  passed++;
}

function fail(msg: string) {
  console.log(`${msg}`);
  failed++;
}

function warn(msg: string) {
  console.log(`${msg}`);
  warned++;
}

function check(condition: boolean, passMsg: string, failMsg: string) {
  condition ? pass(passMsg) : fail(failMsg);
}

// --- Checks ---

console.log("\n🩺 React Doctor — Project Health Check\n");

// 1. Core files exist
console.log("📁 Project structure:");
const requiredFiles = [
  "package.json",
  "tsconfig.json",
  "biome.json",
  "src/client/lilka/vite.config.ts",
];
for (const f of requiredFiles) {
  check(existsSync(join(root, f)), `${f} exists`, `${f} missing`);
}

// 2. Node modules installed
console.log("\n📦 Dependencies:");
check(
  existsSync(join(root, "node_modules")),
  "node_modules present",
  "node_modules missing — run `bun install`"
);
check(
  existsSync(join(root, "node_modules/react")),
  "react installed",
  "react not found in node_modules"
);
check(
  existsSync(join(root, "node_modules/react-dom")),
  "react-dom installed",
  "react-dom not found in node_modules"
);

// 3. React version check
const reactPkg = await Bun.file(
  join(root, "node_modules/react/package.json")
).json();
const reactVersion = reactPkg.version as string;
check(
  reactVersion.startsWith("19"),
  `React ${reactVersion} (v19 ✓)`,
  `React ${reactVersion} — expected v19`
);

// 4. TypeScript config
console.log("\n⚙️  TypeScript:");
const tsconfig = await Bun.file(join(root, "tsconfig.json")).json();
check(
  tsconfig.compilerOptions?.strict === true,
  "strict mode enabled",
  "strict mode disabled"
);
check(
  tsconfig.compilerOptions?.jsx === "react-jsx",
  'jsx: "react-jsx" configured',
  "jsx not set to react-jsx"
);

// 5. Vite config
console.log("\n⚡ Vite:");
check(
  existsSync(join(root, "node_modules/vite")),
  "vite installed",
  "vite not found"
);
check(
  existsSync(join(root, "node_modules/@vitejs/plugin-react")),
  "@vitejs/plugin-react installed",
  "@vitejs/plugin-react missing"
);

// 6. Lint/Format
console.log("\n🧹 Lint & Format:");
check(
  existsSync(join(root, "biome.json")),
  "Biome configured",
  "biome.json missing"
);
check(
  existsSync(join(root, "node_modules/@biomejs/biome")),
  "Biome installed",
  "@biomejs/biome not installed"
);

// 7. Lock file
console.log("\n🔒 Lock file:");
const hasLock = existsSync(join(root, "bun.lock")) || existsSync(join(root, "bun.lockb"));
check(hasLock, "bun lock file present", "No bun lock file found");
if (existsSync(join(root, "package-lock.json"))) warn("package-lock.json found (should use bun only)");
if (existsSync(join(root, "yarn.lock"))) warn("yarn.lock found (should use bun only)");

// 8. Client source structure
console.log("\n🏗️  Client structure:");
const clientDir = join(root, "src/client/lilka");
check(existsSync(clientDir), "src/client/lilka exists", "src/client/lilka missing");
const expectedClientDirs = ["components", "features", "hooks", "lib"];
for (const d of expectedClientDirs) {
  const exists = existsSync(join(clientDir, d));
  exists ? pass(`src/client/lilka/${d}/`) : warn(`src/client/lilka/${d}/ not found`);
}

// 9. Duplicate React check
console.log("\n🔍 Duplicate React:");
const reactResolutions = await Bun.file(join(root, "node_modules/react/package.json")).json();
const reactDomPkg = await Bun.file(join(root, "node_modules/react-dom/package.json")).json();
check(
  reactResolutions.version === reactDomPkg.version,
  `react@${reactResolutions.version} matches react-dom@${reactDomPkg.version}`,
  `react@${reactResolutions.version} != react-dom@${reactDomPkg.version} — version mismatch!`
);

// 10. Environment files
console.log("\n🌍 Environment:");
if (existsSync(join(root, ".env"))) pass(".env file present");
else warn(".env file not found (optional)");
if (existsSync(join(root, ".env.local"))) pass(".env.local present");
else warn(".env.local not found (optional for dev)");

// Summary
console.log("\n" + "─".repeat(45));
console.log(`\n📊 Results: ${passed} passed, ${failed} failed, ${warned} warnings\n`);

if (failed > 0) {
  console.log("💀 Project has issues that need attention.\n");
  process.exit(1);
} else if (warned > 0) {
  console.log("👍 Project is healthy (with minor warnings).\n");
} else {
  console.log("🎉 Project is perfectly healthy!\n");
}
