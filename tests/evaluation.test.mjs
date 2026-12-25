import test from 'node:test';
import assert from 'node:assert/strict';
import survey from '../src/client/evaluation.js';

const {scoreSurvey, surveySections} = survey;
const answers = Object.fromEntries(surveySections('passes', {}).flatMap(({items,max}) =>
  items.map(([key],i) => [key, max === 100 ? 0 : max === 5 && i%2 ? 1 : max])));

test('SUS reverses even items and Raw TLX preserves good-to-poor performance', () => {
  const best = scoreSurvey(answers,'passes',{});
  assert.equal(best.sus,100);
  assert.equal(best.rawTlx,0);
  assert.equal(scoreSurvey({...answers,performance:90},'passes',{}).rawTlx,15);
  const reversed = {...answers};
  for (let i=1;i<=10;i++) reversed['sus'+i] = 6 - answers['sus'+i];
  assert.equal(scoreSurvey(reversed,'passes',{}).sus,0);
});

test('reject incomplete or invalid questionnaires', () => {
  for (const invalid of [{q11:undefined},{mental:2},{mental:105},{sus1:0},{sus3:'NA'},{q8:8}]) {
    assert.equal(scoreSurvey({...answers,...invalid},'passes',{}),null);
  }
});

test('keep stable satisfaction IDs and distinguish NA from omitted questions', () => {
  const hidden = scoreSurvey({...answers,q1:'NA'},'passes',{showC2Context:false});
  assert.equal(hidden.ratings.q1,'NA');
  assert.equal(hidden.ratings.q5,7);
  assert.equal(hidden.ratings.q6,undefined);
  assert.equal(hidden.ratings.q7,undefined);
  assert.equal(hidden.ratings.q11,7);
  assert.equal(scoreSurvey(answers,'flexible').ratings.q5,undefined);
});
