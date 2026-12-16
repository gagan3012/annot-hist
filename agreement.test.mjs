import test from 'node:test';
import assert from 'node:assert/strict';
import agreement from './agreement.js';
import workflow from './workflow.js';

function batch(labels) {
  const units = labels.map((_,i)=>({start:i*2,end:i*2+1,paragraph:0}));
  const sentences = labels.flatMap((codes,index)=>codes == null ? [] : [{
    index,cycle:'C2',saved:true,decision:codes.length?'coded':'none',
    objects:[{codes:codes.map(code=>({code}))}],groupSpans:[units[index]]
  }]);
  return {schemaVersion:'1.5',workflowDirection:'passes',workflowOrder:['C2','C3'],categories:['1.1'],
    cyclePlan:{iteration:1,mapping:{'1.1':'C2'}},passages:[{id:'p',text:'a b c d',units,annotations:{A:{sentences}}}]};
}
const compare = (a,b)=>agreement.compareAnnotations(a,b,workflow.sampleFinished);
const draft = data=>data.passages[0].annotations.A;

test('agreement excludes drafts and missing work, ignores label order and measures spans separately',()=>{
  const a=batch([['a','b'],[],['c'],['d']]);
  const b=batch([['b','a'],['a'],['c'],null]);
  draft(b).sentences[0].groupSpans=[{start:0,end:2}];
  draft(b).sentences[2].saved=false;
  const [c2,c3]=compare(a,b);
  assert.equal(c2.shared,4);
  assert.equal(c2.rows.length,2);
  assert.equal(c2.rate,0.5);
  assert.equal(c2.f1,0.5);
  assert.equal(c2.labels.get('a').kappa,0);
  assert.equal(c2.labels.get('b').kappa,1);
  assert.equal(c3.rate,null);
  assert.equal(c3.f1,null);
});
test('constant label has undefined kappa and incompatible assignments do not score',()=>{
  const a=batch([['a']]), b=batch([['a']]);
  assert.equal(compare(a,b)[0].labels.get('a').kappa,null);
  b.cyclePlan.iteration=2;
  assert.throws(()=>compare(a,b),/iteration/);
  b.cyclePlan.iteration=1;
  b.passages[0].text='different';
  assert.throws(()=>compare(a,b),/matching/);
});
test('shared paragraph decisions count once after both complete C3',()=>{
  const a=batch([[],[]]);
  draft(a).paragraphs=[{index:0,start:0,end:3,objects:[{codes:[{code:'re'}]}]}];
  draft(a).sentences.push({index:0,cycle:'C3',saved:true},{index:1,cycle:'C3',saved:true});
  const b=structuredClone(a);
  assert.equal(compare(a,b)[2].rows.length,1);
  draft(b).sentences.at(-1).saved=false;
  assert.equal(compare(a,b).length,2);
});
test('regular workflow comparison respects save state and skipped samples',()=>{
  const a=batch([['a'],[],[]]);
  delete a.cyclePlan;
  a.workflowDirection='flexible';
  for(const entry of draft(a).sentences) delete entry.cycle;
  draft(a).sentences[1].decision='skipped';
  draft(a).sentences[2].saved=false;
  assert.equal(compare(a,a)[0].rows.length,1);
});
