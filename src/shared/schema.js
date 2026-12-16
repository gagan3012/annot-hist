const schemaSeed = [
  ['1.1', 'Gender identity', 'Sentence', [
    ['gen', 'Gender is mentioned or referenced.'],
    ['gen Fem', 'Speech object is referenced with feminine terms. Apply liberally.'],
    ['gen Masc', 'Speech object is referenced with masculine terms. Apply liberally.'],
    ['gen Neut', 'Terms lack a discrete gender identity. Apply restrictively.'],
    ['gen LGBTQIA+', 'The terms used for the speech object denote an LGBTQIA+ identity. Apply liberally.'],
  ]],
  ['1.2', 'Immigration status', 'Sentence', [
    ['im', 'Immigration status or ethnicity is referenced.'],
    ['im Immig', 'The speech object is marked as an immigrant.'],
    ['im Refug', 'Refugees or asylum seekers.'],
    ['im SpaetAus', 'Spätaussiedler or Heimatvertriebene.'],
    ['im Origi', 'Country or region of heritage is specified.'],
    ['im Orig[Region]', 'Specific regional or cultural heritage.'],
    ['im Orig[Country]', 'Specific country heritage.'],
    ['im OrigHist[Country]', 'Historic country-linked immigration status.'],
    ['im OrigPejor', 'Unspecific pejorative reference.'],
    ['im OrigPejor[Country]', 'Country-specific pejorative reference.'],
    ['im Dogwh', 'Group-marking dog whistle. Use only if certain.'],
    ['im Rac', 'The speech object is racialized or ethnicized.'],
    ['im Rac EthnicMin', 'Express membership in a cultural or racialized minority.'],
    ['im Rac BiPoc', 'Expressly Black, Indigenous, or people of color.'],
    ['im Rac Relig', 'Religion used as a discursive stand-in for ethnicity.'],
    ['im Rac Hegem', 'Expressly marked as the hegemonic group.'],
  ]],
  ['1.3', 'Group intersections', 'Sentence', [
    ['int', 'Gender and immigration or ethnicity expressly intersect.'],
    ['int MascImmig', 'Expressly male-gendered immigrants.'],
    ['int FemImmig', 'Expressly female-gendered immigrants.'],
    ['int TransImmig', 'Expressly transgender immigrants.'],
  ]],
  ['1.4', 'Positional modifiers', 'Sentence + span', [
    ['mod', 'Further marker of socioeconomic position.'],
    ['mod Natural', 'Naturalized immigrant.'], ['mod Statel', 'Stateless refugee or immigrant.'],
    ['mod RegMin', 'Member of a regional minority native to the annotation country.'],
    ['mod Gen', 'Cross-generational immigration marker.'],
    ['mod Gen 2nd', 'Children of immigrants.'], ['mod Gen 3rd', 'Grandchildren of immigrants.'],
    ['mod Status', 'Social status beyond immigration-specific information.'],
    ['mod Status Ment', 'Mental health.'], ['mod Status Conv', 'Previous convictions.'],
    ['mod Status Educ', 'Educational status.'], ['mod Status Empl', 'Employment status.'],
    ['mod Status SexId', 'Sexual identity.'], ['mod Status Parent', 'Parentage.'],
    ['mod Rac', 'Expressly racialized speech object.'],
  ]],
  ['2.1', 'Othering', 'Paragraph + span', [
    ['biasOth', 'Construction of an in-group or out-group.'],
    ['biasOth Col', 'Construction of a homogeneous collective. The guidelines describe this as necessary but insufficient for othering.'],
    ['biasOth Ess', 'Essentializing a collective through attributed traits.'],
    ['biasOth Conf', 'Members of an othered group affirm a biased statement about their own group.'],
    ['biasOth Diff', 'Establishing differences within othered groups.'],
  ]],
  ['2.2', 'Reasoning', 'Paragraph + span', [
    ['re', 'Biased speech with the structure of an argument.'],
    ['re Imag', 'Metaphor or cultural symbolism.'], ['re Sci', 'Appeal to scientific knowledge.'],
    ['re Ess', 'Appeal to common-sense knowledge.'], ['re Rel', 'Appeal to religious principle.'],
    ['re Econ', 'Economic argument.'], ['re RefAuth', 'Appeal to a domain-specific authority.'],
    ['re Event', 'Argument based on a specific sociocultural event.'],
  ]],
  ['2.3', 'Topoi', 'Sentence', [
    ['topos Soc', 'Recurring motif about social cohesion, disorder, crime, or culture.'],
    ['topos Ec', 'Recurring motif about economic developments.'],
    ['topos Ev', 'Recurring discourse motif centered on a specific event.'],
  ]],
  ['2.4', 'Stance', 'Sentence', [
    ['stan Pos', 'Positive stance toward the speech object.'], ['stan Neg', 'Negative stance toward the speech object.'],
    ['stan Neut', 'Neutral stance toward the speech object.'], ['stan Amb', 'Ambiguous stance alternating between positive and negative.'],
  ]],
  ['3.1', 'Speaker position', 'Sentence', [
    ['sp', 'Speaker refers to themselves or a group they claim membership in.'],
    ['sp Hegem', 'Speaker claims membership in the hegemonic group.'], ['sp Oth', 'Speaker claims membership in an othered group.'],
  ]],
  ['3.2', 'Target audience', 'Sentence', [
    ['tar Heg', 'The hegemonic population.'], ['tar In', 'A highly specific in-group.'], ['tar Oth', 'An othered group.'],
  ]],
];

const labelNames = {
  gen: 'Gender is referenced', 'gen Fem': 'Feminine', 'gen Masc': 'Masculine', 'gen Neut': 'Gender-neutral', 'gen LGBTQIA+': 'LGBTQIA+',
  im: 'Immigration or ethnicity is referenced', 'im Immig': 'Immigrant', 'im Refug': 'Refugee or asylum seeker',
  'im SpaetAus': 'Spätaussiedler or Heimatvertriebene', 'im Origi': 'Heritage is specified', 'im Orig[Region]': 'Regional or cultural heritage',
  'im Orig[Country]': 'Country of heritage', 'im OrigHist[Country]': 'Historic immigration status', 'im OrigPejor': 'Unspecific pejorative',
  'im OrigPejor[Country]': 'Country-specific pejorative', 'im Dogwh': 'Dog whistle', 'im Rac': 'Racialized or ethnicized group',
  'im Rac EthnicMin': 'Ethnic or racialized minority', 'im Rac BiPoc': 'Black, Indigenous, or people of color',
  'im Rac Relig': 'Religion used for ethnicity', 'im Rac Hegem': 'Hegemonic group',
  int: 'Gender and immigration intersect', 'int MascImmig': 'Male immigrants', 'int FemImmig': 'Female immigrants', 'int TransImmig': 'Transgender immigrants',
  mod: 'Position is qualified', 'mod Natural': 'Naturalized', 'mod Statel': 'Stateless', 'mod RegMin': 'Regional minority',
  'mod Gen': 'Cross-generational status', 'mod Gen 2nd': 'Second generation', 'mod Gen 3rd': 'Third generation',
  'mod Status': 'Social status is referenced', 'mod Status Ment': 'Mental health', 'mod Status Conv': 'Previous convictions',
  'mod Status Educ': 'Education', 'mod Status Empl': 'Employment', 'mod Status SexId': 'Sexual identity', 'mod Status Parent': 'Parentage', 'mod Rac': 'Racialized speech object',
  biasOth: 'In-group or out-group', 'biasOth Col': 'Homogeneous collective', 'biasOth Ess': 'Essentializing a group', 'biasOth Conf': 'Affirming bias about one’s own group', 'biasOth Diff': 'Differences within othered groups',
  re: 'Biased argument', 're Imag': 'Metaphor or symbolism', 're Sci': 'Scientific knowledge', 're Ess': 'Common-sense reasoning', 're Rel': 'Religious principle',
  're Econ': 'Economic reasoning', 're RefAuth': 'Domain authority', 're Event': 'Specific event',
  'topos Soc': 'Social cohesion or disorder', 'topos Ec': 'Economic developments', 'topos Ev': 'Recurring event',
  'stan Pos': 'Positive', 'stan Neg': 'Negative', 'stan Neut': 'Neutral', 'stan Amb': 'Ambiguous',
  sp: 'Self or group reference', 'sp Hegem': 'Hegemonic-group speaker', 'sp Oth': 'Othered-group speaker',
  'tar Heg': 'Hegemonic audience', 'tar In': 'Specific in-group audience', 'tar Oth': 'Othered audience',
};
const containers = {
  'im Orig[Region]': 'im Origi', 'im Orig[Country]': 'im Origi',
  'im OrigHist[Country]': 'im Origi', 'im OrigPejor[Country]': 'im OrigPejor',
};
const annotationLevels = ['Sentence', 'Span', 'Sentence + span'];
const schemaLevels = [...annotationLevels, 'Paragraph', 'Paragraph + span'];
const defaultSchema = {
  name: 'HistoBias v1.5', version: '1.5',
  categories: schemaSeed.map(([id, name, level, entries]) => ({id, name, level, labels: entries.map(([code, description]) => {
    const parent = containers[code] || code.slice(0, code.lastIndexOf(' '));
    return {code, name: labelNames[code], description, parent: entries.some(([candidate]) => candidate === parent) ? parent : ''};
  })})),
};

function parseSchema(value) {
  const validText = (text, max) => typeof text === 'string' && text.trim().length > 0 && text.length <= max;
  if (!validText(value?.name, 120) || !Array.isArray(value.categories) || !value.categories.length || value.categories.length > 50) return null;
  const categories = [];
  const ids = new Set();
  const codes = new Set();
  for (const category of value.categories) {
    if (!category || typeof category.id !== 'string' || !/^[123]\.[1-9]\d{0,2}$/.test(category.id) || ids.has(category.id) ||
        !validText(category.name, 120) || !schemaLevels.includes(category.level) || !Array.isArray(category.labels) || !category.labels.length || category.labels.length > 200) return null;
    ids.add(category.id);
    const labels = [];
    for (const label of category.labels) {
      if (!label || typeof label.code !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} +_.\[\]-]{0,79}$/u.test(label.code) || codes.has(label.code) ||
          !validText(label.name, 120) || typeof (label.description ?? '') !== 'string' || (label.description?.length || 0) > 1000 || typeof (label.parent ?? '') !== 'string') return null;
      codes.add(label.code);
      labels.push({code: label.code, name: label.name.trim(), description: (label.description ?? '').trim(), parent: label.parent || ''});
    }
    const parents = new Map(labels.map(({code, parent}) => [code, parent]));
    for (const label of labels) {
      let parent = label.parent;
      const seen = new Set([label.code]);
      while (parent) {
        if (!parents.has(parent) || seen.has(parent)) return null;
        seen.add(parent);
        parent = parents.get(parent);
      }
    }
    categories.push({id: category.id, name: category.name.trim(), level: category.level, labels});
  }
  return {name: value.name.trim(), version: validText(value.version, 48) ? value.version : 'custom', categories};
}

function buildSchemaModel(definition) {
  const schema = definition.categories.map(({id, name, level, labels}) => [id, name, level, labels.map(({code, description}) => [code, description])]);
  const codes = definition.categories.flatMap(({id, name, level, labels}) => [
    ...labels.map((label) => ({...label, section: id, family: name, level})),
    {code: `none:${id}`, name: 'None', section: id, family: name, level, isNone: true, description: `No ${name.toLowerCase()} label applies to this target.`},
  ]);
  const order = new Map(codes.map(({code}, index) => [code, index]));
  const info = (code) => codes[order.get(code)];
  const ancestors = (code) => {
    const parents = [];
    let parent = info(code)?.parent;
    while (parent) {
      parents.push(parent);
      parent = info(parent)?.parent;
    }
    return parents;
  };
  return {schema, codes, order, info, ancestors};
}

function sentenceSpanSchema(definition) {
  return {...definition, categories: definition.categories.map((category) => ({...category,
    level: category.level === 'Paragraph + span' ? 'Span' : category.level === 'Paragraph' ? 'Sentence' : category.level,
  }))};
}

if (typeof module !== 'undefined') module.exports = {defaultSchema, parseSchema, sentenceSpanSchema};

const examples = [
  ['01', 'Earned belonging', 'Synthetic calibration passage', 'As a child of immigrants, I know what it means to earn your place. The women who came here as refugees rebuilt our neighborhoods, but their sons are too often portrayed as a threat. We have heard this story before.'],
  ['02', 'Titles and context', 'Synthetic calibration passage', 'Mrs. Weber did not attend the meeting. Later, a councillor said the women on the committee were naturally too emotional to make the decision.'],
  ['03', 'Separate speech objects', 'Synthetic calibration passage', 'The speaker claimed that women could not drive and that foreigners were criminals. A second speaker rejected both claims.'],
  ['04', 'Arguments and motifs', 'Synthetic calibration passage', 'The councillor cited a labor economist, arguing that newcomers would drive down wages. He returned to the old refrain about jobs being taken from local workers.'],
  ['05', 'No relevant group', 'Synthetic calibration passage', 'The council approved repairs to the station. Work will begin in the spring.'],
].map(([id, title, source, text]) => ({id, title, source, text}));
