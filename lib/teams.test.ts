import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectTeams, appliesTo, teamsOf, parseTeams, IMPLICIT_TEAM, otherTeamsQuestions, questionBlocks } from './teams.ts';

// The real UMA Fall 2026 application's column headers (question text only)
const UMA = [
  "Timestamp",
  "Email Address",
  "Full Name",
  "Berkeley Email",
  "Phone Number",
  "Year",
  "Major(s)",
  "Minor(s)",
  "Have you applied to UMA before?",
  "If yes, which semester(s) did you apply?",
  "Are you an Underrepresented Minority (URM) Student?",
  "If yes, would you like to add any further explanation/context about being a URM Student?",
  "Please list your current commitments for this semester (academics, work, clubs, research, etc.) For each, also include the name and an estimated weekly time commitment.",
  "Why UMA & What do you hope to gain from being a part of UMA? (Max 200 words)",
  "Are you applying to Strategy?",
  "Are you applying to Events?",
  "Are you applying to Design?",
  "1) Please explain your interest or qualifications for the UMA Strategy Team. (Max 150 words)",
  "2) Pick a favorite brand and talk about something they did that impacted you as a consumer (either positively or negatively), and explain why it has made you interested in marketing. (Max 100 words)",
  "3) Case Question: Duolingo, a language-learning platform that leverages gamification and streak mechanics to make education engaging, is looking to deepen brand affinity and daily usage among college students. The company is seeking innovative and impactful strategies that fit naturally into student routines and campus culture. Previous growth has come from marketing Duolingo’s bite-sized daily lessons, social leaderboard competition, and viral, unhinged social media presence. \nYour task is to develop a comprehensive marketing campaign for Duolingo focusing on increasing brand awareness and daily app engagement among college students. (Max 300 words)",
  "1) Please explain your interest or qualifications for the UMA Events Team. (Max 150 words)",
  "2A) If you could host any event with an unlimited budget, what would it be? (Max 100 words)",
  "2B) Then, create a visual to promote the event (flyer, social media post, video trailer, etc.) and attach it as a PNG, PDF, etc. Make sure the file is viewable by everyone.",
  "3) Case Question: You're a consultant for an early-stage startup that makes a cleaning product for travel gear (suitcases, backpacks, and carry-ons) designed to remove stains and keep the travel gear looking new. The brand has zero existing awareness among college students and no established audience to build from. Their goal is to test whether Gen Z is a viable audience and generate initial brand awareness through an on-campus activation. \nDescribe/Explain:\n1) Event Concept: Include location, target audience, activities, what students would experience, why you chose this concept, and what personal experience or unmet need(s) shaped the idea.\n2) Promotion: How you'd get students who've never heard of the brand to actually stop and engage with a product they didn't know they needed.\n3) Evaluation: How you'd measure whether this test successfully proved student interest. (Max 300 words)",
  "1) Please explain your interest or qualifications for the UMA Design Team. (Max 150 words)",
  "2) You're tasked with creating a new holiday. What are we celebrating? (Max 100 words)",
  "3) Case Question: This company (name ideas may include but are not limited to: WeatherDrop, SkySupply, Cloudly) is an on-demand weather delivery service that lets customers customize and schedule the perfect weather for any occasion. From sunshine and snow to thunderstorms and fog, users can order atmospheric conditions straight to their location. \n1) Create a poster or website landing page for a fictional weather delivery company. \n2) Create a simple logo and include this logo on your website or poster. \nConsider font, color, and imagery in your deliverable and create a compelling narrative that clearly sells the product to target audiences. \n(We recommend using Figma for website designs and Adobe products such as Illustrator or Photoshop for posters, but feel free to use whichever medium you feel most comfortable with.) \n3) Please share a link to your design along with a document explaining your design process and decisions as a Google Drive link. Make sure to share it with us! (Max 300 words)",
  "Please add a link to your portfolio/website OR a Google Drive link with 3-5 pieces of your past creative work!",
  "Please upload your resume using the following naming format: firstname_lastname_resume",
  "How did you hear about UMA?",
  "Any remaining comments, questions or concerns?"
];

test('detects the three teams, their Yes/No columns and question blocks', () => {
  const t = detectTeams(UMA);
  assert.deepEqual(t.map((x) => x.name), ['Strategy', 'Events', 'Design']);
  assert.deepEqual(t.map((x) => x.column), ['Are you applying to Strategy?', 'Are you applying to Events?', 'Are you applying to Design?']);
  assert.deepEqual(t.map((x) => x.questions.length), [3, 4, 3]);
  assert.ok(t[0].questions[0].startsWith('1) Please explain your interest or qualifications for the UMA Strategy'));
  assert.ok(t[1].questions[1].startsWith('2A) If you could host'));
  assert.ok(t[2].questions[2].startsWith('3) Case Question: This company'));
});

test('no team columns, no teams', () => {
  assert.deepEqual(detectTeams(['Name', 'Why UMA']), []);
});

test('appliesTo reads Yes answers; the implicit team takes everyone', () => {
  const team = { name: 'Strategy', column: 'Are you applying to Strategy?', scoreFields: ['Why'] };
  assert.equal(appliesTo({ 'Are you applying to Strategy?': 'Yes' }, team), true);
  assert.equal(appliesTo({ 'Are you applying to Strategy?': ' yes!' }, team), true);
  assert.equal(appliesTo({ 'Are you applying to Strategy?': 'No' }, team), false);
  assert.equal(appliesTo({}, team), false);
  assert.equal(appliesTo({}, IMPLICIT_TEAM(['Why'])), true);
});

test('teamsOf: stored teams, or one implicit team with every scored column', () => {
  const stored = [{ name: 'Events', column: 'E?', scoreFields: ['Why'] }];
  assert.deepEqual(teamsOf({ teams: stored, score_fields: ['Why', 'X'] }), stored);
  assert.deepEqual(teamsOf({ teams: null, score_fields: ['Why', 'X'] }), [{ name: '', column: null, scoreFields: ['Why', 'X'] }]);
});

test('parseTeams validates names, columns, questions and graders', () => {
  const headers = ['Name', 'Why', 'S?', 'E?', 'SQ'];
  const graders = ['a@x.edu', 'b@x.edu', 'c@x.edu'];
  const ok = parseTeams([{ name: ' Strategy ', column: 'S?', scoreFields: ['Why', 'SQ'], graderEmails: ['A@x.edu', 'b@x.edu'] }], headers, graders);
  assert.deepEqual(ok, { ok: true, teams: [{ name: 'Strategy', column: 'S?', scoreFields: ['Why', 'SQ'], graderEmails: ['a@x.edu', 'b@x.edu'] }] });
  const bad = (t: unknown) => parseTeams(t, headers, graders).ok;
  assert.equal(bad('nope'), false);
  assert.equal(bad([]), false);                                                                                     // empty list
  assert.equal(bad([{ name: '', column: 'S?', scoreFields: ['Why'], graderEmails: graders }]), false);             // no name
  assert.equal(bad([{ name: 'S', column: 'Zzz', scoreFields: ['Why'], graderEmails: graders }]), false);           // unknown column
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: [], graderEmails: graders }]), false);                 // no questions
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: ['Nope'], graderEmails: graders }]), false);           // unknown question
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: ['S?'], graderEmails: graders }]), false);             // scoring its own Yes/No column
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: ['Why'], graderEmails: ['a@x.edu'] }]), false);       // 1 grader
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: ['Why'], graderEmails: ['a@x.edu', 'zz@x.edu'] }]), false); // not a grader
  assert.equal(bad([{ name: 'S', column: 'S?', scoreFields: ['Why'], graderEmails: graders }, { name: 's', column: 'E?', scoreFields: ['Why'], graderEmails: graders }]), false); // duplicate name
});

test('an essay that mentions "applying to" is not a team: team columns hold Yes/No answers', () => {
  const headers = ['Name', 'Why are you applying to UMA?', 'Are you applying to Strategy?'];
  const rows = [
    { Name: 'A', 'Why are you applying to UMA?': 'I love marketing and want to grow.', 'Are you applying to Strategy?': 'Yes' },
    { Name: 'B', 'Why are you applying to UMA?': 'Friends recommended it.', 'Are you applying to Strategy?': '' },
  ];
  assert.deepEqual(detectTeams(headers, rows).map((t) => t.name), ['Strategy']);
  assert.deepEqual(detectTeams(headers).map((t) => t.name), ['UMA', 'Strategy']); // headers alone can't tell
});

test('team names that clash with object internals are refused', () => {
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    assert.equal(parseTeams([{ name, column: 'S?', scoreFields: ['Why'], graderEmails: ['a@x.edu', 'b@x.edu'] }], ['Why', 'S?'], ['a@x.edu', 'b@x.edu']).ok, false);
  }
});

test('otherTeamsQuestions hides every other team\'s whole block, scored or not', () => {
  const blocks = detectTeams(UMA);
  const block = (n: string) => blocks.find((b) => b.name === n)!.questions;
  // Strategy scores only 1) and 3); Design scores only its 3)
  const teams = [
    { name: 'Strategy', column: 'Are you applying to Strategy?', scoreFields: [block('Strategy')[0], block('Strategy')[2]] },
    { name: 'Events', column: 'Are you applying to Events?', scoreFields: block('Events') },
    { name: 'Design', column: 'Are you applying to Design?', scoreFields: [block('Design')[2]] },
  ];
  const hidden = otherTeamsQuestions(UMA, teams, 'Strategy');
  for (const q of [...block('Events'), ...block('Design')]) assert.ok(hidden.includes(q), q.slice(0, 40));
  // Strategy's own unscored 2) stays visible to Strategy graders
  for (const q of block('Strategy')) assert.ok(!hidden.includes(q));
  // Shared questions and Yes/No columns stay
  for (const q of ['Full Name', 'Why UMA & What do you hope to gain from being a part of UMA? (Max 200 words)', 'Are you applying to Design?']) {
    assert.ok(!hidden.includes(q), q);
  }
  // Design graders don't see Strategy's unscored 2)
  assert.ok(otherTeamsQuestions(UMA, teams, 'Design').includes(block('Strategy')[1]));
});

test('otherTeamsQuestions: a column one team scores and another shares is never hidden from the scorer', () => {
  const teams = [
    { name: 'Strategy', column: 'Are you applying to Strategy?', scoreFields: ['Why UMA & What do you hope to gain from being a part of UMA? (Max 200 words)'] },
    { name: 'Design', column: 'Are you applying to Design?', scoreFields: ['Why UMA & What do you hope to gain from being a part of UMA? (Max 200 words)'] },
  ];
  assert.ok(!otherTeamsQuestions(UMA, teams, 'Strategy').includes('Why UMA & What do you hope to gain from being a part of UMA? (Max 200 words)'));
});

test('otherTeamsQuestions: the implicit team hides nothing', () => {
  assert.deepEqual(otherTeamsQuestions(UMA, [IMPLICIT_TEAM(['Full Name'])], ''), []);
});

test('otherTeamsQuestions: another team\'s questions stay hidden even if its "1)" mentions my team\'s name', () => {
  const H = ['Are you applying to Strategy?', 'Are you applying to Events?', '1) Strategy Team: why?', '2) s2', '1) Events Team: your event strategy', '2) e2'];
  const teams = [
    { name: 'Strategy', column: H[0], scoreFields: ['1) Strategy Team: why?'] },
    { name: 'Events', column: H[1], scoreFields: ['1) Events Team: your event strategy', '2) e2'] },
  ];
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Strategy'), ['1) Events Team: your event strategy', '2) e2']);
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Events'), ['1) Strategy Team: why?', '2) s2']);
});

test('otherTeamsQuestions: an essay like "Why are you applying to UMA?" is not mistaken for a team', () => {
  const H = ['Why are you applying to UMA?', 'Are you applying to Strategy?', 'Are you applying to Design?',
    '1) Interest in the UMA Strategy Team', '2) s2', '1) Interest in the UMA Design Team', '2) d2'];
  const teams = [
    { name: 'Strategy', column: H[1], scoreFields: [H[3]] },
    { name: 'Design', column: H[2], scoreFields: [H[5]] },
  ];
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Strategy'), [H[5], H[6]]);
  assert.ok(!otherTeamsQuestions(H, teams, 'Strategy').includes(H[0]));
});

test('otherTeamsQuestions: a team renamed in setup still has its block found by its column', () => {
  const H = ['Are you applying to Strategy?', 'Are you applying to Design?', '1) Strategy Team: why?', '2) s2', '1) Design Team: why?', '2) d2'];
  const teams = [
    { name: 'Strat', column: H[0], scoreFields: [H[2]] },
    { name: 'Creative', column: H[1], scoreFields: [H[4]] },
  ];
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Strat'), [H[4], H[5]]);
});

test('questionBlocks: a longer team name wins over one inside it', () => {
  const H = ['1) Why the UMA Design Team?', '2) d2', '1) Why the UMA Product Design Team?', '2) pd2'];
  const b = questionBlocks(H, ['Design', 'Product Design']);
  assert.deepEqual(b['Design'], [H[0], H[1]]);
  assert.deepEqual(b['Product Design'], [H[2], H[3]]);
});

test('questionBlocks: names ending in punctuation, and line breaks inside a name', () => {
  const H = ['1) Why Events (Spring) team?', '2) e2', '1) Why the Social\nMedia Team?', '2) sm2'];
  const b = questionBlocks(H, ['Events (Spring)', 'Social Media']);
  assert.deepEqual(b['Events (Spring)'], [H[0], H[1]]);
  assert.deepEqual(b['Social Media'], [H[2], H[3]]);
});

test('otherTeamsQuestions: block found by the team name when the Yes/No column words it differently', () => {
  const H = ['Are you applying to Strategy?', 'Are you applying to the UMA Design team?', '1) Strategy Team: why?', '2) s2', '1) Why the Design team?', '2) d2'];
  const teams = [
    { name: 'Strategy', column: H[0], scoreFields: [H[2]] },
    { name: 'Design', column: H[1], scoreFields: [H[4]] },
  ];
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Strategy'), [H[4], H[5]]);
});

test('questionBlocks: a team\'s own name beats another team\'s alias', () => {
  const H = ['1) Why the Strategy Team?', '2) s2', '1) Why the Events Team?', '2) e2'];
  const b = questionBlocks(H, ['Strategy', 'Events'], { Strategy: ['Events'], Events: ['Strategy'] });
  assert.deepEqual(b['Strategy'], [H[0], H[1]]);
  assert.deepEqual(b['Events'], [H[2], H[3]]);
});

test('questionBlocks: no lookbehind in the patterns (older Safari)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('./teams.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('(?<'));
});

test('otherTeamsQuestions: "Product Design" keeps its block when its column says "the UMA Product Design team"', () => {
  const H = ['Are you applying to Design?', 'Are you applying to the UMA Product Design team?',
    '1) Why the Design Team?', '2) d2', '1) Why the Product Design Team?', '2) pd2'];
  const teams = [
    { name: 'Design', column: H[0], scoreFields: [H[2]] },
    { name: 'Product Design', column: H[1], scoreFields: [H[4]] },
  ];
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Design'), [H[4], H[5]]);
  assert.deepEqual(otherTeamsQuestions(H, teams, 'Product Design'), [H[2], H[3]]);
});
