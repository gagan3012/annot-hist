const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const rootDir = join(__dirname, '..');
const read = (file) => readFileSync(join(rootDir, file), 'utf8');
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
const scripts = [introScript, `/*\n${yamlLicense}\n*/\n${yamlBrowser}`, read('src/shared/schema.js'), read('src/shared/workflow.js'), read('src/client/cycles.js'), read('src/client/wp3.js'), read('src/shared/text-import.js'), read('src/client/import-dialog.js'), read('src/shared/agreement.js'),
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
  .replace('<!-- INLINE_SCRIPTS -->', () => scripts);

if (process.env.HISTOBIAS_PAGES === '1') {
  require('node:fs').mkdirSync(join(rootDir,'dist'),{recursive:true});
  writeFileSync(join(rootDir,'dist/template.html'), html);
} else writeFileSync(join(rootDir, 'index.html'), html);
