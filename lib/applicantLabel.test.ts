import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicantLabel } from './applicantLabel.ts';

const label = (fields: Record<string, string>, row = 0) => applicantLabel(Object.keys(fields), fields, row);

test('finds a name column however the form words it', () => {
  for (const h of ['Name', 'Full Name', 'full name', 'What is your name?', 'Name (First and Last)', 'Your Name', 'Applicant Name']) {
    assert.equal(label({ 'Class Year': 'Class of 2029', [h]: 'Jane Doe', Email: 'j@x.edu' }), 'Jane Doe', h);
  }
});

test('joins separate first and last name columns', () => {
  assert.equal(label({ Year: 'Class of 2028', 'First Name': 'Jane', 'Last Name': 'Doe' }), 'Jane Doe');
  assert.equal(label({ 'first name': 'Jane', 'last name (surname)': 'Doe' }), 'Jane Doe');
  assert.equal(label({ 'First name': 'Jane' }), 'Jane');
});

test('a preferred name wins over the legal first name', () => {
  assert.equal(label({ 'First Name': 'Janet', 'Preferred Name': 'Jane', 'Last Name': 'Doe' }), 'Jane Doe');
});

test('ignores columns that only mention a name in passing', () => {
  const f = { 'Class Year': '2029', 'Name of a club you admire': 'UMA', 'Company name (if any)': 'Acme', Email: 'j@x.edu' };
  assert.equal(label(f), 'j@x.edu');
});

test('falls back to email, then the row number', () => {
  assert.equal(label({ Year: '2029', 'Email Address': 'j@x.edu' }), 'j@x.edu');
  assert.equal(label({ Year: '2029' }, 4), 'Application #5');
  assert.equal(label({ Name: '  ', Email: '' }, 0), 'Application #1');
});
