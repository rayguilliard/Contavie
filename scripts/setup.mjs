import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
const { values } = parseArgs({ options: { url: { type: 'string' }, 'google-client': { type: 'string' }, 'password-stdin': { type: 'boolean' } } });
if (existsSync('.env')) throw new Error('.env existiert bereits und wird nicht überschrieben.');
let password, appUrl = values.url, credentialFile = values['google-client'];
if (values['password-stdin']) {
  const chunks = []; for await (const c of process.stdin) chunks.push(c);
  password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
} else {
  if (!process.stdin.isTTY) throw new Error('Interaktives Terminal nötig oder --password-stdin verwenden.');
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  if (!appUrl) appUrl = await rl.question('App-Adresse [https://kontakte.ray.land]: ') || 'https://kontakte.ray.land';
  if (!credentialFile) credentialFile = await rl.question('Pfad zur Google-OAuth-JSON-Datei (optional): ');
  process.stdout.write('Neues App-Passwort (mindestens 14 Zeichen, Eingabe verborgen): '); muted = true;
  password = await rl.question(''); process.stdout.write('\n');
  process.stdout.write('Passwort wiederholen: '); const repeated = await rl.question(''); process.stdout.write('\n');
  muted = false; rl.close(); if (password !== repeated) throw new Error('Die Passwörter stimmen nicht überein.');
}
if (!password || password.length < 14 || password.length > 1000) throw new Error('Passwort muss 14–1000 Zeichen haben.');
appUrl ||= 'https://kontakte.ray.land';
const url = new URL(appUrl);
if (url.pathname !== '/' || url.hash || url.search || url.username || url.password) throw new Error('Basisadresse ohne Pfad verwenden.');
if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Error('HTTPS erforderlich (außer localhost).');
let clientId = '', clientSecret = '';
if (credentialFile) { const json = JSON.parse(readFileSync(credentialFile, 'utf8')); if (!json.web?.client_id || !json.web?.client_secret) throw new Error('Google-JSON muss einen OAuth-Client vom Typ Webanwendung enthalten.'); clientId = json.web.client_id; clientSecret = json.web.client_secret; }
const salt = randomBytes(16).toString('hex');
const config = { APP_URL: url.origin, APP_PASSWORD_HASH: `scrypt:${salt}:${scryptSync(password, salt, 64).toString('hex')}`, ENCRYPTION_KEY: randomBytes(32).toString('base64'), GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, HOST: '127.0.0.1', PORT: '3080', DATA_DIR: './data', DEMO_MODE: 'false' };
for (const v of Object.values(config)) if (/[\r\n"$`\\]/.test(v)) throw new Error('Ungültiger Konfigurationswert.');
writeFileSync('.env', Object.entries(config).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600, flag: 'wx' }); chmodSync('.env', 0o600);
console.log('.env wurde mit Dateirechten 0600 angelegt. Passwort und Schlüssel werden nicht ausgegeben.');
console.log(`Google-Weiterleitungsadresse: ${url.origin}/oauth/callback`);
if (!clientId) console.log('Google-Client-ID und Client-Secret müssen vor der Kontoverknüpfung noch in .env eingetragen werden.');
