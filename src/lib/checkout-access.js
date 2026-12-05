const { configureLiveZibal } = require('./zibal-live');

// A distinct customer-access switch; disabling requests keeps live callbacks
// configured for payments already in flight. Absent flags retain the admin pilot.
function publicCheckout(env = process.env) {
  if (require('./commerce-v2').enabled(env)) return env.MOTIF_CHECKOUT_PUBLIC==='true'||env.NODE_ENV==='test';
  return env.MOTIF_CHECKOUT_PUBLIC === 'true' &&
    env.MOTIF_ZIBAL_REQUESTS_DISABLED !== 'true' &&
    configureLiveZibal(env)?.public === true;
}
module.exports = { publicCheckout };
