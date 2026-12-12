// Resolves the APP env var (set by run.js) into what the config and tests need.
const path = require('node:path');
const fs = require('node:fs');
const PORT = 4173;
const app = process.env.APP || path.resolve(__dirname, '../index.html');
const isUrl = /^https?:\/\//i.test(app);
if (!isUrl && !fs.existsSync(app)) throw new Error(`Page not found: ${app}`);
const repo = path.resolve(__dirname, '..');
const label = isUrl ? app.replace(/^https?:\/\//i, '') : path.relative(repo, app);
module.exports = {
  isUrl,
  dir: isUrl ? null : path.dirname(app),
  port: PORT,
  url: isUrl ? app : `http://localhost:${PORT}/${encodeURIComponent(path.basename(app))}`,
  // Baseline file name, e.g. "index-html" or "bridge-public-index-html".
  name: label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase(),
};
