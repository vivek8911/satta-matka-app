// Builds the Android APK: web build (mode "android", reads .env.android) -> Capacitor sync -> Gradle.
// Usage: npm run apk            (signed release APK if android/keystore.properties exists)
//        npm run apk -- --debug (debug APK)
// The finished APK is copied to public/downloads/app.apk so the website serves it at /downloads/app.apk.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const debug = process.argv.includes('--debug');
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });

const envFile = join(root, '.env.android');
const apiBase = existsSync(envFile) && readFileSync(envFile, 'utf8').match(/^VITE_API_BASE=(.*)$/m)?.[1]?.trim();
if (!apiBase || !/^https:\/\//.test(apiBase)) {
  console.error('Set VITE_API_BASE in frontend/.env.android to your live https:// site first.');
  process.exit(1);
}
if (apiBase.includes('your-site')) {
  console.warn(`\nWARNING: VITE_API_BASE is still the placeholder (${apiBase}). The app will not be able to sign in.\n`);
}

run('npx vite build --mode android');
// Never pack an old APK inside the new one.
rmSync(join(root, 'dist', 'downloads'), { recursive: true, force: true });
run('npx cap sync android');

const release = !debug && existsSync(join(root, 'android', 'keystore.properties'));
const task = release ? 'assembleRelease' : 'assembleDebug';
const androidDir = join(root, 'android');
const gradlew = process.platform === 'win32' ? `"${join(androidDir, 'gradlew.bat')}"` : './gradlew';
run(`${gradlew} ${task}`, androidDir);

const variant = release ? 'release' : 'debug';
const built = join(root, 'android', 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`);
const out = join(root, 'public', 'downloads', 'app.apk');
mkdirSync(dirname(out), { recursive: true });
copyFileSync(built, out);
console.log(`\nBuilt ${variant} APK -> ${out}\nIt is served at /downloads/app.apk after the website is rebuilt and deployed.`);
