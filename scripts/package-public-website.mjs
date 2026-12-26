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
// Keep first paint independent of a second round trip to the shared host.
const htmlPath = path.join(output, 'index.html');
const markup = await readFile(htmlPath, 'utf8');
const styles = await readFile(path.join(publicSource, 'site.css'), 'utf8');
await writeFile(htmlPath, markup.replace(/<link rel="preload" href="\/site\.css[^>]+>\s*<link rel="stylesheet" href="\/site\.css[^>]+>/, () => '<style>' + styles + '</style>'));
await rm(path.join(output, 'v3.htaccess'));
await mkdir(path.join(output, 'v3'), { recursive: true });
await cp(appBuild, path.join(output, 'v3'), { recursive: true });
await writeFile(path.join(output, 'v3', '.htaccess'), await readFile(path.join(publicSource, 'v3.htaccess')));
const downloadsRules = path.join(output, 'v3', 'downloads', '.htaccess');
try {
  const rules = await readFile(downloadsRules, 'utf8');
  await writeFile(downloadsRules, rules.replaceAll(' /downloads/', ' /v3/downloads/'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}
console.log('Packaged the new public homepage and the ERP at /v3.');
