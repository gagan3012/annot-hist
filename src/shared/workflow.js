const assignmentLanguages = Object.freeze({de: 'German', en: 'English', it: 'Italian', pl: 'Polish', tr: 'Turkish'});
function assignmentTitle(name, language) {
  return Object.hasOwn(assignmentLanguages, language) ? name + ' · ' + language.toUpperCase() : name;
}

const workflowLevels = ['Sentence', 'Span'];
const workflowOrders = {
  passes: ['C2', 'C3'],
  flexible: workflowLevels,
  'sentence-first': workflowLevels,
  'span-first': ['Span', 'Sentence'],
  cycles: ['C1', 'C2', 'C3'],
};
const normalizeWorkflowDirection = (direction) => direction === 'paragraph-first' ? 'sentence-first' : direction;

function validCyclePlan(plan, sections) {
  return Number.isSafeInteger(plan?.iteration) && plan.iteration > 0 &&
    (plan.showC2Context === undefined || typeof plan.showC2Context === 'boolean') &&
    (plan.criteria === undefined || (typeof plan.criteria === 'string' && plan.criteria.length <= 1500)) &&
    typeof plan.changes === 'string' && plan.changes.length <= 1500 &&
    (plan.iteration === 1 || plan.changes.trim().length > 0) &&
    sections.every(id => ['C2', 'C3'].includes(plan.mapping?.[id])) &&
    ['C2', 'C3'].every(cycle => sections.some(id => plan.mapping[id] === cycle));
}

function progressForSample(draft, index, paragraph, direction) {
  const saved = draft?.sampleWorkflow?.[index];
  if (saved && Array.isArray(saved.completed)) return saved;

  const previous = draft?.workflow?.[paragraph];
  if (!previous) return {completed: []};
  const oldOrder = direction === 'paragraph-first' ? ['Paragraph', ...workflowLevels] : direction === 'span-first' ? [...workflowOrders['span-first'], 'Paragraph'] : [];
  const finished = Array.isArray(previous.completed) ? previous.completed : oldOrder.slice(0, Number.isInteger(previous.step) ? Math.max(0, previous.step) : 0);
  const completed = workflowLevels.filter((level) => finished.includes(level) || previous.reviewed?.[level]?.[index] === true);
  const activeLevel = workflowLevels.includes(previous.activeLevel) && !completed.includes(previous.activeLevel) ? previous.activeLevel : undefined;
  return {completed, activeLevel};
}

function sampleFinished(draft, index, paragraph, direction) {
  if (direction === 'cycles' || direction === 'passes') {
    const cycles = draft?.sampleWorkflow?.[index]?.cycles;
    return workflowOrders[direction].every(id => cycles?.[id]?.saved === true);
  }
  return completedSampleProgress(progressForSample(draft, index, paragraph, direction));
}

function completedSampleProgress({saved, completed}) {
  return typeof saved === 'boolean' ? saved : workflowLevels.every((level) => completed.includes(level));
}

function assignmentProgress(passages, draftFor, direction) {
  let total = 0;
  let finished = 0;
  let started = false;
  for (const passage of passages) {
    const draft = draftFor(passage.id);
    const units = passage.sampleUnits || passage.units || [];
    total += units.length;
    units.forEach(({paragraph}, index) => {
      if (sampleFinished(draft, index, paragraph, direction)) finished += 1;
    });
    started ||= [draft?.sampleWorkflow, draft?.workflow, draft?.sentences, draft?.units, draft?.paragraphs].some((entries) => entries && Object.keys(entries).length > 0);
  }
  const status = total > 0 && finished === total ? 'finished' : started ? 'in-progress' : 'not-started';
  return {status, finished, total};
}

if (typeof module !== 'undefined') module.exports = {assignmentLanguages, assignmentTitle, validCyclePlan, workflowOrders, normalizeWorkflowDirection, assignmentProgress};
