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
// Preserve individual script boundaries (the PCA worker reads currentScript).
const sources=[];
const shell=read('dist/template.html').replace(/<script>([\s\S]*?)<\/script>/g,(_,source)=>{
  sources.push(source.replace(/\r\n/g,'\n'));
  return '';
});
if(!sources.at(-1)?.startsWith('\nconst guidelineSections'))throw Error('Missing workspace entry point');
const bundle=JSON.stringify(sources);
const asset='workspace-'+require('node:crypto').createHash('sha256').update(bundle).digest('hex').slice(0,16)+'.json';
fs.writeFileSync(path.join(rootDir,'dist',asset),bundle);
const page = shell.replace('<body>', () => `<body class="signed-out">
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
  .replace('</body>', () => `<script>${sdk}\n</script><script>
    const workspaceAsset=${JSON.stringify(asset)};
    ${read('src/supabase/browser.js')}
    startCloud(${JSON.stringify(url)},${JSON.stringify(key)});
    document.querySelector('#access-form button').disabled=false;
  </script></body>`);

fs.writeFileSync(path.join(rootDir, 'dist/index.html'), page);

fs.mkdirSync(path.join(rootDir,'dist/setup_data'),{recursive:true});
fs.writeFileSync(path.join(rootDir,'dist/setup_data/index.html'),page);
