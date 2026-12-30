'use strict';
const auth = require('../lib/customer-account');
const owner = require('../lib/checkout-owner');
const invoice = require('../lib/invoice');

module.exports = db => async (req, res) => {
  res.set({
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex,nofollow',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  });
  if (!require('../lib/commerce-v2').enabled()) return res.sendStatus(404);
  try {
    const id = req.params.id;
    const guest = owner.ownsTrackedInvoice(req, id) || await owner.ownsGuestOrder(req, db, id);
    const phone = guest ? null : (await auth.requireCustomer(req, db)).phone;
    const data = await invoice.view(db, id, phone);
    if (!data) return res.sendStatus(404);
    res.type('html').send(invoice.render(data, await require('../lib/support-phone').read(db)));
  } catch (error) {
    if (error.statusCode === 401) return res.redirect('/account');
    res.sendStatus(error.statusCode || 503);
  }
};
