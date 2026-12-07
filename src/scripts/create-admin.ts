import 'dotenv/config';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { db } from '../common/database';
import { hashPassword } from '../modules/auth/auth.service';

async function main() {
  if (!process.stdin.isTTY) throw new Error('Ejecuta este comando desde una terminal interactiva.');
  if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) throw new Error('Ya existe un administrador.');
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, callback) {
    if (!muted) process.stdout.write(chunk);
    callback();
  } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const ask = (question: string) => new Promise<string>((resolve) => rl.question(question, resolve));
  try {
    const username = (await ask('Usuario administrador: ')).trim();
    const name = (await ask('Nombre: ')).trim();
    const email = (await ask('Correo: ')).trim();
    process.stdout.write('Contraseña (mínimo 12 caracteres): ');
    muted = true;
    const password = await ask('');
    process.stdout.write('\nConfirmar contraseña: ');
    const confirmation = await ask('');
    muted = false;
    process.stdout.write('\n');
    if (!/^[a-zA-Z0-9._@-]{3,100}$/.test(username) || !name || name.length > 150 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password !== confirmation) {
      throw new Error('Datos inválidos o contraseñas diferentes.');
    }
    const passwordHash = hashPassword(password);
    db.transaction(() => {
      if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) throw new Error('Ya existe un administrador.');
      db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, NULL, ?, ?)')
        .run(randomUUID(), username, passwordHash, 'admin', name, email);
    }).immediate();
    console.log('Administrador creado.');
  } finally {
    rl.close();
    db.close();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
