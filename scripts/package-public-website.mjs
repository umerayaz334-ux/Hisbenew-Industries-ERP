import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicSource = path.join(root, 'site-public');
const appBuild = path.join(root, 'frontend', 'dist-v3');
const output = path.join(root, 'frontend', 'dist');

await readFile(path.join(appBuild, 'index.html'), 'utf8');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(publicSource, output, { recursive: true });
await rm(path.join(output, 'v3.htaccess'));
await mkdir(path.join(output, 'v3'), { recursive: true });
await cp(appBuild, path.join(output, 'v3'), { recursive: true });
await writeFile(path.join(output, 'v3', '.htaccess'), await readFile(path.join(publicSource, 'v3.htaccess')));
console.log('Packaged the new public homepage and the ERP at /v3.');
