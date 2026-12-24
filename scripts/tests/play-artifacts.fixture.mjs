import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { checked } from '../tools.mjs';
import { androidTools } from '../lib/android-tools.mjs';
import { playTools } from '../lib/play-bundle.mjs';

function elf(abi, alignment) {
  const file = Buffer.alloc(120);
  file.writeUInt32LE(0x464c457f);
  file[4] = 2;
  file[5] = 1;
  file.writeUInt16LE(abi === 'arm64-v8a' ? 183 : 62, 18);
  file.writeBigUInt64LE(64n, 32);
  file.writeUInt16LE(56, 54);
  file.writeUInt16LE(1, 56);
  file.writeUInt32LE(1, 64); // PT_LOAD
  file.writeBigUInt64LE(BigInt(alignment), 112);
  return file;
}

test('archive helper rejects tampering, missing signatures, preview code and 4 KB ELF alignment', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'remilo play archive fixtures '));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tools = playTools(androidTools());
  const jar = join(dirname(tools.java), process.platform === 'win32' ? 'jar.exe' : 'jar');
  const english = 'Fixture message';
  const chinese = '示例消息';
  const samples = [english, chinese].map((value) => Buffer.from(value).toString('base64'));
  const files = join(directory, 'payload');
  const payload = (path, bytes) => {
    const destination = join(files, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
  };
  const archive = async (name) => {
    const path = join(directory, `${name}.aab`);
    await checked(jar, [
      '--create',
      '--no-manifest',
      '--no-compress',
      '--file',
      path,
      '-C',
      files,
      '.',
    ]);
    return path;
  };
  const js = Buffer.concat([Buffer.from(english), Buffer.from(chinese, 'utf16le')]);
  const inspect = (path, mode = 'unsigned') => tools.helper('archive', path, mode, ...samples);
  payload('base/assets/index.android.bundle', js);
  payload('base/lib/arm64-v8a/libfixture.so', elf('arm64-v8a', 16384));
  payload('base/lib/x86_64/libfixture.so', elf('x86_64', 16384));
  const valid = await archive('valid');
  assert.match(await inspect(valid), /library\tbase\/lib\/arm64-v8a\/libfixture.so/);
  await assert.rejects(inspect(valid, 'a'.repeat(64)), /Missing or ambiguous JAR signer/);
  const bytes = readFileSync(valid);
  bytes[bytes.indexOf(english)] ^= 1;
  const tampered = join(directory, 'tampered.aab');
  writeFileSync(tampered, bytes);
  await assert.rejects(inspect(tampered), /CRC mismatch|catalog sample/);

  payload('base/assets/index.android.bundle', Buffer.concat([js, Buffer.from('reviewControlled')]));
  await assert.rejects(inspect(await archive('preview')), /contains preview fixtures/);
  payload('base/assets/index.android.bundle', js);
  for (const abi of ['arm64-v8a', 'x86_64']) {
    payload(`base/lib/${abi}/libfixture.so`, elf(abi, 4096));
    await assert.rejects(inspect(await archive(abi)), {
      message: new RegExp(`not 16 KB aligned: base/lib/${abi}/libfixture.so`),
    });
    payload(`base/lib/${abi}/libfixture.so`, elf(abi, 16384));
  }
});
