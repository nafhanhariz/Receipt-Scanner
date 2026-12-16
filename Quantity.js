// Quantity interpretation and unit conversion.
//
// This module implements the rules from
// docs/requirements/quantity-and-unit-handling.md:
//   - receipt evidence (quantity + explicit unit) is interpreted against the
//     product's configured purchasing unit / inventory unit / conversion factor;
//   - conversion is deterministic application logic;
//   - ambiguous or unconfigured quantities fail safely and never update stock.

const QUANTITY_STATUS = {
  DIRECT: 'direct',
  CONVERTED: 'converted',
  NEEDS_REVIEW: 'needs_review',
  REJECTED: 'rejected'
};

function normalizeUnit(value) {
  const key = String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[.,]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  if (!key) return '';
  return UNIT_CANONICAL_MAP[key] || key;
}

// Accepts numbers as well as numeric strings produced by the UI or by Gemini.
// Handles Indonesian-style thousands separators ("1.200") and decimal commas.
function parseQuantityValue(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') return null;

  let text = value.trim();
  if (!text) return null;

  const hasComma = text.indexOf(',') !== -1;
  const hasDot = text.indexOf('.') !== -1;

  if (hasComma && hasDot) {
    // "1.200,5" -> "1200.5"
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    // Grouped thousands "1,200" vs decimal comma "1,5".
    text = /^-?\d{1,3}(,\d{3})+$/.test(text)
      ? text.replace(/,/g, '')
      : text.replace(',', '.');
  } else if (hasDot) {
    // Grouped thousands "1.200" vs decimal point "1.5".
    if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  }

  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function parseConversionFactor(value) {
  const factor = parseQuantityValue(value);
  return factor !== null && factor > 0 ? factor : null;
}

function roundQuantity(value) {
  return Math.round(value * 1000000) / 1000000;
}

// Returns the interpretation without mutating the line item.
// `config` is { inventoryUnit, purchasingUnit, conversionFactor } or null.
function interpretQuantityLine(item, config) {
  const quantity = parseQuantityValue(item && item.quantity);
  const observedUnit = normalizeUnit(item && item.unit);

  const inventoryUnitText = config && config.inventoryUnit
    ? String(config.inventoryUnit).trim()
    : '';
  const purchasingUnitText = config && config.purchasingUnit
    ? String(config.purchasingUnit).trim()
    : '';
  const inventoryUnit = normalizeUnit(inventoryUnitText);
  const purchasingUnit = normalizeUnit(purchasingUnitText);
  const conversionFactor = parseConversionFactor(config && config.conversionFactor);

  const result = {
    quantity: quantity,
    observedUnit: observedUnit,
    inventoryUnit: inventoryUnitText,
    purchasingUnit: purchasingUnitText,
    conversionFactor: conversionFactor,
    effectiveQuantity: null,
    status: QUANTITY_STATUS.NEEDS_REVIEW,
    reason: ''
  };

  if (quantity === null) {
    result.reason = 'Quantity is missing or not a number.';
    return result;
  }

  if (quantity <= 0) {
    result.status = QUANTITY_STATUS.REJECTED;
    result.reason = 'Quantity must be greater than zero.';
    return result;
  }

  // Case B/C: the receipt explicitly shows a unit.
  if (observedUnit) {
    const matchesInventoryUnit = !!inventoryUnit && observedUnit === inventoryUnit;
    const matchesPurchasingUnit = !!purchasingUnit && observedUnit === purchasingUnit;

    if (matchesInventoryUnit) {
      result.effectiveQuantity = roundQuantity(quantity);
      result.status = QUANTITY_STATUS.DIRECT;
      result.reason = 'Receipt unit matches the inventory unit.';
      return result;
    }

    if (matchesPurchasingUnit) {
      if (conversionFactor === null) {
        result.reason = 'Conversion factor is missing or invalid.';
        return result;
      }
      result.effectiveQuantity = roundQuantity(quantity * conversionFactor);
      result.status = QUANTITY_STATUS.CONVERTED;
      result.reason = 'Receipt unit matches the purchasing unit.';
      return result;
    }

    // Case D: the explicit unit cannot be reconciled with the configuration.
    result.reason = inventoryUnit || purchasingUnit
      ? `Receipt unit "${observedUnit}" does not match the configured units.`
      : `Receipt unit "${observedUnit}" has no product configuration.`;
    return result;
  }

  // Case A: no explicit unit on the receipt.
  if (!purchasingUnit) {
    result.reason = 'Purchasing unit is not configured.';
    return result;
  }
  if (conversionFactor === null) {
    result.reason = 'Conversion factor is missing or invalid.';
    return result;
  }

  result.effectiveQuantity = roundQuantity(quantity * conversionFactor);
  result.status = QUANTITY_STATUS.CONVERTED;
  result.reason = 'No receipt unit; applied the configured purchasing-unit conversion.';
  return result;
}

function isQuantityEligible(item) {
  return !!item &&
    (item.quantityStatus === QUANTITY_STATUS.DIRECT ||
      item.quantityStatus === QUANTITY_STATUS.CONVERTED) &&
    item.effectiveQuantity !== null &&
    Number.isFinite(Number(item.effectiveQuantity));
}

// Resolves the configuration for every eligible line item and stores the
// interpretation on the item for validation, logging and inventory updates.
function applyQuantityInterpretation(items, configMap) {
  const configs = configMap instanceof Map ? configMap : new Map();

  (items || []).forEach(item => {
    if (!item || (item.status !== 'matched' && item.status !== 'added')) return;

    const key = normalizeProductName(item.resolvedProduct || item.productName);
    const config = configs.get(key) || null;
    const result = interpretQuantityLine(item, config);

    item.observedUnit = result.observedUnit;
    item.inventoryUnit = result.inventoryUnit;
    item.purchasingUnit = result.purchasingUnit;
    item.effectiveQuantity = result.effectiveQuantity;
    item.quantityStatus = result.status;
    item.quantityReason = result.reason;
    item.appliedConversionFactor = result.status === QUANTITY_STATUS.CONVERTED
      ? result.conversionFactor
      : null;
  });
}

// Fails safe: quantity problems are logged and surfaced for human review, but
// the item is not eligible for an inventory update.
function flagQuantityIssues(items) {
  const issues = (items || []).filter(item =>
    item &&
    (item.status === 'matched' || item.status === 'added') &&
    (item.quantityStatus === QUANTITY_STATUS.NEEDS_REVIEW ||
      item.quantityStatus === QUANTITY_STATUS.REJECTED)
  );

  if (!issues.length) return issues;

  issues.forEach(item => {
    Logger.log(
      `Quantity issue for "${item.productName}" ` +
      `(${item.resolvedProduct || 'unresolved'}): ${item.quantityReason}`
    );
  });

  try {
    const ui = SpreadsheetApp.getUi();
    const lines = issues.slice(0, 10).map(item =>
      `• ${item.resolvedProduct || item.productName}: ${item.quantityReason}`
    );
    if (issues.length > 10) lines.push(`… and ${issues.length - 10} more.`);

    ui.alert(
      'Quantity review needed',
      `${issues.length} item(s) were not added to inventory.\n\n` +
      lines.join('\n') +
      '\n\nCheck the Inventory Master columns D (Purchasing Unit) and ' +
      'E (Conversion Factor), then scan again.',
      ui.ButtonSet.OK
    );
  } catch (error) {
    Logger.log(`Could not show the quantity review alert: ${error.message}`);
  }

  return issues;
}
