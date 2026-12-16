import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openHostedStore, workspaceKey} from './hosted-store.mjs';

export async function restore(file, directory, subject) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  if (!subject || !directory || data.format !== 'histobias-rrze-1' || !Array.isArray(data.assignments)) throw Error('Expected backup, new destination and RRZE organizer subject.');
  // Never merge over an existing workspace. Activate only after checking the import.
  await mkdir(directory, {mode:0o700});
  const store = await openHostedStore(directory);
  try {
    if (data.workspace) store.saveWorkspace(workspaceKey(subject, '/admin'), {revision:1, state:data.workspace});
    if (data.guidelines) await writeFile(join(directory,'guidelines-v1.5.json'),JSON.stringify(data.guidelines),{mode:0o600});
    for (const {assignment, state} of data.assignments) {
      if (!/^[a-f0-9-]{36}$/.test(assignment.id) || !assignment.email) throw Error('Invalid assignment');
      store.createAssignment(assignment,subject);
      if (state && !store.saveAssignment(assignment, workspaceKey(subject, '/a/'+assignment.id), {state,revision:1,subjectHash:null})) throw Error('Failed to restore draft');
    }
    return data.assignments.length;
  } finally {store.close();}
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const count = await restore(...process.argv.slice(2));
  console.log('Restored',count,'assignments. Verify before activating this data directory.');
}
