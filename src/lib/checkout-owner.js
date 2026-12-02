'use strict';
const { timingSafeEqual } = require('node:crypto');
const { uuid } = require('./order-tracking');
const auth = require('./customer-account');
const { fail } = require('./checkout');

const cookieName = id => '__Host-motif_guest_' + id;
const guestProof = (id, key) => auth.digest(key, 'guest-order:' + id);

function setProof(res, name, proof, maxAge) {
  res.cookie(name, proof, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge,
  });
}

function setGuestOrder(res, id, key) {
  setProof(res, cookieName(id), guestProof(id, key), 7 * 86400000);
}

function sameOrigin(req) {
  auth.sameOrigin(req, { origin: process.env.MOTIF_ACCOUNT_ORIGIN || 'https://motifdress.com' });
}

function readProof(req, name) {
  const prefix = name + '=';
  const cookies = (req.get('Cookie') || '').split(';').map(value => value.trim());
  const matches = cookies.filter(value => value.startsWith(prefix));
  return matches.length === 1 ? matches[0].slice(prefix.length) : '';
}

async function ownsGuestOrder(req, db, id) {
  if (!uuid.test(id)) return false;
  const proof = readProof(req, cookieName(id));
  if (!/^[a-f0-9]{64}$/.test(proof)) return false;
  const reservation = await db.checkoutReservation.findFirst({
    where: { orderId: id, order: { accountPhone: null } },
    select: { requestKey: true },
  });
  return Boolean(reservation && timingSafeEqual(Buffer.from(proof), Buffer.from(guestProof(id, reservation.requestKey))));
}

const invoiceCookie = id => '__Host-motif_tracked_invoice_' + id;
const invoiceProof = (id, expiry, secret) => auth.digest(secret, 'tracked-invoice:' + id + ':' + expiry);

function setTrackedInvoice(res, id, secret) {
  const ttl = 15 * 60 * 1000;
  const expiry = Date.now() + ttl;
  setProof(res, invoiceCookie(id), expiry + '.' + invoiceProof(id, expiry, secret), ttl);
}

function ownsTrackedInvoice(req, id, secret = process.env.MOTIF_TRACKING_OTP_SECRET) {
  if (!uuid.test(id) || !secret || secret.length < 32) return false;
  const [expiry, proof, extra] = readProof(req, invoiceCookie(id)).split('.');
  return !extra && /^\d{13}$/.test(expiry) && Number(expiry) > Date.now() &&
    /^[a-f0-9]{64}$/.test(proof || '') &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(invoiceProof(id, expiry, secret)));
}

async function requireOrderPaymentOwner(req, db, id) {
  if (req.get('X-Customer-CSRF')) {
    const { phone } = await auth.requireCustomer(req, db);
    if (await db.order.findFirst({ where: { id, accountPhone: phone }, select: { id: true } })) return;
  }
  sameOrigin(req);
  if (await ownsGuestOrder(req, db, id)) return;
  throw fail(404, 'سفارش پیدا نشد');
}

module.exports = { setGuestOrder, sameOrigin, ownsGuestOrder, requireOrderPaymentOwner, setTrackedInvoice, ownsTrackedInvoice };
