import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import workflow from '../shared/workflow.js';
import schemas from '../shared/schema.js';
import { openHostedStore, subjectKey, workspaceKey } from './hosted-store.mjs';

const {validCyclePlan, workflowOrders, normalizeWorkflowDirection} = workflow;
const {defaultSchema, parseSchema, sentenceSpanSchema} = schemas;

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const assignmentRoute = /^\/a\/([\da-f-]{36})(\/api\/state)?$/;
const workflowDirections = new Set(Object.keys(workflowOrders));
const responseRoute = /^\/api\/assignments\/([\da-f-]{36})\/responses$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = (email) => typeof email === 'string' ? email.trim().toLowerCase() : '';
const object = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const encode = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));

export function accessVerifier(keys, {issuer, audience}) {
  return async (token) => {
    const {payload} = await jwtVerify(token, keys, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['iss', 'aud', 'sub', 'exp'],
    });
    const email = normalizeEmail(payload.email);
    if (payload.type !== 'app' || !emailPattern.test(email) || typeof payload.sub !== 'string' || !payload.sub) {
      throw new Error('A signed user identity is required.');
    }
    return {email, subject: payload.sub};
  };
}

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, {'Content-Type': type});
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function bodyJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) throw Object.assign(new Error('Expected JSON.'), {status: 415});
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES) throw Object.assign(new Error('Upload is too large.'), {status: 413});
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      request.resume();
      throw Object.assign(new Error('Upload is too large.'), {status: 413});
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON.'), {status: 400}); }
}

function validPassage(passage) {
  if (!object(passage) || typeof passage.id !== 'string' || !/^[\w-]{1,120}$/.test(passage.id) ||
      typeof passage.title !== 'string' || !passage.title.trim() || passage.title.length > 120 ||
      typeof passage.source !== 'string' || typeof passage.text !== 'string' || !passage.text.trim() ||
      ![undefined, 'line', 'sentence', 'paragraph'].includes(passage.segmentation)) return false;
  const units = passage.sampleUnits;
  if (!Array.isArray(units) || !units.length) return false;
  let previousEnd = 0;
  for (const bounds of units) {
    if (!object(bounds)) return false;
    const {start, end, paragraph, paragraphStart, paragraphEnd} = bounds;
    if (![start, end, paragraph, paragraphStart, paragraphEnd].every(Number.isSafeInteger) || paragraph < 0 ||
        paragraphStart < 0 || start < previousEnd || start < paragraphStart || start >= end || end > paragraphEnd || paragraphEnd > passage.text.length) return false;
    previousEnd = end;
  }
  return true;
}

function assignmentFrom(body) {
  if (!object(body)) return null;
  const email = normalizeEmail(body.email);
  const {name, language, sections, passages} = body;
  if (language != null && (typeof language !== 'string' || !Object.hasOwn(workflow.assignmentLanguages, language))) return null;
  const workflowDirection = normalizeWorkflowDirection(body.workflowDirection);
  const schema = body.schema ? parseSchema(body.schema) : defaultSchema;
  const categoryIds = new Set(schema?.categories.map(({id}) => id));
  if (!emailPattern.test(email) || email.length > 254 || typeof name !== 'string' || !name.trim() || name.length > 120 ||
      !workflowDirections.has(workflowDirection) || !schema ||
      !Array.isArray(sections) || !sections.length || sections.some((section) => !categoryIds.has(section)) ||
      !Array.isArray(passages) || !passages.length || !passages.every(validPassage) || new Set(passages.map(({id}) => id)).size !== passages.length) return null;
  if(workflowDirection==='screening'){
    const criteria=body.schema?.cyclePlan?.criteria;
    if(typeof criteria!=='string'||!criteria.trim()||criteria.length>1500)return null;
    schema.cyclePlan={screening:true,iteration:1,changes:'',criteria:criteria.trim(),mapping:{}};
  }
  if (workflowDirection === 'cycles' || workflowDirection === 'passes') {
    const plan = body.schema?.cyclePlan;
    if (!validCyclePlan(plan, sections)) return null;
    schema.cyclePlan = {iteration: plan.iteration, changes: plan.changes, criteria: plan.criteria?.trim(),
      ...(workflowDirection === 'passes' ? {showC2Context: plan.showC2Context !== false} : {}),
      mapping: Object.fromEntries(sections.map(id => [id, plan.mapping[id]]))};
  }
  if (typeof body.schema?.evaluation?.condition === 'string') schema.evaluation = {condition: body.schema.evaluation.condition.slice(0,80)};
  return {id: randomUUID(), email, name: name.trim(), language, workflowDirection, schema: sentenceSpanSchema(schema), sections: [...new Set(sections)], passages};
}

function stateFor(body, assignment) {
  if (!object(body?.state) || !Number.isSafeInteger(body.revision) || body.revision < 0) return null;
  const state = body.state;
  if (!object(state.readings)) return null;
  if (!assignment && (!Array.isArray(state.passages) || !state.passages.length ||
    !state.passages.every((entry) => object(entry) && typeof entry.text === 'string' && typeof entry.title === 'string' && typeof entry.source === 'string' && typeof entry.id === 'string' && entry.id.length > 0))) return null;
  const profile = {name: typeof state.profile?.name === 'string' ? state.profile.name.trim().slice(0, 100) : ''};
  if (assignment && object(state.profile?.evaluation)) profile.evaluation = state.profile.evaluation;
  const schemaDefinition = !assignment && state.schemaDefinition ? parseSchema(state.schemaDefinition) : null;
  if (!assignment && state.schemaDefinition && !schemaDefinition) return null;
  return {
    revision: body.revision + 1,
    state: {readings: state.readings, session: object(state.session) ? state.session : {}, profile,
      workflowDirection: assignment?.workflowDirection || (workflowDirections.has(normalizeWorkflowDirection(state.workflowDirection)) ? state.workflowDirection : null),
      ...(assignment ? {} : {passages: state.passages, schemaDefinition: schemaDefinition && sentenceSpanSchema(schemaDefinition), retiredLabels: Array.isArray(state.retiredLabels) ? state.retiredLabels.filter((label) => object(label) && typeof label.code === 'string' && typeof label.section === 'string' && typeof label.name === 'string' && typeof label.family === 'string' && typeof label.level === 'string').slice(0, 1000) : []})},
  };
}

function embed(html, id, value) {
  const marker = `<script id="${id}" type="application/json">`;
  if (!html.includes(`${marker}null</script>`)) throw new Error('The app template is out of date. Rebuild index.html.');
  return html.replace(`${marker}null</script>`, () => `${marker}${encode(value)}</script>`);
}

function signedInHome(email, assignments) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your HistoBias assignments</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:38rem;margin:3rem auto;padding:0 1rem}li{margin:.65rem 0}a{color:#214e83}</style><main><h1>Your HistoBias assignments</h1><p>Signed in as ${escape(email)}</p>${assignments.length ? `<ul>${assignments.map(({id, name, language}) => `<li><a href="/a/${id}">${escape(workflow.assignmentTitle(name, language))}</a></li>`).join('')}</ul>` : '<p>Your assignments will appear here when an admin creates them.</p>'}<p><a href="/cdn-cgi/access/logout">Sign out</a></p></main></html>`;
}

export async function createHostedServer({origin, adminEmails, verifyToken, dataDir, html}) {
  const storage = await openHostedStore(dataDir);
  const template = html.replace(/\r\n?/g, '\n');
  const scriptHashes = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(([, script]) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`);
  const policy = `default-src 'none'; script-src ${scriptHashes.join(' ')}; worker-src blob:; style-src 'unsafe-inline'; font-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`;
  const publicAssignment = ({id, name, language, email, sections, workflowDirection, schema}) => ({id, name, language, email, sections, passages: storage.passages(id), workflowDirection, schema});

  function workspace(response, user, path, draft, assignment) {
    const hosted = {email: user.email, statePath: `${path}/api/state`, revision: draft?.revision || 0,
      state: draft?.state ?? null};
    if (!assignment) hosted.assignments = storage.forCoordinator(user.subject);
    let page = embed(template, 'hosted-payload', hosted);
    if (assignment) page = embed(page.replace(/<script type="application\/json" id="pilot-(?:pool|review|en|it|pl|tr|index)">[^<]*<\/script>/g,''), 'assignment-payload', assignment);
    send(response, 200, page, 'text/html; charset=utf-8');
  }

  const server = createServer({headersTimeout: 10000, requestTimeout: 30000}, async (request, response) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Security-Policy', policy);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const token = request.headers['cf-access-jwt-assertion'];
    let user;
    try { if (typeof token === 'string') user = await verifyToken(token); }
    catch { /* Missing or invalid assertions fail closed. */ }
    if (!user) return send(response, 401, {error: 'Sign in through the configured Access URL.'});

    try {
      const {pathname} = new URL(request.url, origin);
      const admin = adminEmails.has(user.email);
      const method = request.method;
      if (['POST', 'PUT'].includes(method) && request.headers.origin !== origin) return send(response, 403, {error: 'Request origin is not allowed.'});
      if (method === 'GET' && ['/', '/setup_data','/setup_data/'].includes(pathname)) {
        if (admin) { response.writeHead(303, {Location: '/admin'}); return response.end(); }
        return send(response, 200, signedInHome(user.email, storage.forAnnotator(user.email)), 'text/html; charset=utf-8');
      }
      if (pathname === '/api/assignments' && method === 'POST') {
        if (!admin) return send(response, 403, {error: 'Admin access required.'});
        const assignment = assignmentFrom(await bodyJson(request));
        if (!assignment) return send(response, 400, {error: 'Enter an annotator email and select a workflow order, passages, and categories.'});
        const progress = storage.createAssignment(assignment, user.subject);
        return send(response, 201, {id: assignment.id, url: new URL(`/a/${assignment.id}`, origin).href, ...progress});
      }
      if (method === 'GET' && pathname === '/api/assignments') {
        if (!admin) return send(response, 403, {error: 'Admin access required.'});
        return send(response, 200, storage.forCoordinator(user.subject));
      }
      const responseMatch = pathname.match(responseRoute);
      if (method === 'GET' && responseMatch) {
        if (!admin) return send(response, 403, {error: 'Admin access required.'});
        const assignment = storage.assignment(responseMatch[1]);
        if (!assignment || assignment.owner !== user.subject) return send(response, 404, {error: 'Assignment not found for this coordinator.'});
        const record = storage.draft(assignment.id);
        if (!record) return send(response, 200, {assignment: publicAssignment(assignment), readings: {}});
        const details = publicAssignment(assignment);
        const readings = Object.fromEntries(details.passages.flatMap(({id}) => record.state.readings[id]?.A ? [[id, {A: record.state.readings[id].A}]] : []));
        return send(response, 200, {assignment: details, readings, profile: record.state.profile, workflowDirection: record.state.workflowDirection});
      }
      const match = pathname.match(assignmentRoute);
      const adminPath = pathname === '/admin' || pathname === '/admin/api/state';
      if (!match && !adminPath) return send(response, 404, {error: 'Page not found.'});
      if (adminPath && !admin) return send(response, 403, {error: 'Admin access required.'});

      const assignment = match ? storage.assignment(match[1]) : null;
      if (match && (!assignment || assignment.email !== user.email)) return send(response, 404, {error: 'Assignment not found for this account.'});
      const path = assignment ? `/a/${assignment.id}` : '/admin';
      const key = workspaceKey(user.subject, path);
      const subjectHash = assignment ? subjectKey(user.subject) : undefined;
      if (method === 'GET' && pathname === path) {
        const draft = assignment ? storage.resumeAssignment(assignment, key, subjectHash) : storage.workspace(key);
        if (draft?.subjectHash && draft.subjectHash !== subjectHash) return send(response, 404, {error: 'Assignment not found for this account.'});
        return workspace(response, user, path, draft, assignment && publicAssignment(assignment));
      }
      if (method === 'PUT' && pathname === `${path}/api/state`) {
        const existing = assignment && storage.draftIdentity(assignment.id);
        if (existing?.subjectHash && existing.subjectHash !== subjectHash) return send(response, 404, {error: 'Assignment not found for this account.'});
        const next = stateFor(await bodyJson(request), assignment);
        if (!next) return send(response, 400, {error: 'Invalid draft.'});
        const saved = assignment ? storage.saveAssignment(assignment, key, {...next, subjectHash}) : storage.saveWorkspace(key, next);
        if (!saved) return send(response, 409, {error: 'Another tab saved a newer draft.'});
        return send(response, 200, {revision: next.revision});
      }
      return send(response, 405, {error: 'Method not allowed.'});
    } catch (error) {
      if (error.status) return send(response, error.status, {error: error.message});
      console.error('HistoBias hosted request failed:', error.code || error.name);
      return send(response, 500, {error: 'The request could not be completed.'});
    }
  });
  server.once('close', () => storage.close());
  return server;
}

async function main() {
  const {CF_ACCESS_TEAM_URL, CF_ACCESS_AUD, HISTOBIAS_ORIGIN, HISTOBIAS_ADMIN_EMAILS} = process.env;
  const adminEmails = new Set((HISTOBIAS_ADMIN_EMAILS || '').split(',').map(normalizeEmail).filter(Boolean));
  const issuer = CF_ACCESS_TEAM_URL?.replace(/\/$/, '');
  if (!/^https:\/\/[a-z\d-]+\.cloudflareaccess\.com$/.test(issuer || '') || !CF_ACCESS_AUD || !HISTOBIAS_ORIGIN || !adminEmails.size || [...adminEmails].some((email) => !emailPattern.test(email))) {
    throw new Error('Set CF_ACCESS_TEAM_URL, CF_ACCESS_AUD, HISTOBIAS_ORIGIN, and HISTOBIAS_ADMIN_EMAILS before starting.');
  }
  const url = new URL(HISTOBIAS_ORIGIN);
  if (url.protocol !== 'https:' || url.origin !== HISTOBIAS_ORIGIN) throw new Error('HISTOBIAS_ORIGIN must be the exact HTTPS origin without a trailing slash.');
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  const keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const dataDir = process.env.HISTOBIAS_DATA_DIR || '.histobias-data';
  const verifyToken = accessVerifier(keys, {issuer, audience: CF_ACCESS_AUD});
  const server = await createHostedServer({origin: url.origin, adminEmails, verifyToken, dataDir, html});
  server.listen(port, '127.0.0.1', () => console.log(`HistoBias listening on 127.0.0.1:${port}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
