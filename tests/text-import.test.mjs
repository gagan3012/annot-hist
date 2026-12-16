import test from 'node:test';
import assert from 'node:assert/strict';
import importer from '../src/shared/text-import.js';

const {cleanTranscript, sourceIdentity, transcriptSamples, sampleFields} = importer;
const samples = (text, mode = 'sentence', radius = 3, keep = false) =>
  transcriptSamples(text, mode, {}, radius, keep);

test('printed word joins and BTP source identity', () => {
  assert.equal(cleanTranscript('Mil-\nlionen rot-\ngrünen Mi-\ngranten\r\n\r\nGro-\nßes'), 'Millionen rot-grünen Migranten\n\nGroßes');
  const {metadata} = sourceIdentity('BTP15-31_2002-2 (1).txt');
  assert.equal(metadata.source_id, 'BTP15-31_2002-2');
  assert.equal(metadata.date, '2002');
  assert.equal(sourceIdentity('other.txt').metadata.date, undefined);
});

test('reactions stay in context with exact offsets and bounded windows', () => {
  const raw = 'Erster Satz. Zweiter Satz. (Beifall bei der SPD!) Letzter Satz.';
  const item = samples(raw, 'sentence', 1);
  const fields = item.sampleUnits.map(u => sampleFields(item, u, u.context));
  assert.deepEqual(fields, [
    ['', 'Erster Satz.', 'Zweiter Satz.'],
    ['Erster Satz.', 'Zweiter Satz.', '(Beifall bei der SPD!)'],
    ['(Beifall bei der SPD!)', 'Letzter Satz.', '']
  ]);
  assert.equal(samples(raw, 'sentence', 1, true).sampleUnits.length, 4);
});

test('paragraph samples retain shared text, line mode preserves original breaks', () => {
  const raw = 'Dr. Schmidt spricht. Noch ein Satz.\n\nEine Zeile\nund mehr.';
  const item = samples(raw, 'paragraph', 0);
  assert.equal(item.sampleUnits.length, 2);
  const first = item.sampleUnits[0];
  assert.deepEqual(sampleFields(item, first, first.context), ['', 'Dr. Schmidt spricht. Noch ein Satz.', '']);
  assert.equal(samples(raw, 'line').sampleUnits.length, 3);
});
