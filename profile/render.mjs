import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  escapeXml,
  shortHash,
  wrapText,
  buildFontCss,
  getIconMarkup,
  PIXEL_FONT_5X7,
} from './lib/svg.mjs';
import { getSampleGitHubData } from './lib/sample-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const ASSETS_DIR = path.join(__dirname, 'assets');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT_DIR, 'README.md');

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function lerpColor(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

function build7PortraitShades(themeColors, mode) {
  // squares[1..4] are the 4 non-empty accent levels
  const stops = themeColors.squares.slice(1);
  const shades = [];
  for (let i = 0; i < 7; i++) {
    const pos = (i / 6) * (stops.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(stops.length - 1, lo + 1);
    shades.push(lerpColor(stops[lo], stops[hi], pos - lo));
  }
  // In light mode: bright pixels -> lighter shades (shades[0]), dark pixels -> darker shades (shades[6])
  // In dark mode: flip so bright pixels -> brightest accent (shades[6]), dark pixels -> deep shade (shades[0])
  return mode === 'light' ? shades.slice().reverse() : shades;
}

async function getPortraitGrid(avatarRelPath, crop) {
  const avatarPath = path.join(ROOT_DIR, avatarRelPath);
  let pipeline = sharp(avatarPath);
  if (crop) {
    pipeline = pipeline.extract(crop);
  }
  const { data } = await pipeline
    .normalize()
    .sharpen({ sigma: 1.2 })
    .resize(40, 40, { fit: 'cover', position: 'attention' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const lum = new Float32Array(40 * 40);
  const isBg = new Uint8Array(40 * 40);

  // Mask out outdoor background (sky, trees, road) around the centered hair-to-chin crop
  for (let i = 0; i < 40 * 40; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const x = i % 40;
    const y = Math.floor(i / 40);

    // Smooth head silhouette bounds by vertical band (hair dome -> ears -> tapered jaw)
    let leftBound = 2;
    let rightBound = 34;
    if (y < 6) {
      leftBound = 10 - y * 1.1;
      rightBound = 27 + y * 1.0;
    } else if (y < 18) {
      leftBound = 2.5;
      rightBound = 33.5;
    } else if (y < 27) {
      leftBound = 5.5;
      rightBound = 31.5;
    } else {
      leftBound = 7 + (y - 27) * 0.45;
      rightBound = 30.5 - (y - 27) * 0.48;
    }

    const outsideHead = x < leftBound || x > rightBound;
    // Drop bright sky/sunlight halo above and around the top of the hair
    const isTopSky = y < 6 && lum[i] > 122;
    const isSideSkyGlare = y < 16 && (x < 9 || x > 28) && lum[i] > 140;

    if (outsideHead || isTopSky || isSideSkyGlare) {
      isBg[i] = 1;
    }
  }

  // Quantile-based 7-shade binning so facial features (eyes, glasses, nose, lips) have crisp contrast
  const fgValues = [];
  for (let i = 0; i < 40 * 40; i++) {
    if (!isBg[i]) fgValues.push(lum[i]);
  }
  fgValues.sort((a, b) => a - b);

  const thresholds = [];
  for (let k = 1; k < 7; k++) {
    const idx = Math.min(fgValues.length - 1, Math.floor((k / 7) * fgValues.length));
    thresholds.push(fgValues[idx] ?? 128);
  }

  const grid = [];
  for (let y = 0; y < 40; y++) {
    const row = [];
    for (let x = 0; x < 40; x++) {
      const idx = y * 40 + x;
      if (isBg[idx]) {
        row.push(-1); // empty square
      } else {
        const v = lum[idx];
        let shadeIdx = 0;
        while (shadeIdx < 6 && v > thresholds[shadeIdx]) {
          shadeIdx++;
        }
        row.push(shadeIdx);
      }
    }
    grid.push(row);
  }
  return grid;
}

function baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
  <style>
    ${fontCss}
    * {
      box-sizing: border-box;
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .card-bg {
      fill: ${theme.card};
      stroke: ${theme.border};
      stroke-width: 1.5;
    }
    .text-primary { fill: ${theme.text}; }
    .text-secondary { fill: ${theme.secondaryText}; }
    .sq-pop {
      transform-box: fill-box;
      transform-origin: center;
      animation: sqPop ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes sqPop {
      0% { opacity: 0; transform: scale(0.35); }
      4% { opacity: 1; transform: scale(1.08); }
      7% { opacity: 1; transform: scale(1); }
      84% { opacity: 1; transform: scale(1); }
      90% { opacity: 0; transform: scale(0.35); }
      100% { opacity: 0; transform: scale(0.35); }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        opacity: 1 !important;
        transform: none !important;
        stroke-dashoffset: 0 !important;
      }
    }
    ${extraCss || ''}
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14"/>
  ${body}
</svg>
`;
}

async function renderHeaderCard(config, portraitGrid, theme, mode, cycleSeconds) {
  const width = 1280;
  const height = 420;
  const name = config.headerName.toUpperCase().slice(0, 8);
  const textSamples = [name, config.role, config.location, `@${config.username}`];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  // Left: 40x40 portrait
  const portraitShades = build7PortraitShades(theme, mode);
  const pParts = [];
  const pOriginX = 36;
  const pOriginY = 30;
  const pSize = 8;
  const pStep = 9;

  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const shadeIdx = portraitGrid[y][x];
      const fill = shadeIdx === -1 ? theme.squares[0] : portraitShades[shadeIdx];
      const delay = (((x + y) / 78) * 1.4).toFixed(2);
      pParts.push(
        `<rect class="sq-pop" x="${pOriginX + x * pStep}" y="${pOriginY + y * pStep}" width="${pSize}" height="${pSize}" rx="2" fill="${fill}" style="animation-delay:${delay}s"/>`
      );
    }
  }

  // Right: 5x7 pixel font on a 35x11 square grid
  const cols = 37;
  const rows = 11;
  const gOriginX = 434;
  const gOriginY = 34;
  const gSize = 18;
  const gGap = 4;
  const gStep = gSize + gGap;

  // Build name bitmap centered in grid
  const letterCols = [];
  for (let cIdx = 0; cIdx < name.length; cIdx++) {
    const ch = name[cIdx];
    const glyph = PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[' '];
    const w = glyph[0].length;
    for (let gx = 0; gx < w; gx++) {
      const colBits = [];
      for (let gy = 0; gy < 7; gy++) {
        colBits.push(glyph[gy][gx] === '1');
      }
      letterCols.push(colBits);
    }
    if (cIdx < name.length - 1) {
      letterCols.push([false, false, false, false, false, false, false]);
    }
  }

  const padLeft = Math.max(2, Math.floor((cols - letterCols.length) / 2));
  const padTop = 2;

  const gridParts = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lx = c - padLeft;
      const ly = r - padTop;
      const isLetter =
        lx >= 0 && lx < letterCols.length && ly >= 0 && ly < 7 && letterCols[lx][ly];

      const sx = gOriginX + c * gStep;
      const sy = gOriginY + r * gStep;
      // Seeded random background contribution graph
      const seed = (c * 19 + r * 37 + 11) % 13;
      const bgShade = seed < 6 ? theme.squares[0] : seed < 10 ? theme.squares[1] : theme.squares[2];

      if (isLetter) {
        const bgDelay = ((c / cols) * 0.4).toFixed(2);
        const litDelay = (0.5 + (c / cols) * 1.1).toFixed(2);
        const sweepDelay = (1.8 + (c / cols) * 1.2).toFixed(2);
        gridParts.push(
          `<rect class="sq-pop" x="${sx}" y="${sy}" width="${gSize}" height="${gSize}" rx="3.5" fill="${bgShade}" style="animation-delay:${bgDelay}s"/>`
        );
        gridParts.push(
          `<rect class="name-lit" x="${sx}" y="${sy}" width="${gSize}" height="${gSize}" rx="3.5" fill="${theme.squares[4]}" style="animation-delay:${litDelay}s"/>`
        );
        gridParts.push(
          `<rect class="name-sweep" x="${sx}" y="${sy}" width="${gSize}" height="${gSize}" rx="3.5" fill="#FFFFFF" style="animation-delay:${sweepDelay}s"/>`
        );
      } else {
        const bgDelay = (((c + r) / (cols + rows)) * 0.8).toFixed(2);
        gridParts.push(
          `<rect class="sq-pop" x="${sx}" y="${sy}" width="${gSize}" height="${gSize}" rx="3.5" fill="${bgShade}" style="animation-delay:${bgDelay}s"/>`
        );
      }
    }
  }

  const extraCss = `
    .name-lit {
      transform-box: fill-box;
      transform-origin: center;
      animation: nameLit ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes nameLit {
      0%, 4% { opacity: 0; transform: scale(0.4); }
      9% { opacity: 1; transform: scale(1.1); }
      13% { opacity: 1; transform: scale(1); }
      83% { opacity: 1; transform: scale(1); }
      90% { opacity: 0; transform: scale(0.4); }
      100% { opacity: 0; transform: scale(0.4); }
    }
    .name-sweep {
      opacity: 0;
      animation: nameSweep ${cycleSeconds}s ease-in-out infinite;
    }
    @keyframes nameSweep {
      0%, 10% { opacity: 0; }
      18% { opacity: 0.42; }
      28% { opacity: 0; }
      100% { opacity: 0; }
    }
  `;

  const roleFontSize = Math.min(20, Math.floor(780 / Math.max(1, config.role.length * 0.62)));

  const body = `
    ${pParts.join('\n    ')}
    ${gridParts.join('\n    ')}
    <text x="436" y="318" font-size="${roleFontSize}" font-weight="700" class="text-primary">${escapeXml(config.role)}</text>
    <rect x="436" y="346" width="12" height="12" rx="2.5" fill="${theme.squares[3]}"/>
    <text x="458" y="357" font-size="16" class="text-secondary">${escapeXml(config.location)}  ·  @${escapeXml(config.username)}</text>
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds });
}

async function renderAboutCard(config, theme, cycleSeconds) {
  const width = 1280;
  const height = 290;
  const commits = config.about.map((item) => ({
    ...item,
    hash: shortHash(item.message),
  }));

  const textSamples = [
    'git log --graph --oneline',
    'HEAD -> main',
    ...commits.flatMap((c) => [c.hash, c.message, c.date, c.ref || '']),
  ];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const rowStartY = 92;
  const rowStep = 48;
  const lineX = 52;
  const lineTop = rowStartY;
  const lineBottom = rowStartY + (commits.length - 1) * rowStep;
  const lineLen = lineBottom - lineTop;

  const rowsMarkup = commits.map((c, idx) => {
    const y = rowStartY + idx * rowStep;
    const delay = (0.2 + idx * 0.25).toFixed(2);
    const hasHead = Boolean(c.ref);
    const msgX = hasHead ? 290 : 162;
    const maxMsgChars = hasHead ? 72 : 84;
    const msg = c.message.length > maxMsgChars ? `${c.message.slice(0, maxMsgChars - 3)}...` : c.message;

    return `
      <g class="commit-row" style="animation-delay:${delay}s">
        <rect x="${lineX - 8}" y="${y - 8}" width="16" height="16" rx="4" fill="${idx === 0 ? theme.squares[4] : theme.squares[3]}" stroke="${theme.card}" stroke-width="2.5"/>
        <text x="82" y="${y + 5}" font-size="15" font-weight="700" fill="${theme.squares[3]}">${escapeXml(c.hash)}</text>
        ${hasHead ? `<rect x="160" y="${y - 12}" width="118" height="22" rx="5" fill="${theme.squares[1]}" stroke="${theme.squares[3]}" stroke-width="1"/>
        <text x="170" y="${y + 4}" font-size="13" font-weight="700" fill="${theme.squares[4]}">${escapeXml(c.ref)}</text>` : ''}
        <text x="${msgX}" y="${y + 5}" font-size="15" class="text-primary">${escapeXml(msg)}</text>
        <text x="1236" y="${y + 5}" font-size="14" text-anchor="end" class="text-secondary">${escapeXml(c.date)}</text>
      </g>
    `;
  });

  const extraCss = `
    .branch-line {
      stroke: ${theme.squares[2]};
      stroke-width: 3;
      stroke-linecap: round;
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawBranch ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes drawBranch {
      0% { stroke-dashoffset: ${lineLen}; }
      14%, 84% { stroke-dashoffset: 0; }
      92%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    .commit-row {
      animation: rowReveal ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes rowReveal {
      0% { opacity: 0; transform: translateX(-8px); }
      7%, 84% { opacity: 1; transform: translateX(0); }
      91%, 100% { opacity: 0; transform: translateX(-8px); }
    }
  `;

  const body = `
    <rect x="34" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="58" y="36" font-size="15" font-weight="700" class="text-secondary">git log --graph --oneline</text>
    <line class="branch-line" x1="${lineX}" y1="${lineTop}" x2="${lineX}" y2="${lineBottom}"/>
    ${rowsMarkup.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds });
}

async function renderStackCard(config, theme, cycleSeconds) {
  const width = 1280;
  const height = 286;
  const items = config.stack.slice(0, 16);
  const textSamples = ['TECH STACK', ...items.map((i) => i.name)];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const cols = 8;
  const tileW = 138;
  const tileH = 92;
  const gapX = 15;
  const gapY = 14;
  const startX = 36;
  const startY = 64;

  const tiles = items.map((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gapX);
    const y = startY + r * (tileH + gapY);
    const delay = (idx * 0.08).toFixed(2);
    const iconSvg = getIconMarkup(item.icon, theme.text, 28);

    return `
      <g class="tile-flip" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <g transform="translate(${x + tileW / 2 - 14}, ${y + 18})">
          ${iconSvg}
        </g>
        <text x="${x + tileW / 2}" y="${y + 72}" font-size="13" font-weight="700" text-anchor="middle" class="text-primary">${escapeXml(item.name)}</text>
      </g>
    `;
  });

  const extraCss = `
    .tile-flip {
      transform-box: fill-box;
      transform-origin: center;
      animation: tileFlip ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes tileFlip {
      0% { opacity: 0; transform: scaleX(0.15); }
      6% { opacity: 1; transform: scaleX(1.04); }
      9%, 84% { opacity: 1; transform: scaleX(1); }
      91%, 100% { opacity: 0; transform: scaleX(0.15); }
    }
  `;

  const body = `
    <rect x="36" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="60" y="36" font-size="15" font-weight="700" class="text-secondary">TECH STACK</text>
    ${tiles.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds });
}

async function renderStatsCard(ghData, theme, cycleSeconds) {
  const width = 630;
  const height = 320;
  const metrics = [
    { label: 'Commits', value: ghData.stats.commits },
    { label: 'PRs', value: ghData.stats.prs },
    { label: 'Issues', value: ghData.stats.issues },
    { label: 'Stars', value: ghData.stats.stars },
    { label: 'Repos', value: ghData.stats.repos },
  ];

  const textSamples = [
    'GITHUB STATS',
    'Sample data',
    ...metrics.flatMap((m) => [m.label, String(m.value)]),
  ];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const maxBlocks = 10;
  const blockW = 64;
  const blockH = 14;
  const blockGap = 4;
  const baseY = 258;
  const startX = 64;
  const colStep = 108;

  const towers = metrics.map((m, cIdx) => {
    const x = startX + cIdx * colStep;
    const count = m.value <= 0 ? 0 : Math.min(maxBlocks, Math.max(1, Math.ceil(Math.log10(m.value + 1) * 3)));
    const blocks = [];

    for (let b = 0; b < count; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const delay = (cIdx * 0.14 + b * 0.06).toFixed(2);
      blocks.push(
        `<rect class="block-drop" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay}s"/>`
      );
    }

    if (count === 0) {
      const y = baseY - (blockH + blockGap);
      blocks.push(
        `<rect class="block-drop" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[0]}" style="animation-delay:${(cIdx * 0.14).toFixed(2)}s"/>`
      );
    }

    const topY = baseY - Math.max(1, count) * (blockH + blockGap) - 10;
    const numDelay = (cIdx * 0.14 + Math.max(1, count) * 0.06).toFixed(2);

    return `
      ${blocks.join('\n      ')}
      <text class="sq-pop" x="${x + blockW / 2}" y="${topY}" font-size="16" font-weight="700" text-anchor="middle" fill="${theme.text}" style="animation-delay:${numDelay}s">${escapeXml(String(m.value))}</text>
      <text x="${x + blockW / 2}" y="286" font-size="13" text-anchor="middle" class="text-secondary">${escapeXml(m.label)}</text>
    `;
  });

  const extraCss = `
    .block-drop {
      transform-box: fill-box;
      transform-origin: center;
      animation: blockDrop ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes blockDrop {
      0% { opacity: 0; transform: translateY(-24px) scale(0.8); }
      7%, 84% { opacity: 1; transform: translateY(0) scale(1); }
      91%, 100% { opacity: 0; transform: translateY(8px) scale(0.8); }
    }
  `;

  const sampleBadge = ghData.isSample
    ? `<rect x="494" y="20" width="108" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}"/><text x="548" y="35" font-size="11" text-anchor="middle" class="text-secondary">Sample data</text>`
    : '';

  const body = `
    <rect x="28" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="52" y="36" font-size="15" font-weight="700" class="text-secondary">GITHUB STATS</text>
    ${sampleBadge}
    ${towers.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds });
}

async function renderLanguagesCard(ghData, theme, cycleSeconds) {
  const width = 630;
  const height = 320;

  const rawLangs = ghData.languages.length ? ghData.languages : [{ name: 'Other', size: 1 }];
  const totalSize = rawLangs.reduce((acc, l) => acc + l.size, 0) || 1;

  // Group into top 5 + Other if more than 5
  let top = rawLangs.slice(0, 5).map((l) => ({
    name: l.name,
    pct: Math.round((l.size / totalSize) * 100),
  }));
  if (rawLangs.length > 5) {
    const restSize = rawLangs.slice(5).reduce((acc, l) => acc + l.size, 0);
    const restPct = Math.round((restSize / totalSize) * 100);
    if (restPct > 0) {
      top.push({ name: 'Other', pct: restPct });
    }
  }
  top = top.filter((l) => l.pct > 0);
  // Normalize to sum exactly to 100 squares
  let sum = top.reduce((a, b) => a + b.pct, 0);
  if (top.length > 0 && sum !== 100) {
    top[0].pct += 100 - sum;
  }

  const palette = [
    theme.squares[4],
    theme.squares[3],
    theme.squares[2],
    theme.squares[1],
    theme.secondaryText,
    theme.squares[0],
  ];

  const cells = [];
  top.forEach((lang, idx) => {
    const color = palette[idx % palette.length];
    lang.color = color;
    for (let k = 0; k < lang.pct; k++) {
      cells.push(color);
    }
  });

  const textSamples = [
    'LANGUAGES',
    'Sample data',
    ...top.flatMap((l) => [l.name, `${l.pct}%`]),
  ];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const sqSize = 18;
  const sqGap = 4;
  const sqStep = sqSize + sqGap;
  const gridX = 32;
  const gridY = 66;

  const gridSquares = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const delay = (i * 0.014).toFixed(2);
    gridSquares.push(
      `<rect class="sq-pop" x="${gridX + c * sqStep}" y="${gridY + r * sqStep}" width="${sqSize}" height="${sqSize}" rx="3.5" fill="${cells[i] || theme.squares[0]}" style="animation-delay:${delay}s"/>`
    );
  }

  const legendItems = top.map((l, idx) => {
    const ly = 84 + idx * 34;
    return `
      <rect x="292" y="${ly - 12}" width="14" height="14" rx="3" fill="${l.color}" stroke="${theme.border}" stroke-width="0.8"/>
      <text x="316" y="${ly}" font-size="14" font-weight="700" class="text-primary">${escapeXml(l.name)}</text>
      <text x="592" y="${ly}" font-size="14" text-anchor="end" class="text-secondary">${l.pct}%</text>
    `;
  });

  const sampleBadge = ghData.isSample
    ? `<rect x="494" y="20" width="108" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}"/><text x="548" y="35" font-size="11" text-anchor="middle" class="text-secondary">Sample data</text>`
    : '';

  const body = `
    <rect x="28" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="52" y="36" font-size="15" font-weight="700" class="text-secondary">LANGUAGES</text>
    ${sampleBadge}
    ${gridSquares.join('\n    ')}
    ${legendItems.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss: '', body, cycleSeconds });
}

function computeStreaks(calendar) {
  const days = [];
  for (const week of calendar.weeks || []) {
    for (const day of week.contributionDays || []) {
      days.push(day);
    }
  }

  let longest = 0;
  let longestStart = '';
  let longestEnd = '';
  let longestDates = new Set();

  let run = 0;
  let runStart = '';
  let runDates = [];

  for (const d of days) {
    if (d.contributionCount > 0) {
      if (run === 0) runStart = d.date;
      run += 1;
      runDates.push(d.date);
      if (run > longest) {
        longest = run;
        longestStart = runStart;
        longestEnd = d.date;
        longestDates = new Set(runDates);
      }
    } else {
      run = 0;
      runDates = [];
    }
  }

  // Current streak (from latest day backwards, allowing today to be 0 if yesterday was active)
  let current = 0;
  let currentStart = '';
  let currentEnd = '';
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  while (idx >= 0 && days[idx].contributionCount > 0) {
    if (current === 0) currentEnd = days[idx].date;
    currentStart = days[idx].date;
    current += 1;
    idx -= 1;
  }

  const firstDate = days[0]?.date || '';
  const lastDate = days[days.length - 1]?.date || '';

  return {
    total: calendar.totalContributions || 0,
    totalRange: firstDate && lastDate ? `${firstDate} -> ${lastDate}` : '',
    current,
    currentRange: current > 0 ? `${currentStart} -> ${currentEnd}` : 'No active streak',
    longest,
    longestRange: longest > 0 ? `${longestStart} -> ${longestEnd}` : 'None',
    longestDates,
  };
}

async function renderStreakCard(ghData, theme, cycleSeconds) {
  const width = 1280;
  const height = 300;
  const streaks = computeStreaks(ghData.calendar);

  const textSamples = [
    'CONTRIBUTION STREAK',
    'Total Contributions',
    'Current Streak',
    'Longest Streak',
    'Sample data',
    `${streaks.total}`,
    `${streaks.current} days`,
    `${streaks.longest} days`,
    streaks.totalRange,
    streaks.currentRange,
    streaks.longestRange,
  ];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  const weeks = ghData.calendar.weeks || [];
  const startX = 36;
  const startY = 82;
  const sqSize = 13;
  const sqGap = 3;
  const step = sqSize + sqGap;

  const orderedLongestDates = Array.from(streaks.longestDates);
  const longestIndexMap = new Map(orderedLongestDates.map((d, i) => [d, i]));

  const graphSquares = [];
  weeks.forEach((week, wIdx) => {
    (week.contributionDays || []).forEach((day, dIdx) => {
      const x = startX + wIdx * step;
      const y = startY + dIdx * step;
      const lvl = levelMap[day.contributionLevel] ?? (day.contributionCount > 0 ? 2 : 0);
      const baseDelay = ((wIdx / Math.max(1, weeks.length)) * 0.9).toFixed(2);
      graphSquares.push(
        `<rect class="sq-pop" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.squares[lvl]}" style="animation-delay:${baseDelay}s"/>`
      );

      if (longestIndexMap.has(day.date)) {
        const sIdx = longestIndexMap.get(day.date);
        const streakDelay = (1.1 + (sIdx / Math.max(1, orderedLongestDates.length)) * 1.4).toFixed(2);
        graphSquares.push(
          `<rect class="streak-lit" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.squares[4]}" stroke="${theme.text}" stroke-width="1" style="animation-delay:${streakDelay}s"/>`
        );
      }
    });
  });

  const extraCss = `
    .streak-lit {
      transform-box: fill-box;
      transform-origin: center;
      animation: streakLit ${cycleSeconds}s ease-in-out infinite both;
    }
    @keyframes streakLit {
      0%, 5% { opacity: 0; transform: scale(0.5); }
      10% { opacity: 1; transform: scale(1.18); }
      13%, 84% { opacity: 1; transform: scale(1); }
      91%, 100% { opacity: 0; transform: scale(0.5); }
    }
  `;

  const statBlocks = [
    { label: 'Total Contributions', value: String(streaks.total), sub: streaks.totalRange, y: 74 },
    { label: 'Current Streak', value: `${streaks.current} days`, sub: streaks.currentRange, y: 146 },
    { label: 'Longest Streak', value: `${streaks.longest} days`, sub: streaks.longestRange, y: 218 },
  ];

  const statsMarkup = statBlocks.map(
    (s) => `
    <rect x="914" y="${s.y - 16}" width="330" height="58" rx="9" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    <text x="932" y="${s.y + 4}" font-size="12" class="text-secondary">${escapeXml(s.label)}</text>
    <text x="1226" y="${s.y + 10}" font-size="20" font-weight="700" text-anchor="end" fill="${theme.squares[4]}">${escapeXml(s.value)}</text>
    <text x="932" y="${s.y + 28}" font-size="11" class="text-secondary">${escapeXml(s.sub)}</text>
  `
  );

  const sampleBadge = ghData.isSample
    ? `<rect x="1136" y="20" width="108" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}"/><text x="1190" y="35" font-size="11" text-anchor="middle" class="text-secondary">Sample data</text>`
    : '';

  const body = `
    <rect x="36" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="60" y="36" font-size="15" font-weight="700" class="text-secondary">CONTRIBUTION STREAK</text>
    ${sampleBadge}
    ${graphSquares.join('\n    ')}
    ${statsMarkup.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss, body, cycleSeconds });
}

async function renderProjectsHeaderCard(theme, cycleSeconds) {
  const width = 1280;
  const height = 74;
  const fontCss = await buildFontCss(['FEATURED PROJECTS'], ASSETS_DIR);

  const squares = [];
  for (let i = 0; i < 12; i++) {
    const shade = theme.squares[i % 5];
    const delay = (i * 0.06).toFixed(2);
    squares.push(
      `<rect class="sq-pop" x="${1020 + i * 18}" y="30" width="14" height="14" rx="3" fill="${shade}" style="animation-delay:${delay}s"/>`
    );
  }

  const body = `
    <rect x="36" y="30" width="14" height="14" rx="3" fill="${theme.squares[3]}"/>
    <text x="60" y="42" font-size="16" font-weight="700" class="text-primary">FEATURED PROJECTS</text>
    ${squares.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss: '', body, cycleSeconds });
}

async function renderProjectCard(project, index, theme, cycleSeconds) {
  const width = 630;
  const height = 230;
  const descLines = wrapText(project.description, 58, 3);
  const textSamples = [
    project.name,
    project.language,
    ...descLines,
    ...project.tags,
  ];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  // Decorative mini-square bar at top-right
  const miniSquares = [1, 2, 3, 4].map((lvl, i) => {
    const delay = (index * 0.12 + i * 0.07).toFixed(2);
    return `<rect class="sq-pop" x="${532 + i * 18}" y="28" width="12" height="12" rx="2.5" fill="${theme.squares[lvl]}" style="animation-delay:${delay}s"/>`;
  });

  const descMarkup = descLines.map(
    (line, i) =>
      `<text x="30" y="${84 + i * 24}" font-size="14" class="text-secondary">${escapeXml(line)}</text>`
  );

  let tagX = 148;
  const tagMarkup = project.tags.slice(0, 3).map((tag) => {
    const w = tag.length * 8.2 + 20;
    const markup = `
      <rect x="${tagX}" y="172" width="${w}" height="26" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <text x="${tagX + w / 2}" y="189" font-size="12" text-anchor="middle" class="text-secondary">${escapeXml(tag)}</text>
    `;
    tagX += w + 10;
    return markup;
  });

  const body = `
    <rect x="30" y="28" width="14" height="14" rx="3" fill="${theme.squares[4]}"/>
    <text x="54" y="41" font-size="20" font-weight="700" class="text-primary">${escapeXml(project.name)}</text>
    ${miniSquares.join('\n    ')}
    ${descMarkup.join('\n    ')}
    <rect x="30" y="178" width="12" height="12" rx="3" fill="${theme.squares[3]}"/>
    <text x="50" y="189" font-size="13" font-weight="700" class="text-primary">${escapeXml(project.language)}</text>
    ${tagMarkup.join('\n    ')}
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss: '', body, cycleSeconds });
}

async function renderLinkCard(link, index, theme, cycleSeconds) {
  const width = 305;
  const height = 84;
  const textSamples = [link.label, link.handle];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);
  const iconSvg = getIconMarkup(link.icon, theme.text, 24);
  const delay = (index * 0.1).toFixed(2);

  const body = `
    <g class="sq-pop" style="animation-delay:${delay}s">
      <rect x="18" y="20" width="44" height="44" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <g transform="translate(28, 30)">
        ${iconSvg}
      </g>
    </g>
    <text x="76" y="38" font-size="15" font-weight="700" class="text-primary">${escapeXml(link.label)}</text>
    <text x="76" y="58" font-size="12" class="text-secondary">${escapeXml(link.handle)}</text>
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss: '', body, cycleSeconds });
}

async function renderFooterCard(theme, cycleSeconds) {
  const width = 1280;
  const height = 110;
  const textSamples = ['$ git push origin main', 'Everything up-to-date'];
  const fontCss = await buildFontCss(textSamples, ASSETS_DIR);

  const totalSquares = 36;
  const barX = 36;
  const barY = 58;
  const sqSize = 16;
  const sqGap = 4;
  const sqStep = sqSize + sqGap;

  const barSquares = [];
  for (let i = 0; i < totalSquares; i++) {
    const shade = theme.squares[1 + Math.floor((i / totalSquares) * 4)];
    const delay = (0.1 + i * 0.04).toFixed(2);
    barSquares.push(
      `<rect class="sq-pop" x="${barX + i * sqStep}" y="${barY}" width="${sqSize}" height="${sqSize}" rx="3" fill="${shade}" style="animation-delay:${delay}s"/>`
    );
  }

  const doneDelay = (0.1 + totalSquares * 0.04 + 0.15).toFixed(2);
  const body = `
    <rect x="36" y="24" width="12" height="12" rx="2.5" fill="${theme.squares[3]}"/>
    <text x="58" y="35" font-size="15" font-weight="700" class="text-primary">$ git push origin main</text>
    ${barSquares.join('\n    ')}
    <text class="sq-pop" x="1240" y="72" font-size="15" font-weight="700" text-anchor="end" fill="${theme.squares[4]}" style="animation-delay:${doneDelay}s">Everything up-to-date</text>
  `;

  return baseSvgShell({ width, height, theme, fontCss, extraCss: '', body, cycleSeconds });
}

function buildPicture(name, alt, widthAttr) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />
  <img src="profile/cards/${name}-light.svg" alt="${escapeXml(alt)}" width="${widthAttr}" />
</picture>`;
}

function buildReadme(config) {
  const projectPairs = [];
  for (let i = 0; i < config.projects.length; i += 2) {
    const pair = config.projects.slice(i, i + 2).map((p, offset) => {
      const idx = i + offset + 1;
      return `<a href="${p.url}">\n${buildPicture(`project-${idx}`, `${p.name} — ${p.description}`, '49%')}\n</a>`;
    });
    projectPairs.push(`<p align="center">\n${pair.join('\n')}\n</p>`);
  }

  const linkButtons = config.links
    .map(
      (l, idx) =>
        `<a href="${l.url}">\n${buildPicture(`link-${idx + 1}`, `${l.label}: ${l.handle}`, '23%')}\n</a>`
    )
    .join('\n');

  return `<p align="center">
${buildPicture('header', `${config.headerName} — ${config.role}`, '100%')}
</p>

<p align="center">
${buildPicture('about', 'Git log timeline of recent work and milestones', '100%')}
</p>

<p align="center">
${buildPicture('stack', `Tech stack: ${config.stack.map((s) => s.name).join(', ')}`, '100%')}
</p>

<p align="center">
${buildPicture('stats', 'GitHub stats: commits, pull requests, issues, stars, and repositories', '49%')}
${buildPicture('languages', 'Most used programming languages', '49%')}
</p>

<p align="center">
${buildPicture('streak', 'GitHub contribution graph and streak statistics', '100%')}
</p>

<p align="center">
${buildPicture('projects-header', 'Featured Projects', '100%')}
</p>

${projectPairs.join('\n\n')}

<p align="center">
${linkButtons}
</p>

<p align="center">
${buildPicture('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const cycleSeconds = config.animation?.cycleSeconds ?? 12;

  let ghData;
  try {
    ghData = JSON.parse(await fs.readFile(DATA_PATH, 'utf8'));
    ghData.isSample = false;
  } catch {
    ghData = getSampleGitHubData(config.username);
  }

  const portraitGrid = await getPortraitGrid(config.avatar, config.avatarCrop);
  await fs.mkdir(CARDS_DIR, { recursive: true });

  for (const mode of ['light', 'dark']) {
    const theme = config.colors[mode];
    const outputs = [
      ['header', await renderHeaderCard(config, portraitGrid, theme, mode, cycleSeconds)],
      ['about', await renderAboutCard(config, theme, cycleSeconds)],
      ['stack', await renderStackCard(config, theme, cycleSeconds)],
      ['stats', await renderStatsCard(ghData, theme, cycleSeconds)],
      ['languages', await renderLanguagesCard(ghData, theme, cycleSeconds)],
      ['streak', await renderStreakCard(ghData, theme, cycleSeconds)],
      ['projects-header', await renderProjectsHeaderCard(theme, cycleSeconds)],
      ['footer', await renderFooterCard(theme, cycleSeconds)],
    ];

    for (let i = 0; i < config.projects.length; i++) {
      outputs.push([
        `project-${i + 1}`,
        await renderProjectCard(config.projects[i], i, theme, cycleSeconds),
      ]);
    }

    for (let i = 0; i < config.links.length; i++) {
      outputs.push([
        `link-${i + 1}`,
        await renderLinkCard(config.links[i], i, theme, cycleSeconds),
      ]);
    }

    for (const [name, svg] of outputs) {
      await fs.writeFile(path.join(CARDS_DIR, `${name}-${mode}.svg`), svg, 'utf8');
    }
  }

  const readme = buildReadme(config);
  await fs.writeFile(README_PATH, readme, 'utf8');
  console.log(`Rendered ${config.projects.length + config.links.length + 8} cards (light & dark) to ${CARDS_DIR} and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
