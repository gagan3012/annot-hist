// SUS © Digital Equipment Corporation, 1986. Brooke (1996).
const usabilityItems = [
  'I think that I would like to use this system frequently.',
  'I found the system unnecessarily complex.',
  'I thought the system was easy to use.',
  'I think that I would need the support of a technical person to be able to use this system.',
  'I found the various functions in this system were well integrated.',
  'I thought there was too much inconsistency in this system.',
  'I would imagine that most people would learn to use this system very quickly.',
  'I found the system very cumbersome to use.',
  'I felt very confident using the system.',
  'I needed to learn a lot of things before I could get going with this system.',
];
const workloadItems = {
  mental: 'Mental demand · How mentally demanding was the task?',
  physical: 'Physical demand · How physically demanding was the task?',
  temporal: 'Temporal demand · How hurried or rushed was the pace?',
  performance: 'Performance · How successful were you at accomplishing the task?',
  effort: 'Effort · How hard did you have to work to achieve your performance?',
  frustration: 'Frustration · How insecure, discouraged, irritated, stressed or annoyed were you?',
};
const satisfactionItems = [
  'I found it easy to identify and annotate social groups.',
  'I could easily distinguish sentence-level and span-level annotations.',
  'The annotation guidelines were accessible when I needed them.',
  'The historical context helped me interpret the statement.',
  'Separating annotation into multiple passes helped me concentrate.',
  'Previous annotations helped me make subsequent decisions.',
  'Previous annotations influenced my interpretation more than I wanted.',
  'I felt confident about the annotations I submitted.',
  'I found the annotation process unnecessarily repetitive.',
  'I would choose this platform for future annotation work.',
  'Overall, I was satisfied with my experience.',
];

function surveySections(direction, plan) {
  const staged = ['passes', 'cycles'].includes(direction);
  const visible = staged && (direction === 'cycles' || plan?.showC2Context !== false);
  return [
    {name: 'System Usability Scale', max: 5, items: usabilityItems.map((text,i) => ['sus'+(i+1),text])},
    {name: 'Raw NASA-TLX', max: 100, items: Object.entries(workloadItems)},
    {name: 'HistoBias satisfaction', max: 7, items: satisfactionItems.map((text,i) => ['q'+(i+1),text])
      .filter(([key]) => key === 'q5' ? staged : ['q6','q7'].includes(key) ? visible : true)},
  ];
}

function scoreSurvey(answers, direction, plan) {
  const ratings = {};
  for (const {max, items} of surveySections(direction, plan)) {
    for (const [key] of items) {
      const value = answers?.[key];
      if (max === 7 && value === 'NA') ratings[key] = value;
      else if (Number.isInteger(value) && value <= max && (max === 100 ? value >= 0 && value % 5 === 0 : value >= 1)) ratings[key] = value;
      else return null;
    }
  }
  const sus = usabilityItems.reduce((sum,_,i) => {
    const rating = ratings['sus'+(i+1)];
    return sum + (i % 2 ? 5 - rating : rating - 1);
  }, 0) * 2.5;
  const dimensions = Object.keys(workloadItems);
  const rawTlx = dimensions.reduce((sum,key) => sum + ratings[key], 0) / dimensions.length;
  return {version: 1, sus, rawTlx, ratings};
}

function evaluationCsv(data) {
  const {condition, submittedAt, sus, rawTlx, ratings} = data.evaluation;
  const keys = surveySections('passes', {}).flatMap(section => section.items.map(([key]) => key));
  return encodeCsv(['copy_id','condition','workflow','iteration','show_c2','submitted_at','sus','raw_tlx',...keys],
    [[data.copyId, condition, data.workflowDirection, data.cyclePlan?.iteration,
      data.workflowDirection === 'passes' ? data.cyclePlan?.showC2Context !== false : '',
      submittedAt, sus, rawTlx, ...keys.map(key => ratings[key] ?? '')]]);
}

let surveyDraft;
function openEvaluation(step = 0) {
  const sections = surveySections(assignment.workflowDirection, assignment.schema.cyclePlan);
  const {name, max, items} = sections[step];
  surveyDraft ??= {...state.profile?.evaluation?.ratings};
  const workload = max === 100;
  const values = workload ? Array.from({length:21}, (_,i) => i*5) : Array.from({length:max}, (_,i) => i+1);
  if (max === 7) values.push('NA');
  const questions = items.map(([key,text],i) => {
    const ends = !workload ? ['Strongly disagree','Strongly agree'] : key === 'performance' ? ['Good','Poor'] : ['Low','High'];
    const choices = values.map(value => `<label><input required type="radio" name="${key}" value="${value}" ${surveyDraft[key] === value ? 'checked' : ''}><span>${value}</span></label>`).join('');
    return `<fieldset><legend>${max === 7 ? key.toUpperCase() : i+1}. ${h(text)}</legend>
      <div class="rating-ends"><span>${values[0]} · ${ends[0]}</span><span>${max} · ${ends[1]}</span></div>
      <div class="rating-options">${choices}</div></fieldset>`;
  }).join('');
  const last = step === sections.length - 1;
  dialog(`${step+1}/3 · ${name}`, `<div class="survey">
    <p>${['After annotation, rate the system you just used. Participation is optional. Saving shares your ratings with your assignment responses. Closing keeps unfinished answers only in this tab.',
      'Rate your workload for this assignment. For performance, 0 means good and 100 means poor.',
      'Rate your experience. Choose NA if an item did not apply. Saving replaces any earlier evaluation for this assignment.'][step]}</p>
    ${questions}${step === 0 ? '<small>SUS © Digital Equipment Corporation, 1986 · John Brooke</small>' : ''}
    </div>`, last ? 'Save evaluation' : 'Next', () => {
    if (!last) {
      openEvaluation(step+1);
      return false;
    }
    const result = scoreSurvey(surveyDraft, assignment.workflowDirection, assignment.schema.cyclePlan);
    if (!result) return false;
    state.profile ??= {};
    state.profile.evaluation = {ratings: result.ratings, submittedAt: new Date().toISOString()};
    save();
    $('evaluate').textContent = 'Evaluation ✓';
  });
  const modal = $('modal');
  modal.querySelector('.survey').onchange = ({target}) => {
    surveyDraft[target.name] = target.value === 'NA' ? 'NA' : Number(target.value);
  };
  if (step) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'outline';
    back.textContent = 'Back';
    back.onclick = () => openEvaluation(step-1);
    modal.querySelector('.panel-foot').prepend(back);
  }
  modal.scrollTop = 0;
  modal.querySelector('.icon').focus();
}
if (typeof module !== 'undefined') module.exports = {scoreSurvey, surveySections, evaluationCsv};
