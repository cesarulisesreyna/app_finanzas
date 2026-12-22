import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const newest = (dir, prefix = '') =>
  existsSync(dir)
    ? readdirSync(dir).filter((n) => n.startsWith(prefix)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((n) => join(dir, n)).at(-1)
    : undefined;

const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const javaHome = process.env.JAVA_HOME ?? newest(join(homedir(), '.jdks'), 'jdk-17');
if (!javaHome) throw new Error('Falta un JDK 17: instálalo o define JAVA_HOME.');
const buildTools = newest(join(sdk, 'build-tools'));
if (!buildTools) throw new Error(`No encontré el SDK de Android en ${sdk}.`);

const env = { ...process.env, ANDROID_HOME: sdk, JAVA_HOME: javaHome, NODE_ENV: 'production' };
const run = (cmd, cwd = '.') => execSync(cmd, { cwd, env, stdio: 'inherit' });

const keystore = resolve('credentials', 'misfinanzas.keystore');
const passFile = resolve('credentials', 'clave.txt');
if (!existsSync(keystore)) {
  mkdirSync('credentials', { recursive: true });
  if (!existsSync(passFile)) writeFileSync(passFile, randomBytes(24).toString('base64url'));
  env.KS_PASS = readFileSync(passFile, 'utf8').trim();
  console.log('Creando una clave de firma NUEVA. Si ya habías repartido la app, recupera la anterior.');
  run(`"${join(javaHome, 'bin', 'keytool')}" -genkeypair -keystore "${keystore}" -alias misfinanzas -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Mis Finanzas" -storepass:env KS_PASS -keypass:env KS_PASS`);
}
env.KS_PASS = readFileSync(passFile, 'utf8').trim();

const work = process.platform === 'win32' ? join(process.env.SystemDrive ?? 'C:', '\\', 'mfb') : resolve('.');
if (work !== resolve('.')) {
  const lock = readFileSync('package-lock.json', 'utf8');
  const installed = join(work, 'package-lock.json');
  const reinstall = !existsSync(join(work, 'node_modules')) || !existsSync(installed) || readFileSync(installed, 'utf8') !== lock;
  for (const item of ['src', 'assets']) rmSync(join(work, item), { recursive: true, force: true });
  for (const item of ['src', 'assets', 'app.json', 'package.json', 'package-lock.json', 'metro.config.js', 'tsconfig.json', '.env.local']) {
    cpSync(item, join(work, item), { recursive: true });
  }
  if (reinstall) run('npm ci', work);
}

const pkg = readFileSync(join(work, 'package.json'));
run('npx expo prebuild --platform android --no-install', work);
writeFileSync(join(work, 'package.json'), pkg);
const gradlew = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';
const shortPaths = join(work, 'rutas-cortas.gradle');
writeFileSync(shortPaths, `allprojects { p ->
  p.plugins.withId('com.android.application') {
    p.android.externalNativeBuild.cmake.buildStagingDirectory = new File('${work.replaceAll('\\', '/')}/c')
    p.android.defaultConfig.externalNativeBuild.cmake.arguments '-DCMAKE_OBJECT_PATH_MAX=128'
  }
}
`);
run(`${gradlew} assembleRelease --init-script "${shortPaths}" --no-daemon --max-workers=3 -Dorg.gradle.parallel=false -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64`, join(work, 'android'));

mkdirSync('dist', { recursive: true });
const unsigned = join(work, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const out = join('dist', 'MisFinanzas.apk');
run(`"${join(javaHome, 'bin', 'java')}" -jar "${join(buildTools, 'lib', 'apksigner.jar')}" sign --ks "${keystore}" --ks-key-alias misfinanzas --ks-pass env:KS_PASS --out "${out}" "${unsigned}"`);
console.log(`\nListo: ${resolve(out)}`);
