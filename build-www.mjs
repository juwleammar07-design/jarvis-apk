// Copies the J.A.R.V.I.S. web app files into ./www for Capacitor Android packaging.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.join(root, 'www');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const files = ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js'];
for (const f of files) {
  fs.copyFileSync(path.join(root, f), path.join(out, f));
}

fs.cpSync(path.join(root, 'js'), path.join(out, 'js'), { recursive: true });
fs.cpSync(path.join(root, 'icons'), path.join(out, 'icons'), { recursive: true });

console.log('Built ./www bundle for Android APK.');
