import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHostedServer} from '../src/server/hosted.mjs';
import workflow from '../src/shared/workflow.js';
import schemas from '../src/shared/schema.js';

const sampleUnits = [{start: 0, end: 4, paragraph: 0, paragraphStart: 0, paragraphEnd: 4}];
const passages = [{id: 'p', title: 'Test', text: 'Text', source: 'Test', sampleUnits}];
const sections = ['1.1', '2.1'];
const cyclePlan = {iteration: 2, criteria: 'Example inclusion rule', changes: 'Clarified relevance', mapping: {'1.1': 'C2', '2.1': 'C3'}};

test('classic progress remains independent of cycle progress', () => {
  const draft = {sampleWorkflow: {0: {saved: true, completed: ['Sentence']}}};
  for (const direction of ['flexible', 'sentence-first', 'span-first', 'paragraph-first']) {
    assert.equal(workflow.assignmentProgress(passages, () => draft, direction).finished, 1);
  }
  assert.equal(workflow.assignmentProgress(passages, () => draft, 'cycles').finished, 0);
  assert.equal(workflow.validCyclePlan({...cyclePlan, changes: ''}, sections), false);
  assert.equal(workflow.validCyclePlan(cyclePlan, ['1.1']), false);
  assert.equal(workflow.validCyclePlan({...cyclePlan, showC2Context: 'false'}, sections), false);
});

test('C1 comparisons use the same annotated units, excluding incomplete passes and negative labels',()=>{
  const units=['a','b','c'].map((candidate_id,i)=>({start:i,end:i+1,paragraph:i,metadata:{candidate_id}}));
  const source={id:'p',text:'abc',sampleUnits:units,samplingAudit:{screening:{ids:['a','b','c'],methods:{keyword:['a','b'],random:['a','c']},controls:[],language:'en'}}};
  const data=(workflowDirection,sentences)=>({workflowDirection,language:'en',categories:['1.1'],schema:{categories:[{id:'1.1',labels:[{code:'wp3.reference.implicit'}]}]},
    passages:[{id:'p',text:'abc',units,annotations:{A:{sentences}}}]});
  const first=data('screening',units.map((_,index)=>({index,cycle:'C1',saved:true,decision:index?'relevant':'irrelevant',
    screening:{group:'Absent',bias:'Absent',insinuation:'Absent',context:'Yes'}})));
  const second=data('passes',units.flatMap((_,index)=>[
    {index,cycle:'C2',saved:true,objects:[{codes:[{decision:'label',code:index?'wp3.reference.absent':'wp3.reference.implicit'}]}]},
    {index,cycle:'C3',saved:index!==2,objects:[{codes:[{decision:'none',code:'none:2.3'}]}]}
  ]));
  const [a,b]=workflow.compareScreening(source,first,second);
  assert.equal(a.missedGroups,1);assert.equal(a.c2Groups,1);assert.equal(a.groupYield,.5);
  assert.equal(a.c3Labels,0);assert.equal(a.implicitGroup,1);assert.equal(a.insinuation,null);
  assert.equal(b.paired,1);assert.equal(b.groupYield,null);
  second.passages[0].units=[...units].reverse();
  assert.throws(()=>workflow.compareScreening(source,first,second),/exact C1 pool/);
});

test('C1 pools, blinds and reuses judgments with independent controls',()=>{
  const control={id:'z',group:'control'};
  const draws={one:{rows:[control,{id:'a'},{id:'b'}]},two:{rows:[control,{id:'b'},{id:'c'}]}};
  const {key,rows}=workflow.screeningPool(draws,9);
  assert.equal(rows.length,4);
  assert.deepEqual(key.ids,workflow.screeningPool({two:draws.two,one:draws.one},9).key.ids);
  assert.throws(()=>workflow.screeningPool({...draws,bad:{rows:[]}},9));
  const screening={bias:'Implicit',group:'Implicit',insinuation:'Present',context:'Yes'};
  const entries=key.ids.map((id,index)=>({cycle:'C1',index,saved:id!=='c',decision:id==='b'?'relevant':'uncertain',screening}));
  const [a,b,c]=workflow.screeningScores(key,entries);
  assert.equal(a.yield,.5);assert.equal(a.uncertain,1);
  assert.equal(b.relevant,1);assert.equal(b.yield,null);
  assert.equal(c.total,1);assert.equal(c.yield,0);
  assert.equal(workflow.screeningComplete({kind:'relevant',screening:{...screening,group:''}}),false);
});

for (const workflowDirection of ['passes', 'cycles','screening']) test(workflowDirection + ' counts only fully screened samples', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'histobias-cycles-'));
  const email = 'tester@example.org';
  const origin = 'https://test.example.org';
  const server = await createHostedServer({origin, adminEmails: new Set([email]), dataDir, html: '',
    verifyToken: async () => ({subject: 'tester', email})});
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, {recursive: true, force: true});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = async (path, method = 'GET', body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method, headers: {origin, 'cf-access-jwt-assertion': 'test', 'content-type': 'application/json'},
      body: JSON.stringify(body)
    });
    const data = await response.json();
    assert.ok(response.ok, JSON.stringify(data));
    return data;
  };
  const plan = workflowDirection === 'screening'?{screening:true,criteria:'Study groups',iteration:1,changes:'',mapping:{}}:
    workflowDirection === 'passes' ? {...cyclePlan, showC2Context: false} : cyclePlan;
  const {id} = await request('/api/assignments', 'POST', {name: 'Pilot', language: 'tr', email, sections, passages,
    schema: {...schemas.defaultSchema, cyclePlan: plan}, workflowDirection});
  const cycles = {};
  for (const [revision, phase] of workflow.workflowOrders[workflowDirection].entries()) {
    cycles[phase] = {saved: true};
    const draft = {sampleWorkflow: {0: {completed: [], cycles}}};
    await request('/a/' + id + '/api/state', 'PUT', {state: {readings: {p: {A: draft}}}, revision});
    const [status] = await request('/api/assignments');
    const partial = await request('/api/assignments/' + id + '/responses');
    assert.deepEqual(partial.readings.p.A, draft);
    assert.equal(status.iteration, plan.iteration);
    assert.equal(status.passCounts[phase], 1);
    assert.ok(Date.parse(status.lastSaved));
    assert.equal(status.finished, phase === 'C3'||workflowDirection==='screening' ? 1 : 0);
  }
  const response = await request('/api/assignments/' + id + '/responses');
  assert.equal(response.assignment.language, 'tr');
  assert.deepEqual(response.assignment.schema.cyclePlan, plan);
});

test('C2 wraps across passages before C3 and editing relocks the affected review', async () => {
  const state = {passages: [{id: 'a'}, {id: 'b'}], readings: {}};
  const ctx = {
    assignment: {workflowDirection: 'passes'}, practice: null, reader: 'A',
    passageId: 'a', unitIndex: 1, activeSection: null, editorState: () => state,
    unitsFor: () => [0, 1], totalUnits: () => 4, workflowOrders: workflow.workflowOrders,
    reading: () => state.readings[ctx.passageId]?.A || {},
    saveableReading: () => (state.readings[ctx.passageId] ??= {A: {}}).A,
    unit: () => ({kind: 'none'}), labeledTargets: () => [], currentLevel: () => 'Sentence',
    workflowLevels: ['Sentence', 'Span'], window: {getSelection: () => null},
    goToUnit: index => { ctx.unitIndex = index; }, $: () => ({}), sampleCompletionMessage: s => s
  };
  runInNewContext(await readFile(new URL('../src/client/cycles.js', import.meta.url), 'utf8'), ctx);
  for (const expected of ['a1', 'b0', 'b1', 'a0']) {
    ctx.openCycle('C3');
    assert.equal(ctx.cycleId(), 'C2');
    assert.equal(ctx.passageId + ctx.unitIndex, expected);
    ctx.finishCycle(true);
  }
  assert.equal(ctx.cycleId(), 'C3');
  assert.equal(ctx.passageId + ctx.unitIndex, 'a0');
  ctx.finishCycle(false);
  ctx.openCycle('C2');
  ctx.invalidateCycle();
  ctx.openCycle('C3');
  assert.equal(ctx.cycleId(), 'C2');
  assert.equal(ctx.passCount('C3'), 0);
  assert.equal(ctx.passCount('C2'), 3);
});
