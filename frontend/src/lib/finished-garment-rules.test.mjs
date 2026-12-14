import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableToIssue,
  isSubstyleName,
  normalizeGarmentType,
  validateCompletedPcs,
  validateIssueQuantity,
  validateNewGarment,
  validateVoid,
} from './finished-garment-rules.mjs';

const garment = (over = {}) => ({ garmentNumber: 'FG-TEST-0001', quantityPcs: 20, issuedPcs: 0, status: 'ACTIVE', ...over });

test('complete garment types are accepted, case-insensitively', () => {
  assert.equal(normalizeGarmentType('top'), 'TOP');
  assert.equal(normalizeGarmentType(' Dupatta '), 'DUPATTA');
  assert.equal(normalizeGarmentType('OTHER'), 'OTHER');
});

test('stitching substyles are never garment types', () => {
  assert.equal(normalizeGarmentType('TOP FRONT'), null);
  assert.equal(normalizeGarmentType('TOP BACK'), null);
  assert.equal(isSubstyleName('TOP FRONT'), true);
  assert.equal(isSubstyleName('TOP'), false);
});

test('unknown garment types are refused, not mapped', () => {
  assert.equal(normalizeGarmentType('SHIRT'), null);
  assert.equal(normalizeGarmentType(''), null);
});

test('finished quantity must be whole PCS greater than zero', () => {
  assert.equal(validateCompletedPcs('20').ok, true);
  assert.equal(validateCompletedPcs('2.5').ok, false);
  assert.equal(validateCompletedPcs('0').ok, false);
  assert.equal(validateCompletedPcs('-3').ok, false);
  assert.equal(validateCompletedPcs('').ok, false);
  assert.equal(validateCompletedPcs('abc').ok, false);
});

test('a new garment needs a complete type and PCS quantity', () => {
  assert.deepEqual(validateNewGarment({ garmentType: 'bottom', quantityPcs: '20' }), { ok: true, garmentType: 'BOTTOM', quantityPcs: 20 });
  assert.equal(validateNewGarment({ garmentType: 'TOP FRONT', quantityPcs: '20' }).ok, false);
  assert.equal(validateNewGarment({ garmentType: 'TOP', quantityPcs: '0' }).ok, false);
});

test('available quantity is the completed quantity less what was issued', () => {
  assert.equal(availableToIssue(garment()), 20);
  assert.equal(availableToIssue(garment({ issuedPcs: 12 })), 8);
  assert.equal(availableToIssue(garment({ status: 'VOID' })), 0);
});

test('partial issue is allowed; over-issue is refused', () => {
  assert.equal(validateIssueQuantity(garment(), '5').ok, true);
  assert.equal(validateIssueQuantity(garment(), '20').ok, true);
  const over = validateIssueQuantity(garment({ issuedPcs: 15 }), '6');
  assert.equal(over.ok, false);
  assert.match(over.error, /Only 5 PCS/);
});

test('void garments cannot be issued, and fractional issues are refused', () => {
  assert.equal(validateIssueQuantity(garment({ status: 'VOID' }), '1').ok, false);
  assert.equal(validateIssueQuantity(garment(), '1.5').ok, false);
});

test('a void needs a reason and nothing issued', () => {
  assert.equal(validateVoid(garment(), '').ok, false);
  assert.equal(validateVoid(garment(), 'Cut in error').ok, true);
  assert.equal(validateVoid(garment({ issuedPcs: 3 }), 'Cut in error').ok, false);
  assert.equal(validateVoid(garment({ status: 'VOID' }), 'again').ok, false);
});
