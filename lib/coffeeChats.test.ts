import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectChatColumns, matchCoffeeChats, normalizeName } from './coffeeChats.ts';

const APP_HEADERS = ['Timestamp', 'Email Address', 'Full Name', 'Berkeley Email', 'Year'];
const app = (id: number, name: string, email: string, berkeley = email) => ({
  id,
  fields: { Timestamp: 't', 'Email Address': email, 'Full Name': name, 'Berkeley Email': berkeley, Year: 'Sophomore' },
});

const CHAT_HEADERS = [
  'Timestamp', 'Email Address', 'Your Full Name', 'Date of Chat', 'Applicant Full Name',
  'Applicant Email', 'Applicant Grade Level', 'General Thoughts and Vibes', 'Green Flags', 'Red Flags',
];
const chat = (applicantName: string, applicantEmail: string, extra: Record<string, string> = {}) => ({
  Timestamp: '8/28/2026 9:58:16', 'Email Address': 'member@berkeley.edu', 'Your Full Name': 'Rohan Bhagat',
  'Date of Chat': '8/28/2026', 'Applicant Full Name': applicantName, 'Applicant Email': applicantEmail,
  'Applicant Grade Level': 'Sophomore', 'General Thoughts and Vibes': 'great chat', 'Green Flags': '', 'Red Flags': 'n/a',
  ...extra,
});

const match = (apps: ReturnType<typeof app>[], chats: ReturnType<typeof chat>[]) =>
  matchCoffeeChats(APP_HEADERS, apps, CHAT_HEADERS, chats);

test('detects the UMA coffee chat form columns', () => {
  assert.deepEqual(detectChatColumns(CHAT_HEADERS), {
    applicantName: 'Applicant Full Name',
    applicantEmail: 'Applicant Email',
    member: 'Your Full Name',
    date: 'Date of Chat',
  });
});

test('refuses a sheet with no applicant name or email column', () => {
  assert.throws(() => detectChatColumns(['Timestamp', 'Your Full Name', 'Notes']), /applicant/i);
});

test('normalizeName drops case, accents, punctuation and nicknames in parentheses', () => {
  assert.equal(normalizeName('  Madeline (Maddie) Fong '), 'madeline fong');
  assert.equal(normalizeName('José  Ñúñez-Smith'), 'jose nunez smith');
});

test('matches on email, ignoring case, against any email column of the application', () => {
  const apps = [app(1, 'Anna Lee', 'anna@gmail.com', 'anna_l.ee@berkeley.edu'), app(2, 'Bo Kim', 'bo@berkeley.edu')];
  const out = match(apps, [chat('Ana Lee', 'ANNA_L.EE@berkeley.edu'), chat('Bo', 'bo@berkeley.edu')]);
  assert.deepEqual(out.map((c) => c.applicationId), [1, 2]);
});

test('falls back to the name when the chat used a different email', () => {
  const out = match([app(7, 'Hillary Chi', 'hillarychi@berkeley.edu')], [chat('hillary chi', 'hillaryclairechi@gmail.com')]);
  assert.equal(out[0].applicationId, 7);
});

test('matches first + last name when the application has a middle name', () => {
  const out = match([app(3, 'Emily Hongkyung Lim', 'emily@x.edu')], [chat('Emily Lim', 'other@x.edu')]);
  assert.equal(out[0].applicationId, 3);
});

test('a personal email tied to an applicant by name links their other chats too', () => {
  const apps = [app(4, 'Rebecca Han', 'rebecca.han@berkeley.edu')];
  const out = match(apps, [chat('Rebecca Han', 'rebeccalovesmath@gmail.com'), chat('Rebecca (idk last name)', 'rebeccalovesmath@gmail.com')]);
  assert.deepEqual(out.map((c) => c.applicationId), [4, 4]);
});

test('leaves a chat unmatched when the name fits two applicants or none', () => {
  const apps = [app(5, 'Caitlin Lee', 'a@x.edu'), app(6, 'Caitlin Lee', 'b@x.edu')];
  const out = match(apps, [chat('Caitlin Lee', 'c@x.edu'), chat('Nobody Here', 'n@x.edu')]);
  assert.deepEqual(out.map((c) => c.applicationId), [null, null]);
});

test('keeps member, date, applicant and the non-empty note columns', () => {
  const [c] = match([app(1, 'Anna Lee', 'anna@x.edu')], [chat('Anna Lee', 'anna@x.edu')]);
  assert.equal(c.member, 'Rohan Bhagat');
  assert.equal(c.chatDate, '8/28/2026');
  assert.equal(c.applicantName, 'Anna Lee');
  assert.equal(c.applicantEmail, 'anna@x.edu');
  assert.deepEqual(c.notes, [
    { label: 'Applicant Grade Level', value: 'Sophomore' },
    { label: 'General Thoughts and Vibes', value: 'great chat' },
    { label: 'Red Flags', value: 'n/a' },
  ]);
});

test('skips blank rows', () => {
  const blank = Object.fromEntries(CHAT_HEADERS.map((h) => [h, ' '])) as ReturnType<typeof chat>;
  assert.equal(match([app(1, 'A B', 'a@x.edu')], [blank]).length, 0);
});

test('a chat with a blank applicant email still matches by name', () => {
  const out = match([app(9, 'Lani Kim', 'lanikxo@berkeley.edu')], [chat('Lani Kim', '')]);
  assert.equal(out[0].applicationId, 9);
});

test('an email claimed by two applications is settled by name, or left unmatched', () => {
  // Both applications list victim@berkeley.edu (one typed it into a self-reported field)
  const apps = [app(1, 'Real Owner', 'victim@berkeley.edu'), app(2, 'Someone Else', 'x@gmail.com', 'victim@berkeley.edu')];
  const out = match(apps, [chat('Real Owner', 'victim@berkeley.edu'), chat('Unknown Person', 'victim@berkeley.edu')]);
  assert.deepEqual(out.map((c) => c.applicationId), [1, null]);
});

test('a shared email does not override a different, unique name match', () => {
  const apps = [app(1, 'Ann Ash', 'dup@x.edu'), app(2, 'Bea Bell', 'b@x.edu', 'dup@x.edu'), app(3, 'Cy Cole', 'c@x.edu')];
  const out = match(apps, [chat('Cy Cole', 'dup@x.edu')]);
  assert.equal(out[0].applicationId, 3);
});

test('a resubmission (same email, same name) attaches the chat to the latest application', () => {
  const apps = [app(4, 'Nathan Diaz', 'nd@berkeley.edu'), app(13, 'Nathan Diaz', 'nd@berkeley.edu')];
  const out = match(apps, [chat('Nate', 'ND@berkeley.edu')]);
  assert.equal(out[0].applicationId, 13);
});

test('same name and typed email but different Google-verified emails is not a resubmission', () => {
  const apps = [app(4, 'Nathan Diaz', 'victim@gmail.com', 'nd@berkeley.edu'), app(13, 'Nathan Diaz', 'other@gmail.com', 'nd@berkeley.edu')];
  const out = match(apps, [chat('Nathan Diaz', 'nd@berkeley.edu')]);
  assert.equal(out[0].applicationId, null);
});

test('when the email and a unique name point to different applicants, leave it for the admin', () => {
  const apps = [app(1, 'Ann Ash', 'ann@x.edu'), app(2, 'Bea Bell', 'bea@x.edu')];
  const out = match(apps, [chat('Bea Bell', 'ann@x.edu')]);
  assert.equal(out[0].applicationId, null);
});

// Info session attendance: the applicant fills in the form themselves
import { detectAttendanceColumns, matchInfoSessions } from './coffeeChats.ts';
const IS_HEADERS = ['Timestamp', 'Full name', 'Berkeley email', 'Which info session did you attend?'];
const att = (name: string, mail: string, which = 'Tuesday 1/20') =>
  ({ Timestamp: 't', 'Full name': name, 'Berkeley email': mail, 'Which info session did you attend?': which });

test('detects the info session form columns', () => {
  assert.deepEqual(detectAttendanceColumns(IS_HEADERS), {
    applicantName: 'Full name',
    applicantEmail: 'Berkeley email',
    member: undefined,
    date: 'Which info session did you attend?',
  });
});

test('refuses an attendance sheet with no name or email column', () => {
  assert.throws(() => detectAttendanceColumns(['Timestamp', 'Session']), /name|email/i);
});

test('matches info session attendees by email, then name, with the session kept', () => {
  const apps = [app(1, 'Anna Lee', 'anna@x.edu'), app(2, 'Bo Kim', 'bo@x.edu')];
  const out = matchInfoSessions(APP_HEADERS, apps, IS_HEADERS, [att('Anna Lee', 'ANNA@x.edu'), att('Bo Kim', 'bo.personal@gmail.com'), att('Nobody', 'n@x.edu')]);
  assert.deepEqual(out.map((r) => r.applicationId), [1, 2, null]);
  assert.equal(out[0].chatDate, 'Tuesday 1/20');
  assert.deepEqual(out[0].notes, []);
});
