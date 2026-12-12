'use strict';
module.exports = function publicError(err, req, res, next) {
  const status = Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
  const code = /^[A-Z][A-Z0-9_]{0,40}$/.test(err.code || '') ? err.code : 'UNKNOWN';
  console.error('Request failed', code);
  res.status(status).json({ error: status === 500 ? 'درخواست موقتاً قابل انجام نیست.' : err.message });
};
