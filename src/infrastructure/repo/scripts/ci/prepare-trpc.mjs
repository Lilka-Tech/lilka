import { chmodSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// nestjs-trpc's npm native binaries can arrive without executable mode bits.
// Restore the mode on the lockfile-installed binary; do not download a replacement.
const platform = { darwin: 'apple-darwin', linux: 'unknown-linux-gnu', win32: 'pc-windows-msvc' }[process.platform];
const arch = { arm64: 'aarch64', x64: 'x86_64' }[process.arch];
if (!platform || !arch) throw new Error(`Unsupported tRPC generator platform: ${process.platform}/${process.arch}`);
const binary = resolve('node_modules/nestjs-trpc/native', `${arch}-${platform}`, process.platform === 'win32' ? 'nestjs-trpc.exe' : 'nestjs-trpc');
if (!existsSync(binary)) throw new Error(`Missing lockfile-installed tRPC generator: ${binary}`);
if (process.platform !== 'win32') chmodSync(binary, 0o755);
