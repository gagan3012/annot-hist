// Build the signed-out Pages shell separately so offline copies and RRZE stay independent.
const fs = require('node:fs');
const path = require('node:path');
const url = process.env.HISTOBIAS_SUPABASE_URL;
const key = process.env.HISTOBIAS_SUPABASE_PUBLISHABLE_KEY;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url || '') || !/^sb_publishable_[\w-]+$/.test(key || '')) {
  throw Error('Set the Supabase HTTPS URL and sb_publishable_ key. No secret keys are accepted.');
}
process.env.HISTOBIAS_PAGES = '1';
require('./build-offline.cjs');
const sdk = fs.readFileSync(path.join(path.dirname(require.resolve('@supabase/supabase-js')), 'umd/supabase.js'),'utf8');
const rootDir = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(rootDir, file), 'utf8');
const page = read('dist/template.html').replace('<body>', () => `<body class="signed-out">
  <section id="access" class="panel">
    <div class="brand"><div class="mark">H</div>HistoBias <span>Annotation Lab</span></div>
    <h1 id="access-title">Organizer sign in</h1>
    <p class="hint" id="access-help">Manage source texts, assignments and responses. Annotators can open their personal assignment link.</p>
    <form id="access-form" method="post">
      <label class="field">Email<input name="email" type="email" autocomplete="username" required autofocus></label>
      <label class="field">Password<input type="password" name="password" required autocomplete="current-password"></label>
      <button class="primary" type="submit" disabled>Sign in</button>
    </form>
    <p role="status" id="access-status"></p>
  </section>`)
  .replace('<script>\nconst guidelineSections', '<script type="text/plain" id="workspace-script">\nconst guidelineSections')
  .replace('</body>', () => `<script>${sdk}\n</script><script>
    ${read('src/supabase/browser.js')}
    startCloud(${JSON.stringify(url)},${JSON.stringify(key)});
    document.querySelector('#access-form button').disabled=false;
  </script></body>`);
if (!page.includes('id="workspace-script"')) throw Error('Missing deferred workspace');

fs.writeFileSync(path.join(rootDir, 'dist/index.html'), page);

fs.mkdirSync(path.join(rootDir,'dist/setup_data'),{recursive:true});
fs.writeFileSync(path.join(rootDir,'dist/setup_data/index.html'),page);
