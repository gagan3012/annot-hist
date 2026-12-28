import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import workflow from '../shared/workflow.js';

const {assignmentProgress} = workflow;
const uuid = /^[\da-f-]{36}$/;
const digest = (value) => createHash('sha256').update(value).digest('hex');
export const workspaceKey = (subject, path) => digest(`${subject}\n${path}`);
export const subjectKey = digest;

async function* legacyRecords(directory, kind, pattern) {
  const path = join(directory, kind);
  let names;
  try { names = await readdir(path); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const key = name.slice(0, -5);
    if (!pattern.test(key)) continue;
    yield [key, JSON.parse(await readFile(join(path, name), 'utf8'))];
  }
}

export async function openHostedStore(dataDir) {
  const directory = resolve(dataDir);
  await mkdir(directory, {recursive: true, mode: 0o700});
  const path = join(directory, 'histobias.sqlite3');
  await (await open(path, 'a', 0o600)).close();
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY) STRICT;
      CREATE TABLE IF NOT EXISTS passages (
        snapshot TEXT PRIMARY KEY, id TEXT NOT NULL, metadata TEXT NOT NULL,
        text TEXT NOT NULL, sample_units TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS assignments (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL,
        direction TEXT, schema TEXT NOT NULL, sections TEXT NOT NULL, total INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS assignments_by_owner ON assignments(owner);
      CREATE INDEX IF NOT EXISTS assignments_by_email ON assignments(email);
      CREATE TABLE IF NOT EXISTS assignment_passages (
        assignment_id TEXT NOT NULL REFERENCES assignments(id),
        position INTEGER NOT NULL,
        snapshot TEXT NOT NULL REFERENCES passages(snapshot),
        PRIMARY KEY (assignment_id, position)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS workspace_drafts (
        key TEXT PRIMARY KEY, revision INTEGER NOT NULL, state TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS progress_details (
        id TEXT PRIMARY KEY REFERENCES assignments(id), counts TEXT NOT NULL, last_saved TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS assignment_drafts (
        id TEXT PRIMARY KEY REFERENCES assignments(id), revision INTEGER NOT NULL,
        subject_hash TEXT, state TEXT NOT NULL, status TEXT NOT NULL, finished INTEGER NOT NULL,
        annotator_name TEXT NOT NULL
      ) STRICT;
    `);
    // Older databases have no assignment language. Leave existing rows unclassified.
    if (!db.prepare('PRAGMA table_info(assignments)').all().some(column => column.name === 'language')) {
      db.exec('ALTER TABLE assignments ADD COLUMN language TEXT');
    }
    const insertAssignment = db.prepare('INSERT INTO assignments (id, owner, email, name, direction, schema, sections, total, language) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insertPassage = db.prepare('INSERT OR IGNORE INTO passages VALUES (?, ?, ?, ?, ?)');
    const linkPassage = db.prepare('INSERT INTO assignment_passages VALUES (?, ?, ?)');
    const findAssignment = db.prepare('SELECT * FROM assignments WHERE id = ?');
    const passageRows = 'FROM assignment_passages AS ap JOIN passages AS p USING (snapshot) WHERE ap.assignment_id = ? ORDER BY ap.position';
    const findPassages = db.prepare('SELECT p.metadata, p.text, p.sample_units ' + passageRows);
    const findUnits = db.prepare('SELECT p.id, p.sample_units ' + passageRows);
    const findWorkspace = db.prepare('SELECT revision, state FROM workspace_drafts WHERE key = ?');
    const findWorkspaceRevision = db.prepare('SELECT revision FROM workspace_drafts WHERE key = ?');
    const findDraft = db.prepare('SELECT revision, subject_hash AS subjectHash, state, status FROM assignment_drafts WHERE id = ?');
    const findDraftRevision = db.prepare('SELECT revision, subject_hash AS subjectHash FROM assignment_drafts WHERE id = ?');
    const saveWorkspace = db.prepare(`INSERT INTO workspace_drafts VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET revision = excluded.revision, state = excluded.state`);
    const saveDraft = db.prepare(`INSERT INTO assignment_drafts VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        revision = excluded.revision, subject_hash = excluded.subject_hash, state = excluded.state,
        status = excluded.status, finished = excluded.finished, annotator_name = excluded.annotator_name`);
    const saveDetails = db.prepare('INSERT OR REPLACE INTO progress_details VALUES (?, ?, ?)');
    const listOwner = db.prepare(`SELECT a.id, a.name, a.language, a.email, a.direction AS workflowDirection, a.total,
      json_extract(a.schema, '$.cyclePlan.iteration') AS iteration,
      COALESCE(d.status, 'not-started') AS status, COALESCE(d.finished, 0) AS finished,
      COALESCE(d.annotator_name, '') AS annotatorName, p.last_saved AS lastSaved, p.counts AS counts
      FROM assignments AS a LEFT JOIN assignment_drafts AS d USING (id) LEFT JOIN progress_details AS p USING (id) WHERE a.owner = ? ORDER BY a.rowid DESC`);
    const listAnnotator = db.prepare('SELECT id, name, language FROM assignments WHERE email = ? ORDER BY rowid DESC');
    const migrated = db.prepare("SELECT 1 FROM migrations WHERE name = 'legacy-json'");

    function transaction(write) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = write();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }

    function writeAssignment(assignment, owner) {
      const {id, email, name, workflowDirection, schema, sections, passages} = assignment;
      const total = passages.reduce((sum, passage) => sum + passage.sampleUnits.length, 0);
      insertAssignment.run(id, owner, email, name, workflowDirection || null, JSON.stringify(schema ?? null), JSON.stringify(sections), total, assignment.language || null);
      passages.forEach(({text, sampleUnits, ...metadata}, position) => {
        const fields = [JSON.stringify(metadata), text, JSON.stringify(sampleUnits)];
        const snapshot = digest(JSON.stringify(fields));
        insertPassage.run(snapshot, metadata.id, ...fields);
        linkPassage.run(id, position, snapshot);
      });
      return {status: 'not-started', finished: 0, total};
    }

    function writeDraft(id, direction, {revision, subjectHash, state}) {
      const {passages: _, ...draftState} = state;
      const units = findUnits.all(id).map(({id, sample_units}) => ({id, sampleUnits: JSON.parse(sample_units)}));
      const progress = assignmentProgress(units, (passageId) => state.readings?.[passageId]?.A, direction || state.workflowDirection || 'paragraph-first');
      const counts = {};
      if (['passes','cycles','screening'].includes(direction)) {
        for (const cycle of workflow.workflowOrders[direction]) {
          counts[cycle] = units.reduce((sum, passage) => sum + passage.sampleUnits.filter((_, index) =>
            state.readings?.[passage.id]?.A?.sampleWorkflow?.[index]?.cycles?.[cycle]?.saved === true).length, 0);
        }
      }
      saveDetails.run(id, JSON.stringify(counts), new Date().toISOString());
      saveDraft.run(id, revision, subjectHash ?? null, JSON.stringify(draftState), progress.status, progress.finished, state.profile?.name || '');
    }

    if (!migrated.get()) {
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!migrated.get()) {
          for await (const [, assignment] of legacyRecords(directory, 'assignments', uuid)) writeAssignment(assignment, assignment.owner);
          for await (const [key, {revision, state}] of legacyRecords(directory, 'drafts', /^[\da-f]{64}$/)) saveWorkspace.run(key, revision, JSON.stringify(state));
          for await (const [id, draft] of legacyRecords(directory, 'assignment-drafts', uuid)) {
            const assignment = findAssignment.get(id);
            if (assignment) writeDraft(id, assignment.direction, draft);
          }
          db.exec("INSERT INTO migrations VALUES ('legacy-json')");
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }

    const parseDraft = (row) => row ? {...row, state: JSON.parse(row.state)} : null;
    return {
      close: () => db.close(),
      createAssignment: (assignment, owner) => transaction(() => writeAssignment(assignment, owner)),
      assignment(id) {
        const row = findAssignment.get(id);
        return row ? {id: row.id, name: row.name, language: row.language, email: row.email, owner: row.owner, workflowDirection: row.direction, schema: JSON.parse(row.schema), sections: JSON.parse(row.sections)} : null;
      },
      passages: (id) => findPassages.all(id).map(({metadata, text, sample_units}) => ({...JSON.parse(metadata), text, sampleUnits: JSON.parse(sample_units)})),
      forCoordinator: (subject) => listOwner.all(subject).map(({counts, ...row}) => ({...row, passCounts: JSON.parse(counts || '{}')})),
      forAnnotator: (email) => listAnnotator.all(email),
      workspace: (key) => parseDraft(findWorkspace.get(key)),
      draft: (id) => parseDraft(findDraft.get(id)),
      draftIdentity: (id) => findDraftRevision.get(id),
      saveWorkspace: (key, {revision, state}) => transaction(() => {
        if ((findWorkspaceRevision.get(key)?.revision ?? 0) !== revision - 1) return false;
        saveWorkspace.run(key, revision, JSON.stringify(state));
        return true;
      }),
      resumeAssignment(assignment, key, subjectHash) {
        const existing = parseDraft(findDraft.get(assignment.id));
        if (existing) return existing;
        const legacy = parseDraft(findWorkspace.get(key));
        if (!legacy) return null;
        return transaction(() => {
          const current = parseDraft(findDraft.get(assignment.id));
          if (current) return current;
          const record = {...legacy, subjectHash};
          writeDraft(assignment.id, assignment.workflowDirection, record);
          return parseDraft(findDraft.get(assignment.id));
        });
      },
      saveAssignment: (assignment, key, next) => transaction(() => {
        const current = findDraftRevision.get(assignment.id);
        if (current?.subjectHash && current.subjectHash !== next.subjectHash) return false;
        const revision = current?.revision ?? findWorkspaceRevision.get(key)?.revision ?? 0;
        if (revision !== next.revision - 1) return false;
        writeDraft(assignment.id, assignment.workflowDirection, next);
        return true;
      }),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
