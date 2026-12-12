const express = require('express');
const prisma = require('../lib/prisma');
const orders = require('../lib/oms-orders');
const router = express.Router();

function respond(action) {
  return async (req, res) => {
    try {
      res.json(await action(req));
    } catch (error) {
      const status = error.statusCode || 500;
      if (status === 500) console.error('OMS request failed', error.code || 'UNKNOWN');
      res.status(status).json({ error: status === 500 ? 'خطای موقت مدیریت سفارش' : error.message });
    }
  };
}

router.post('/:id/refund-confirmation', require('../middleware/requireAdmin'), respond(req =>
  require('../lib/refund-confirmation').confirmRefund(prisma, req.params.id, req.body, req.adminSession?.tokenHash)));

router.get('/', respond(req => orders.list(prisma, req.query)));
router.get('/:id/invoice', async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{const data=await require('../lib/invoice').view(prisma,req.params.id);if(!data)return res.sendStatus(404);res.type('html').send(require('../lib/invoice').render(data));}
  catch{res.sendStatus(503);}
});
router.get('/:id', respond(req => orders.get(prisma, req.params.id)));
router.patch('/:id/stage', respond(req => orders.advance(prisma, req.params.id, req.body)));

module.exports = router;
