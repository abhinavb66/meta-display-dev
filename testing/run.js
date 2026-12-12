// Usage: npm test -- [page path or URL] [extra playwright args]. Default: the repo's starter index.html.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const [arg = path.join(__dirname, '../index.html'), ...rest] = process.argv.slice(2);
const isUrl = /^https?:\/\//i.test(arg);
// npm runs this from testing/; resolve paths against where the user typed the command.
const app = isUrl ? arg : path.resolve(process.env.INIT_CWD || process.cwd(), arg);
const r = spawnSync('npx', ['playwright', 'test', ...rest], { stdio: 'inherit', shell: true, env: { ...process.env, APP: app } });
process.exit(r.status ?? 1);
