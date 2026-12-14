'use strict';

const { normalize, codeKey, valid } = require('../../public/motif-codes');
const error = (code, message, status = 409) => Object.assign(new Error(message), { code, status, statusCode: status });

async function checkCode(tx, code, { productId = '', dossierId = '', final = false, previousCode = null } = {}) {
  const key = codeKey(code);
  const legacy = productId && previousCode === code && /^MOTIF-[1-9]\d{2,8}$/.test(code);
  if ((final || key) && !valid(code) && !legacy) throw error('MOTIF_CODE_INVALID',
    'کد معتبر از MOTIF-001 تا MOTIF-100 یا از MOTIF-0001 تا MOTIF-9999 است.', 422);
  if (!key) return;
  // Every writer uses the same lock, including aliases such as MOTIF-13 / MOTIF-013.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ 'motif-code:' + key }))::text AS locked`;
  const number = key.slice(6);
  const short = number.length === 3 ? String(Number(number)) : number;
  const rows = await tx.$queryRaw`
    SELECT 1 FROM "Product" WHERE "id" <> ${productId}
    AND upper(translate(btrim("productCode"), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'))
      IN (${key}, ${'MOTIF-' + short}, ${'MOTIF-' + short.padStart(2, '0')})
    LIMIT 1`;
  const registry = await tx.smartCode.findMany({ select: { code: true, dossierId: true } });
  if (rows.length || registry.some(row => codeKey(row.code) === key && row.dossierId !== dossierId)) {
    throw error('MOTIF_CODE_TAKEN', 'کد یکتای محصول قبلاً استفاده یا رزرو شده است.');
  }
}
module.exports = { normalize, codeKey, valid, checkCode };
