'use strict';
const publicNumber = /^MTF[0-9]{8}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normalizeReference(value) {
  return typeof value === 'string' ? value.trim().toUpperCase().replace(/[۰-۹٠-٩]/g,
    digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660))) : '';
}
function referenceWhere(value) {
  const normalized = normalizeReference(value);
  return publicNumber.test(normalized) ? { publicNumber: normalized }
    : uuid.test(normalized) ? { id: normalized.toLowerCase() } : null;
}
module.exports = { publicNumber, normalizeReference, referenceWhere };
