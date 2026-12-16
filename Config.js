const GEMINI_CONFIG = {
  MODEL: 'gemini-3.6-flash',
  API_BASE: 'https://generativelanguage.googleapis.com/v1beta/models/',
  MAX_ATTEMPTS: 3,
  RETRY_DELAY_MS: 2000,
  MATCH_THRESHOLD: 0.8,
  BATCH_SIZE: 25,
  FULL_CATALOG_LIMIT: 10000,
  CANDIDATES_PER_ITEM: 10,
  ALIAS_LIMIT: 500
};

const MATCH_CONFIG = {
  THRESHOLD: 0.8,
  SUGGESTION_THRESHOLD: 0.3,
  AMBIGUITY_MARGIN: 0.05,
  MAX_SUGGESTIONS: 10,
  MIN_CANDIDATES: 12,
  MAX_CANDIDATES: 250,
  ALIAS_LEARN_CONFIDENCE: 0.9
};

const RECEIPT_TOKEN_ALIASES = {
  bks: 'bungkus',
  bngks: 'bungkus',
  bngkus: 'bungkus',
  btl: 'botol',
  btg: 'batang',
  dus: 'dus',
  dos: 'dus',
  g: 'g',
  gr: 'g',
  gram: 'g',
  grm: 'g',
  kg: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  klg: 'kaleng',
  krt: 'karton',
  krat: 'karton',
  karton: 'karton',
  l: 'l',
  liter: 'l',
  ltr: 'l',
  mi: 'mie',
  mie: 'mie',
  ml: 'ml',
  mili: 'ml',
  pc: 'pcs',
  pcs: 'pcs',
  buah: 'pcs',
  biji: 'pcs',
  pak: 'pack',
  pck: 'pack',
  pk: 'pack',
  pack: 'pack',
  rcg: 'renceng',
  renceng: 'renceng',
  sct: 'sachet',
  sachet: 'sachet',
  x: 'x'
};

// Canonical units used to compare receipt units with the configured
// inventory unit and purchasing unit. Keys are normalised (lowercase).
const UNIT_CANONICAL_MAP = {
  pc: 'pcs',
  pcs: 'pcs',
  buah: 'pcs',
  biji: 'pcs',
  butir: 'pcs',
  btr: 'pcs',
  dus: 'dus',
  dos: 'dus',
  box: 'dus',
  boks: 'dus',
  pak: 'pack',
  pck: 'pack',
  pk: 'pack',
  pack: 'pack',
  paket: 'pack',
  rcg: 'renceng',
  renceng: 'renceng',
  bks: 'bungkus',
  bngks: 'bungkus',
  bngkus: 'bungkus',
  bungkus: 'bungkus',
  sct: 'sachet',
  sachet: 'sachet',
  krt: 'karton',
  krat: 'karton',
  karton: 'karton',
  carton: 'karton',
  ctn: 'karton',
  btl: 'botol',
  botol: 'botol',
  bottle: 'botol',
  klg: 'kaleng',
  kaleng: 'kaleng',
  kg: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  g: 'g',
  gr: 'g',
  gram: 'g',
  grm: 'g',
  l: 'l',
  liter: 'l',
  litre: 'l',
  ltr: 'l',
  ml: 'ml',
  mili: 'ml',
  unit: 'unit',
  porsi: 'porsi',
  ikat: 'ikat'
};

const RECEIPT_NOISE_TOKENS = new Set([
  'bungkus',
  'botol',
  'batang',
  'dus',
  'g',
  'kg',
  'kaleng',
  'karton',
  'l',
  'ml',
  'pcs',
  'pack',
  'renceng',
  'sachet',
  'x',
  'isi',
  'per'
]);

const SHEET_CONFIG = {
  INVENTORY: {
    NAME: 'Inventory Master',
    PRODUCT_COL: 1,
    QTY_COL: 2,
    UNIT_COL: 3,
    PURCHASING_UNIT_COL: 4,
    CONVERSION_FACTOR_COL: 5,
    HEADERS: ['Product', 'Quantity', 'Unit', 'Purchasing Unit', 'Conversion Factor']
  },
  SCAN_LOG: {
    NAME: 'Scan Log',
    // The first seven columns are the original layout; new audit columns are
    // appended so existing log rows keep their meaning.
    HEADERS: [
      'Timestamp',
      'Scanned Product',
      'Quantity',
      'Unit',
      'Resolved Product',
      'Confidence',
      'Status',
      'Quantity Text',
      'Description',
      'Inventory Unit',
      'Purchasing Unit',
      'Conversion Factor',
      'Effective Quantity',
      'Quantity Status'
    ]
  },
  ALIAS: {
    NAME: 'Product Aliases',
    HEADERS: ['Alias', 'Canonical Product']
  }
};
