const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const rootDir = join(__dirname, '..');
const read = (file) => readFileSync(join(rootDir, file), 'utf8');
const exists = file=>require('node:fs').existsSync(join(rootDir,file));
const corpusRoot = 'dist/full-ppc/'+(process.env.PPC_DRAW||'draw-2027-2000');
const useCorpus = !process.env.PPC_PILOT && ['de','en','it','pl','tr'].every(lang=>exists(corpusRoot+'/index-'+lang+'.json') && exists(corpusRoot+'/ppc-'+lang+'.json'));
const corpusPath = lang=>useCorpus ? corpusRoot+'/ppc-'+lang+'.json' : lang==='de'?'dist/bundestag.json':'dist/ppc-'+lang+'.json';
const hostedOrigin = process.env.HISTOBIAS_ORIGIN || '';
if (hostedOrigin) {
  const url = new URL(hostedOrigin);
  if (url.protocol !== 'https:' || url.origin !== hostedOrigin) {
    throw new Error('HISTOBIAS_ORIGIN must be the exact HTTPS origin without a trailing slash.');
  }
}
const yamlPackage = dirname(require.resolve('js-yaml/package.json'));
const yamlLicense = readFileSync(join(yamlPackage, 'LICENSE'), 'utf8');
const yamlBrowser = readFileSync(require.resolve('js-yaml/browser'), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/m, '');
const ppcCsv = JSON.stringify(read('ppc-german-sample.csv')).replace(/</g, '\\u003c');
const introRoot = dirname(require.resolve('intro.js'));
const introAsset = (path) => readFileSync(join(introRoot, path), 'utf8').replace(/^(?:\/\/|\/\*)# sourceMappingURL=.*$/gm, '');
const introScript = `/*\n${introAsset('license.md')}\n*/\n${introAsset('minified/intro.min.js')}`;
const matrixRoot=dirname(require.resolve('ml-matrix'));
const researchSource=`/*\n${readFileSync(join(matrixRoot,'LICENSE'),'utf8')}\n*/\n${readFileSync(join(matrixRoot,'matrix.umd.js'),'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm,'')}\n${read('src/shared/research.js')}`;
const scripts = [introScript, `/*\n${yamlLicense}\n*/\n${yamlBrowser}`, read('src/shared/schema.js'), read('src/shared/workflow.js'), read('src/client/cycles.js'), read('src/client/wp3.js'), read('src/shared/text-import.js'), read('src/client/import-dialog.js'), read('src/shared/agreement.js'), read('src/client/evaluation.js'),
  researchSource,
  read('src/shared/sampling.js'), read('src/shared/hybrid.js'), read('src/client/sampling.js'),
  read('src/shared/dashboard.js'),
  `const benchmarkCsv=${JSON.stringify(read('results/c1-ppc/coverage.csv').replace(/\r\n/g,'\n')).replace(/</g,'\\u003c')};\n${read('src/client/dashboard.js')}`,
  `const guidelineSections = ${process.env.HISTOBIAS_PAGES === '1' ? 'window.histoCloud.guidelines' : (require('node:fs').existsSync(join(rootDir, 'guidelines-v1.5.json')) ? read('guidelines-v1.5.json').replace(/</g, '\\u003c') : '[]')};\nconst configuredHostedOrigin = ${JSON.stringify(hostedOrigin)};\nconst ppcSampleCsv = ${ppcCsv};\n${read('src/client/app.js')}`]
  .map((source) => `<script>\n${source}\n</script>`).join('\n');
// Include fonts and their licenses in each standalone assignment.
const fonts = [['inter', 'Inter'], ['source-serif-4', 'Source Serif 4']].map(([id, name]) => {
  const root = dirname(require.resolve(`@fontsource-variable/${id}/package.json`));
  const file = readFileSync(join(root, 'files', `${id}-latin-wght-normal.woff2`));
  return `/* ${readFileSync(join(root, 'LICENSE'), 'utf8')} */
@font-face { font-family: "${name}"; font-weight: 200 900; font-display: swap; src: url(data:font/woff2;base64,${file.toString('base64')}) format("woff2"); }`;
}).join('\n');
const html = read('src/client/workspace.html')
  .replace('<meta http-equiv="refresh" content="0;url=../../index.html">', '')
  .replace('<!-- INLINE_STYLES -->', () => `<style>\n${fonts}\n${introAsset('minified/introjs.min.css')}\n${read('src/client/styles.css')}\n</style>`)
  .replace('<!-- INLINE_SCRIPTS -->', () => {
    const pilot = process.env.HISTOBIAS_PAGES === '1' ? '' : ['pool','en','it','pl','tr'].map(type=>{
      const file = corpusPath(type==='pool'?'de':type);
      if (!require('node:fs').existsSync(join(rootDir,file))) return '';
      let source=read(file);
      if (useCorpus) {
        const {pool,language,revision,rows,shards,seed,budget}=JSON.parse(source);
        source=JSON.stringify({pool,windows:[],frame:{language,revision,rows,shards:shards.length,seed,budget}});
      }
      return `<script type="application/json" id="pilot-${type}">${source.replace(/</g,'\\u003c')}</script>`;
    }).join('');
    const indexes = {};
    if (pilot) for (const lang of ['de','en','it','pl','tr']) {
      const data = corpusPath(lang);
      const file = (useCorpus?corpusRoot:'dist')+'/index-'+lang+'.json';
      if (!require('node:fs').existsSync(join(rootDir,file)) || !require('node:fs').existsSync(join(rootDir,data))) continue;
      const index = JSON.parse(read(file));
      if (index.digest === require('node:crypto').createHash('sha256').update(read(data)).digest('hex')) indexes[lang]=index;
    }
    const vectors = pilot ? `<script type="application/json" id="pilot-index">${JSON.stringify(indexes).replace(/</g,'\\u003c')}</script>` : '';
    const expanded=pilot&&useCorpus ? Object.keys(indexes).map(lang=>{
      const dir='dist/full-ppc/draw-2027-10000';
      if(!exists(dir+'/ppc-'+lang+'.json')||!exists(dir+'/index-'+lang+'.json')) return '';
      const {blob}=require('./pack-supabase-ppc.cjs').pack(join(rootDir,dir),lang,true);
      return '<script type="application/json" id="pilot-large-'+lang+'">'+blob.toString('base64')+'</script>';
    }).join(''):'';
    return pilot + vectors + expanded + scripts;
  });

if (process.env.HISTOBIAS_PAGES === '1') {
  require('node:fs').mkdirSync(join(rootDir,'dist'),{recursive:true});
  writeFileSync(join(rootDir,'dist/template.html'), html);
} else writeFileSync(join(rootDir, 'index.html'), html);
