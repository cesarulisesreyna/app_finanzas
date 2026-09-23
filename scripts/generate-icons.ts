/** Genera los íconos PNG de la PWA a partir de SVG (npm run icons). */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const mark = (size: number, pad: number, radius: number) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="#0f766e"/>
  <g transform="translate(${pad} ${pad}) scale(${(size - pad * 2) / 64})">
    <path d="M14 44V22l10 12 8-10 8 10 10-12v22" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="50" cy="16" r="5" fill="#99f6e4"/>
  </g>
</svg>`;

await mkdir('public/icons', { recursive: true });
const jobs: [string, number, string][] = [
  ['public/icons/icon-192.png', 192, mark(512, 0, 112)],
  ['public/icons/icon-512.png', 512, mark(512, 0, 112)],
  // Maskable: sin esquinas redondeadas y con zona segura (~20% de margen).
  ['public/icons/icon-maskable-512.png', 512, mark(512, 100, 0)],
  // iOS aplica su propia máscara: fondo completo.
  ['public/icons/apple-touch-icon.png', 180, mark(512, 40, 0)],
];
for (const [file, size, svg] of jobs) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(file);
  console.log('ok', file);
}
