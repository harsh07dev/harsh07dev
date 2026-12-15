import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>harsh07dev — Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #e9e4e0;
      color: #1f2328;
    }
    .controls {
      max-width: 1840px;
      margin: 0 auto 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .grid {
      max-width: 1840px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(896px, 1fr));
      gap: 24px;
    }
    .panel {
      border-radius: 12px;
      padding: 20px;
      width: 896px;
      margin: 0 auto;
    }
    .panel.light {
      background: #ffffff;
      border: 1px solid #d0d7de;
      color: #1f2328;
    }
    .panel.dark {
      background: #0d1117;
      border: 1px solid #30363d;
      color: #e6edf3;
    }
    .panel h2 {
      margin: 0 0 16px;
      font-size: 14px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      opacity: 0.75;
    }
    .stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 1.5%;
    }
    .row.links {
      gap: 2%;
    }
    img {
      display: block;
      height: auto;
    }
    .full img { width: 100%; }
    .half { width: 49%; }
    .half img { width: 100%; }
    .quarter { width: 23.5%; }
    .quarter img { width: 100%; }
  </style>
</head>
<body>
  <div class="controls">
    <strong>GitHub Profile README Preview (896px README width)</strong>
    <span>Reload page to restart CSS animations</span>
  </div>
  <div class="grid">
    <section class="panel light">
      <h2>Light Mode</h2>
      <div class="stack" data-mode="light"></div>
    </section>
    <section class="panel dark">
      <h2>Dark Mode</h2>
      <div class="stack" data-mode="dark"></div>
    </section>
  </div>
  <script>
    function renderStack(container, mode) {
      const card = (name) => \`profile/cards/\${name}-\${mode}.svg\`;
      container.innerHTML = \`
        <div class="full"><img src="\${card('header')}" alt="Header" /></div>
        <div class="full"><img src="\${card('about')}" alt="About" /></div>
        <div class="full"><img src="\${card('stack')}" alt="Stack" /></div>
        <div class="row">
          <div class="half"><img src="\${card('stats')}" alt="Stats" /></div>
          <div class="half"><img src="\${card('languages')}" alt="Languages" /></div>
        </div>
        <div class="full"><img src="\${card('streak')}" alt="Streak" /></div>
        <div class="full"><img src="\${card('projects-header')}" alt="Featured Projects" /></div>
        <div class="row">
          <div class="half"><img src="\${card('project-1')}" alt="ChatDesk" /></div>
          <div class="half"><img src="\${card('project-2')}" alt="MiniCert" /></div>
        </div>
        <div class="row">
          <div class="half"><img src="\${card('project-3')}" alt="PUNARNIRMAN" /></div>
          <div class="half"><img src="\${card('project-4')}" alt="Smriti_SIH" /></div>
        </div>
        <div class="row links">
          <div class="quarter"><img src="\${card('link-1')}" alt="Discord" /></div>
          <div class="quarter"><img src="\${card('link-2')}" alt="GitHub" /></div>
          <div class="quarter"><img src="\${card('link-3')}" alt="LinkedIn" /></div>
          <div class="quarter"><img src="\${card('link-4')}" alt="Email" /></div>
        </div>
        <div class="full"><img src="\${card('footer')}" alt="Footer" /></div>
      \`;
    }
    document.querySelectorAll('.stack[data-mode]').forEach((el) => {
      renderStack(el, el.dataset.mode);
    });
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
    return;
  }

  if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
    const filePath = path.join(ROOT_DIR, urlPath);
    try {
      const content = await fs.readFile(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(content);
      return;
    } catch {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://localhost:${PORT}`);
});
