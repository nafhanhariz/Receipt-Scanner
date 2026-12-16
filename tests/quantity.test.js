// Regression tests for the quantity interpretation rules in
// docs/requirements/quantity-and-unit-handling.md.
//
// Run with: node tests/quantity.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const context = vm.createContext({ console });

['Config.js', 'Matcher.js', 'Quantity.js'].forEach(file => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  vm.runInContext(source, context, { filename: file });
});

const interpret = context.interpretQuantityLine;
const parseQuantity = context.parseQuantityValue;
const normalizeUnit = context.normalizeUnit;
const isEligible = context.isQuantityEligible;

let failures = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures++;
    console.error(`not ok - ${name}`);
    console.error(`  ${error.message}`);
  }
}

function line(overrides) {
  return Object.assign({ quantity: 2, unit: '' }, overrides);
}

function config(overrides) {
  return Object.assign(
    { inventoryUnit: 'pcs', purchasingUnit: 'box', conversionFactor: 12 },
    overrides
  );
}

// Case A: quantity without an explicit unit.
test('Case A: no receipt unit applies the configured conversion', () => {
  const result = interpret(line({ quantity: 2, unit: '' }), config());
  assert.strictEqual(result.status, 'converted');
  assert.strictEqual(result.effectiveQuantity, 24);
  assert.strictEqual(result.conversionFactor, 12);
});

// Case B: quantity with an explicit matching purchasing unit.
test('Case B: receipt unit matches purchasing unit and is converted', () => {
  const result = interpret(line({ quantity: 2, unit: 'box' }), config());
  assert.strictEqual(result.status, 'converted');
  assert.strictEqual(result.effectiveQuantity, 24);
});

// Case C: explicit receipt unit wins over the configured purchasing unit.
test('Case C: receipt unit matching inventory unit is not converted', () => {
  const result = interpret(line({ quantity: 2, unit: 'pcs' }), config());
  assert.strictEqual(result.status, 'direct');
  assert.strictEqual(result.effectiveQuantity, 2);
});

// Case D: unreconcilable explicit unit must not update inventory.
test('Case D: unknown receipt unit requires review', () => {
  const result = interpret(line({ quantity: 2, unit: 'galon' }), config());
  assert.strictEqual(result.status, 'needs_review');
  assert.strictEqual(result.effectiveQuantity, null);
});

test('no configuration and no receipt unit requires review', () => {
  const result = interpret(line({ quantity: 2, unit: '' }), null);
  assert.strictEqual(result.status, 'needs_review');
  assert.strictEqual(result.effectiveQuantity, null);
});

test('explicit unit without configuration requires review', () => {
  const result = interpret(line({ quantity: 2, unit: 'pcs' }), null);
  assert.strictEqual(result.status, 'needs_review');
});

test('missing conversion factor blocks conversion', () => {
  const result = interpret(line({ quantity: 2, unit: '' }), config({ conversionFactor: '' }));
  assert.strictEqual(result.status, 'needs_review');
  assert.strictEqual(result.effectiveQuantity, null);
});

test('invalid conversion factor blocks conversion', () => {
  assert.strictEqual(interpret(line({}), config({ conversionFactor: 0 })).status, 'needs_review');
  assert.strictEqual(interpret(line({}), config({ conversionFactor: -3 })).status, 'needs_review');
  assert.strictEqual(interpret(line({}), config({ conversionFactor: 'abc' })).status, 'needs_review');
});

test('quantity missing or ambiguous requires review', () => {
  const result = interpret(line({ quantity: null }), config());
  assert.strictEqual(result.status, 'needs_review');
  assert.strictEqual(result.effectiveQuantity, null);
});

test('zero and negative quantities are rejected', () => {
  assert.strictEqual(interpret(line({ quantity: 0 }), config()).status, 'rejected');
  assert.strictEqual(interpret(line({ quantity: -2 }), config()).status, 'rejected');
});

test('decimal quantities are converted deterministically', () => {
  assert.strictEqual(interpret(line({ quantity: 1.5, unit: 'box' }), config()).effectiveQuantity, 18);
  assert.strictEqual(
    interpret(line({ quantity: 3, unit: 'box' }), config({ conversionFactor: 0.5 })).effectiveQuantity,
    1.5
  );
});

test('units are normalised before comparison', () => {
  assert.strictEqual(interpret(line({ unit: 'DUS' }), config({ purchasingUnit: 'dus' })).status, 'converted');
  assert.strictEqual(interpret(line({ unit: 'Pcs.' }), config({ inventoryUnit: 'pcs' })).status, 'direct');
  assert.strictEqual(interpret(line({ unit: 'krt' }), config({ purchasingUnit: 'karton', conversionFactor: 12 })).status, 'converted');
});

test('purchasing unit equal to inventory unit with factor 1 adds the quantity', () => {
  const result = interpret(
    line({ quantity: 4, unit: '' }),
    config({ inventoryUnit: 'box', purchasingUnit: 'box', conversionFactor: 1 })
  );
  assert.strictEqual(result.status, 'converted');
  assert.strictEqual(result.effectiveQuantity, 4);
});

test('only direct/converted items are eligible for stock updates', () => {
  assert.strictEqual(isEligible({ quantityStatus: 'direct', effectiveQuantity: 2 }), true);
  assert.strictEqual(isEligible({ quantityStatus: 'converted', effectiveQuantity: 24 }), true);
  assert.strictEqual(isEligible({ quantityStatus: 'needs_review', effectiveQuantity: null }), false);
  assert.strictEqual(isEligible({ quantityStatus: 'rejected', effectiveQuantity: null }), false);
});

test('parseQuantityValue handles numeric strings and separators', () => {
  assert.strictEqual(parseQuantity(2), 2);
  assert.strictEqual(parseQuantity('2'), 2);
  assert.strictEqual(parseQuantity('1.200'), 1200);
  assert.strictEqual(parseQuantity('1,200'), 1200);
  assert.strictEqual(parseQuantity('1,5'), 1.5);
  assert.strictEqual(parseQuantity('1.200,5'), 1200.5);
  assert.strictEqual(parseQuantity(''), null);
  assert.strictEqual(parseQuantity('abc'), null);
  assert.strictEqual(parseQuantity(0), 0);
});

test('normalizeUnit canonicalises receipt abbreviations', () => {
  assert.strictEqual(normalizeUnit('PCS'), 'pcs');
  assert.strictEqual(normalizeUnit('pcs.'), 'pcs');
  assert.strictEqual(normalizeUnit('Box'), 'dus');
  assert.strictEqual(normalizeUnit('DUS'), 'dus');
  assert.strictEqual(normalizeUnit('krt'), 'karton');
  assert.strictEqual(normalizeUnit(''), '');
});

if (failures) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('\nAll quantity tests passed.');
