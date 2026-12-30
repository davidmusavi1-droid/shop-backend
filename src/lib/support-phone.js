'use strict';
const normalize = value => typeof value === 'string' && /^0\d{10}$/.test(value) ? value : '';
const display = value => normalize(value).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const link = value => normalize(value) ? '<a href="tel:'+normalize(value)+'" dir="ltr">'+display(value)+'</a>' : '';
async function read(db) {
  try { return normalize((await require('./parcel-shipping').settings(db)).supportPhone); }
  catch { return ''; }
}
module.exports = {normalize, display, link, read};
