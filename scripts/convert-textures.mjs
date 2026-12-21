// One-off: node scripts/convert-textures.mjs <dir with raw Rocketbox .tga files>
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const src = process.argv[2];
const out = 'public/models/textures';
mkdirSync(out, { recursive: true });

async function convert(file) {
  const b = readFileSync(join(src, file));
  if (b[2] !== 2) throw new Error(`${file}: only uncompressed true-colour TGA supported`);
  const w = b.readUInt16LE(12), h = b.readUInt16LE(14), ch = b[16] / 8;
  const start = 18 + b[0];
  const px = Buffer.from(b.subarray(start, start + w * h * ch));
  for (let i = 0; i < px.length; i += ch) { const t = px[i]; px[i] = px[i + 2]; px[i + 2] = t; }
  let img = sharp(px, { raw: { width: w, height: h, channels: ch } });
  if (!(b[17] & 0x20)) img = img.flip();
  const size = /color/.test(file) ? (/head|body/.test(file) ? 2048 : 1024) : /normal/.test(file) ? 1024 : 512;
  await img.resize(size, size).webp({ quality: /normal/.test(file) ? 88 : 84 }).toFile(join(out, file.replace('.tga', '.webp')));
}
for (const f of readdirSync(src).filter((f) => f.endsWith('.tga'))) await convert(f);
