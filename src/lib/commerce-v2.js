'use strict';
const enabled = (env = process.env) => env.MOTIF_COMMERCE_V2 === 'true';
module.exports = { enabled };
