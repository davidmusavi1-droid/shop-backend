(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MotifCodes = api;
})(globalThis, function () {
  const normalize = value => String(value || '').normalize('NFKC').trim().toUpperCase()
    .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15));
  const codePattern = /^MOTIF-(?!0+$)(?:0[0-9]{2}|100|[0-9]{4})$/;
  const valid = code => codePattern.test(code);
  // Only short legacy spellings alias the original three-digit series.
  function codeKey(value) {
    const digits = /^MOTIF-(\d+)$/.exec(normalize(value))?.[1];
    return digits ? 'MOTIF-' + digits.padStart(3, '0') : null;
  }
  function next(values) {
    const taken = new Set(values.map(codeKey));
    for (const [width, limit] of [[3, 100], [4, 9999]]) {
      for (let i = 1; i <= limit; i++) {
        const code = 'MOTIF-' + String(i).padStart(width, '0');
        if (!taken.has(code)) return code;
      }
    }
    return '';
  }
  return { codePattern, normalize, valid, codeKey, next };
});
