import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Parse optional --port / -p while safely ignoring framework-specific flags like --host=...
let port = '3000';
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith('--port=')) {
    const val = arg.slice('--port='.length).trim();
    if (/^\d+$/.test(val)) port = val;
  } else if ((arg === '--port' || arg === '-p') && args[i + 1]) {
    const val = args[i + 1].trim();
    if (/^\d+$/.test(val)) port = val;
    i++;
  }
}

// Ensure Next.js can write generated dev files without hitting stale root-owned files
for (const filename of ['next-env.d.ts', 'AGENTS.md']) {
  const target = path.resolve(process.cwd(), filename);
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // Ignore if already absent or unwritable
  }
}

const tsconfigPath = path.resolve(process.cwd(), 'tsconfig.json');
try {
  if (fs.existsSync(tsconfigPath)) {
    const content = fs.readFileSync(tsconfigPath);
    const tmpPath = path.resolve(process.cwd(), '.tsconfig.tmp');
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, tsconfigPath);
  }
} catch {
  // Ignore if already writable
}

const nextBin = path.resolve(process.cwd(), 'node_modules/next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, 'dev', '-p', port, '-H', '0.0.0.0'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'development',
  },
});

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
