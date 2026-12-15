import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

let cachedRegularFont = null;
let cachedBoldFont = null;

export async function loadFonts(assetsDir) {
  if (!cachedRegularFont) {
    cachedRegularFont = await fs.readFile(path.join(assetsDir, 'JetBrainsMono-Regular.ttf'));
  }
  if (!cachedBoldFont) {
    cachedBoldFont = await fs.readFile(path.join(assetsDir, 'JetBrainsMono-Bold.ttf'));
  }
  return { regular: cachedRegularFont, bold: cachedBoldFont };
}

export function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

export function wrapText(text, maxChars, maxLines = 3) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > maxChars - 3 ? `${last.slice(0, maxChars - 3)}...` : `${last}...`;
  }
  return lines;
}

export async function buildFontCss(textSamples, assetsDir, includeBold = true) {
  const { regular, bold } = await loadFonts(assetsDir);
  const uniqueChars = Array.from(new Set(textSamples.join('') + ' 0123456789.,:-/()->$')).join('');

  const regularSubset = await subsetFont(regular, uniqueChars, { targetFormat: 'woff2' });
  let css = `
    @font-face {
      font-family: 'JetBrains Mono';
      src: url('data:font/woff2;base64,${regularSubset.toString('base64')}') format('woff2');
      font-weight: 400;
      font-style: normal;
    }`;

  if (includeBold) {
    const boldSubset = await subsetFont(bold, uniqueChars, { targetFormat: 'woff2' });
    css += `
    @font-face {
      font-family: 'JetBrains Mono';
      src: url('data:font/woff2;base64,${boldSubset.toString('base64')}') format('woff2');
      font-weight: 700;
      font-style: normal;
    }`;
  }

  return css;
}

const ICON_ALIASES = {
  css3: 'css',
  cplusplus: 'cplusplus',
};

const FALLBACK_LINE_ICONS = {
  linkedin: `<g fill="none" stroke="CURRENT_COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="3"/>
    <path d="M8 11v5M8 8v.01M12 16v-5M16 16v-3a2 2 0 0 0-4 0"/>
  </g>`,
  email: `<g fill="none" stroke="CURRENT_COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2" y="4" width="20" height="16" rx="2"/>
    <path d="m22 7-10 6L2 7"/>
  </g>`,
  code: `<g fill="none" stroke="CURRENT_COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="16 18 22 12 16 6"/>
    <polyline points="8 6 2 12 8 18"/>
  </g>`,
};

export function getIconMarkup(slug, color, size = 24) {
  const normalized = ICON_ALIASES[slug] || slug;
  const exportName = `si${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}`;
  const icon = simpleIcons[exportName];

  if (icon?.path) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}" aria-hidden="true"><path d="${icon.path}"/></svg>`;
  }

  const fallback = FALLBACK_LINE_ICONS[slug] || FALLBACK_LINE_ICONS.code;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${fallback.replaceAll('CURRENT_COLOR', color)}</svg>`;
}

// 5x7 pixel font for header name
export const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};
