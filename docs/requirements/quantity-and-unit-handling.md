# Quantity and Unit Handling
**Status:** Proposed  
**Priority:** High  
**Scope:** Receipt extraction, product configuration, quantity interpretation, and inventory updates.

## 1. Problem Statement

The current receipt-scanning pipeline extracts product names, quantities, and units using Gemini.

However, receipts frequently contain packaging information that affects how purchased quantities should be interpreted.

For example:

| Receipt description | Quantity column |
|---|---:|
| ABC Sachet 12 × 10 g | 1 |
| ABC Sachet 12 × 10 g | 2 |

The quantity column represents the number of purchasing units, while the product description contains packaging information.

The inventory may track stock using an entirely different unit.

The current implementation does not adequately distinguish between:
- Quantity purchased.
- Purchasing unit.
- Inventory unit.
- Conversion between purchasing and inventory units.

Additionally, Gemini sometimes produces incorrect quantity interpretations, particularly when the receipt layout is unclear or `responseSchema` is not enforced.

## 2. Design Principles

The implementation must follow these principles:

1. **Structured extraction:** Gemini must return data conforming to a defined response schema.
2. **Preservation of evidence:** Original receipt information must remain available for validation and debugging.
3. **User-defined configuration:** Users determine their preferred purchasing units and inventory units.
4. **Deterministic conversion:** Quantity conversion must be handled by application logic, not inferred by Gemini.
5. **Fail safely:** Ambiguous or inconsistent quantities must not silently update inventory.
6. **Historical integrity:** Changes to product configurations must not retroactively alter previously processed transactions.

## 3. Data Model

### 3.1 Receipt Extraction

Gemini is responsible for extracting information visible on the receipt.

Proposed extraction schema:

| Field | Type | Description |
|---|---|---|
| productName | STRING | Product name as printed |
| quantityText | STRING | Original quantity notation |
| quantity | NUMBER / NULL | Numeric quantity when unambiguous |
| unit | STRING / NULL | Unit explicitly observed on the receipt |
| descriptionText | STRING | Relevant product description as printed |

Example:

```json
{
  "productName": "ABC Sachet 12 x 10 g",
  "quantityText": "1",
  "quantity": 1,
  "unit": null,
  "descriptionText": "ABC Sachet 12 x 10 g"
}
```

Requirements:

- `quantityText` must preserve the original quantity notation.
- `quantity` must represent the quantity column, not packaging information from the product description.
- `unit` must only contain an explicitly identifiable receipt unit.
- Unknown units must be represented as `null`, not automatically assigned `pcs`.
- Ambiguous numeric interpretations must not be silently converted into a guessed value.
- The extraction process must use Gemini's `responseSchema`.
- The original extracted information must remain available throughout subsequent processing stages.

### 3.2 Product Configuration

Users must be able to define purchasing and inventory units independently.

The existing `Inventory Master` sheet currently contains:

`Product | Quantity | Unit`

Proposed structure:

| Column | Field | Description |
|---|---|---|
| A | Product | Canonical product name |
| B | Quantity | Current inventory balance |
| C | Unit | Inventory unit |
| D | Purchasing Unit | User-defined default purchasing unit |
| E | Conversion Factor | Number of inventory units per purchasing unit |

Example:

| Product | Quantity | Unit | Purchasing Unit | Conversion Factor |
|---|---:|---|---|---:|
| ABC Sachet | 120 | pcs | box | 12 |
| Mineral Water | 48 | bottle | carton | 24 |
| Cooking Oil | 20 | litre | jerigen | 5 |
| Instant Coffee | 10 | box | box | 1 |

The conversion factor represents:

`1 Purchasing Unit = Conversion Factor × Inventory Unit`

Requirements:

- Purchasing unit configuration is defined by the user.
- Each product has one default purchasing unit for the MVP.
- Conversion factors must be positive numbers.
- A conversion factor of 1 is valid.
- Existing inventory units remain authoritative for stock representation.
- Configuration changes apply only to future transactions.
- Existing inventory records must remain compatible during migration.

## 4. Quantity Interpretation and Conversion

The application must distinguish between receipt evidence and configured purchasing information.

### 4.1 Interpretation Rules

**Case A: Receipt quantity without an explicit unit**

Example:

Receipt:
- Product: ABC Sachet 12 × 10 g
- Quantity: 2
- Unit: Not specified

Product configuration:
- Purchasing unit: Box
- Inventory unit: Pcs
- Conversion factor: 12

Interpretation:

- Purchase quantity: 2
- Purchasing unit: Box (from user configuration)
- Inventory quantity: 24 Pcs

**Case B: Receipt quantity with an explicit matching unit**

Receipt:
- Quantity: 2
- Unit: Box

Configuration:
- Purchasing unit: Box
- Inventory unit: Pcs
- Conversion factor: 12

Result: 24 Pcs.

**Case C: Receipt unit differs from configured purchasing unit**

Receipt:
- Quantity: 2
- Unit: Pcs

Configuration:
- Purchasing unit: Box
- Inventory unit: Pcs
- Conversion factor: 12

Result: 2 Pcs, not 24 Pcs.

The explicitly observed receipt unit takes precedence over the configured default when it is identifiable and compatible with the inventory unit.

**Case D: Receipt unit cannot be interpreted**

If the receipt explicitly contains a unit that the application cannot reconcile with the product configuration, the transaction must be flagged for human review.

It must not automatically apply the configured conversion factor.

### 4.2 Conversion Formula

When the receipt unit matches the configured purchasing unit, or no receipt unit is specified:

`Effective Quantity = Purchase Quantity × Conversion Factor`

When the receipt unit directly matches the inventory unit:

`Effective Quantity = Purchase Quantity`

Other conversions require an explicitly configured relationship. The MVP must not invent additional conversions.

## 5. Processing Pipeline

The receipt-processing pipeline must follow this sequence:

1. **Receipt ingestion:** Receive the uploaded receipt image.
2. **Structured extraction:** Gemini extracts product information using `responseSchema`.
3. **Extraction validation:** Validate numeric quantities, missing values, and extracted units.
4. **Product matching:** Match extracted product names against the user's inventory.
5. **Configuration lookup:** Retrieve the matched product's purchasing unit, inventory unit, and conversion factor.
6. **Quantity interpretation:** Determine which unit applies using receipt evidence and user configuration.
7. **Quantity conversion:** Calculate the effective inventory quantity using deterministic application logic.
8. **Validation:** Check for missing configuration, incompatible units, and ambiguous quantities.
9. **Inventory update:** Only eligible transactions may update inventory.
10. **Logging:** Preserve the extracted quantity, interpreted unit, conversion factor, and effective quantity.

## 6. Validation and Failure Handling

The application must not silently process invalid quantities.

| Condition | Expected behaviour |
|---|---|
| Quantity successfully extracted | Continue processing |
| Quantity missing | Require human review |
| Quantity is zero or negative | Reject inventory update |
| Quantity is ambiguous | Require human review |
| Product not matched | Follow existing unmatched-product workflow |
| Purchasing unit not configured | Require configuration or confirmation |
| Conversion factor missing or invalid | Block automatic conversion |
| Receipt unit matches purchasing unit | Apply configured conversion |
| Receipt unit matches inventory unit | Use quantity directly |
| Receipt unit conflicts with configuration | Require human review |
| Gemini returns malformed data | Reject extraction and report error |

An unsuccessful extraction must never be interpreted as a successful zero-quantity transaction.

## 7. Logging and Auditability

The application should preserve enough information to reconstruct how an inventory update was calculated.

The Scan Log should eventually include:

- Original product description.
- Original quantity notation.
- Extracted numeric quantity.
- Observed receipt unit.
- Resolved product.
- Configured purchasing unit.
- Inventory unit.
- Conversion factor applied.
- Effective inventory quantity.
- Processing status.

The conversion factor must be recorded as used at transaction time.

Historical transactions must not be recalculated when users modify their product configuration.

## 8. Migration and Backward Compatibility

The current implementation has an `Inventory Master` sheet with three columns.

Migration requirements:

- Preserve existing product names.
- Preserve existing stock quantities.
- Preserve existing inventory units.
- Add purchasing-unit and conversion-factor configuration.
- Existing products without configuration must not receive an invented conversion.
- Existing product aliases must continue to work.
- Existing alias multipliers in `Product Aliases` must not automatically be treated as purchasing-unit conversions.
- Review the existing `getQuantityMultiplier()` and `learnQuantityRules()` logic before introducing the new conversion mechanism.

The migration must not modify existing inventory balances.

## 9. Testing Requirements

Create a regression dataset containing representative Indonesian retail receipts.

Tests must cover:

1. Quantity without an explicit unit.
2. Quantity with an explicit unit.
3. Packaging information in the product description.
4. Multiple packaging notations.
5. Decimal quantities.
6. Thousands separators.
7. Unreadable quantity columns.
8. Missing product configuration.
9. Conflicting receipt and configured units.
10. Gemini extraction failures.
11. Different purchasing and inventory units.
12. Configuration changes between transactions.

Every regression test must compare the extracted result and final inventory calculation against an expected result.

Changes to the extraction schema or quantity interpretation logic must not silently break previously passing cases.

## 10. Acceptance Criteria

The feature is considered ready when:

- Gemini consistently returns structured extraction results conforming to the defined schema.
- Original quantity notation is preserved.
- Product purchasing units are configurable by users.
- Inventory units remain independent of purchasing units.
- Conversion is deterministic and uses the configured factor.
- Explicit receipt units are not overridden by default purchasing configurations.
- Ambiguous or incompatible quantities cannot silently update inventory.
- Existing inventory data survives migration.
- Historical transactions retain their original conversion information.
- Regression tests cover the representative receipt cases.

## 11. Out of Scope

The following are deliberately excluded from the MVP:

- Supplier-specific purchasing configurations.
- Automatic discovery of packaging conversions.
- AI-generated conversion factors.
- Automatic learning of purchasing-unit conversions.
- Multiple purchasing units for one product.
- Complex unit conversion systems.
- Automatic interpretation of every possible Indonesian retail receipt format.

These may be considered later if actual usage demonstrates a need.
