import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dashboardMethods,benchmarkRows,dashboardScores,dashboardSummary,screeningGroups,screeningAgreement} from '../src/shared/dashboard.js';
const languages=['de','en','it','pl','tr'];
function fixture(language){
  const ids=['a','b','c'];
  const methods=Object.fromEntries(Object.keys(dashboardMethods).map(m=>[m,['a','b']]));
  const sampleUnits=ids.map((candidate_id,i)=>({start:i*3,end:i*3+2,paragraph:i,paragraphStart:i*3,paragraphEnd:i*3+2,metadata:{candidate_id}}));
  const source={id:'pool-'+language,title:language,text:'A. B. C.',source:'test',sampleUnits,
    samplingAudit:{frame:{expanded:true},screening:{language,methods,ids,controls:['c']}}};
  const sentences=ids.map((id,index)=>({index,cycle:'C1',saved:true,decision:['relevant','uncertain','irrelevant'][index],
    screening:{bias:'Implicit',group:'Explicit',context:'Yes',insinuation:'Absent'}}));
  const data={copyId:'copy-'+language,copyName:language,workflowDirection:'screening',language,
    passages:[{id:source.id,text:source.text,units:structuredClone(sampleUnits),annotations:{A:{sentences}}}]};
  return {data,source,sentences,sources:new Map([[source.id,source]])};
}

test('All 40 cells have 12 automatic metrics and reproduce their macro averages',()=>{
  const rows=benchmarkRows(readFileSync(new URL('../results/c1-ppc/coverage.csv',import.meta.url),'utf8'));
  assert.equal(rows.size,48);
  for(const m of Object.keys(dashboardMethods)){
    const macro=rows.get('macro/'+m);
    assert.equal(Object.keys(macro).length,12);
    for(const [k,v] of Object.entries(macro)){
      const mean=languages.reduce((sum,l)=>sum+rows.get(l+'/'+m)[k],0)/5;
      assert.ok(Math.abs(mean-v)<0.000011,k);
    }
  }
});

test('Shared candidates count once per method while controls stay separate',()=>{
  const batches=languages.flatMap(l=>{
    const {data,sources}=fixture(l);
    return dashboardScores(data,sources).batches;
  });
  const rows=dashboardSummary(batches,languages,false);
  for(const l of languages){
    for(const m of Object.keys(dashboardMethods)){
      const r=rows.get(l+'/'+m);
      assert.equal(r.n,2);
      assert.deepEqual(r.rates,{relevant:.5,implicit:1,insinuation:0,implicitGroup:0,uncertain:.5,contextMissing:0});
    }
    assert.equal(rows.get(l+'/controls').n,1);
  }
  assert.equal(rows.get('macro/random').languages,5);
});

test('Partial pools are opt-in and macro rates weight languages equally',()=>{
  const de=fixture('de'),pl=fixture('pl');
  pl.sentences[1].saved=false;
  const batches=[de,pl].flatMap(f=>dashboardScores(f.data,f.sources).batches);
  const full=dashboardSummary(batches,languages,false);
  assert.equal(full.get('pl/plain').saved,1);
  assert.equal(full.get('pl/plain').rates.relevant,null);
  assert.equal(full.get('macro/plain').rates.relevant,.5);
  const partial=dashboardSummary(batches,languages,true);
  assert.equal(partial.get('macro/plain').rates.relevant,.75);
  assert.equal(partial.get('tr/plain').rates.relevant,null);
});

test('Unmatched snapshots and invalid C1 judgments are excluded',()=>{
  const {data,sources,sentences}=fixture('it');
  sentences[0].cycle='C2';
  delete sentences[1].screening.context;
  assert.equal(dashboardScores(data,sources).batches[0].saved,1);
  const u=data.passages[0].units[0];
  u.end++;
  assert.equal(dashboardScores(data,sources).skipped,1);
  u.end--;
  u.metadata.candidate_id='wrong';
  assert.equal(dashboardScores(data,sources).skipped,1);
});

function rating(email,answers,criteria='same'){
  const {data,sources,sentences}=fixture('de');
  data.annotatorEmail=email;
  data.cyclePlan={criteria,iteration:1};
  sentences.forEach((s,i)=>{s.saved=!!answers[i];s.decision=answers[i];});
  return dashboardScores(data,sources).batches[0];
}

test('C1 agreement handles unequal overlap, uncertainty and shared controls',()=>{
  const group=[rating('a',['relevant','uncertain','irrelevant']),
    rating('b',['relevant','irrelevant','irrelevant']),rating('c',['relevant'])];
  for(const m of Object.keys(dashboardMethods)){
    const r=screeningAgreement(group,m);
    assert.equal(r.items,2);
    assert.equal(r.pairs,4);
    assert.equal(r.scores[0].observed,.75);
    assert.equal(r.scores[0].alpha,1-8/14);
    assert.equal(r.scores[1].alpha,null);
  }
  assert.equal(screeningAgreement(group,'controls').items,1);
  assert.equal(screeningAgreement(group).items,3);
  assert.equal(screeningAgreement(group).scores.length,5);
});

test('C1 agreement excludes duplicate reviewers, missing ratings and different protocols',()=>{
  const first=rating('A',['relevant','irrelevant']),repeat=rating('a',['irrelevant','irrelevant']);
  const second=rating('b',['irrelevant','relevant']);
  const other=rating('c',['irrelevant'],'other');
  assert.equal(screeningGroups([first,second,other]).length,2);
  assert.throws(()=>screeningAgreement([first,other]));
  assert.equal(screeningAgreement([first,repeat]).scores[0].observed,null);
  const r=screeningAgreement([first,second,repeat]);
  assert.equal(r.items,1);
  assert.equal(r.conflicts,1);
  assert.equal(r.scores[0].observed,0);
  assert.equal(screeningAgreement([first,second]).scores[0].alpha,-.5);
});
