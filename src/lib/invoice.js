'use strict';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => Number(n).toLocaleString('fa-IR') + ' تومان';
function invoiceState(order) {
  const torob=order.payment?.torobPay;
  if (torob?.state==='REFUNDED') return 'لغو و بازگشت وجه از طریق ترب‌پی';
  if (torob?.state==='CANCELING') return 'در انتظار تأیید لغو از ترب‌پی';
  if (torob?.state==='REVIEW') return 'در حال بررسی پرداخت ترب‌پی';
  if (torob?.state==='ADJUSTING') return 'در انتظار تأیید مرجوعی جزئی ترب‌پی';
  if (torob?.state==='PAID' && torob.adjustment) return 'مرجوعی جزئی ترب‌پی · مبلغ پس از مرجوعی '+money(torob.adjustment.amount/10);
  if (torob?.state==='PAID') return 'پرداخت اقساطی ترب‌پی تأیید شده';
  if (order.refundConfirmation?.confirmedAt) return 'وجه بازپرداخت‌شده';
  if (order.payment?.isSuccessful) return 'پرداخت تأییدشده';
  if (order.payment?.cardTransfer?.rejected) return 'مدرک پرداخت رد شده';
  if (order.payment?.cardTransfer) return 'در انتظار تأیید مدیر';
  if(order.status==='CANCELED' && order.events?.length)return 'مهلت رزرو پایان یافته است';
  return order.status === 'CANCELED' ? 'سفارش لغوشده' : 'در انتظار پرداخت';
}
async function view(db, id, phone) {
  const order = await db.order.findFirst({ where: { id, ...(phone === undefined ? {} : { accountPhone: phone }) }, include: { items:{select:{variantId:true,quantity:true,unitPrice:true}}, invoice: true, refundConfirmation: {select:{confirmedAt:true}}, events:{where:{actor:'RESERVATION_EXPIRY',current:'CANCELED'},take:1,select:{id:true}}, payment: { include: { torobPay:{select:{state:true,adjustment:true}}, cardTransfer: { select: { rejected: true } } } } } });
  if (!order?.invoice) return null;
  const snapshot = order.invoice.snapshot;
  // The first checkout version with consent saved invoice rows in sorted variant ID
  // order, but only stored IDs in the acceptance and the immutable order lines.
  let items = snapshot.items;
  if (snapshot.conditionAcceptance && Array.isArray(items) && items.every(x=>!x.variantId) && order.items?.length===items.length) {
    const lines = [...order.items].sort((a,b)=>a.variantId<b.variantId?-1:a.variantId>b.variantId?1:0);
    if (lines.every((line,n)=>line.quantity===items[n].quantity && line.unitPrice===items[n].unitPrice)) {
      items = items.map((item,n)=>({...item,variantId:lines[n].variantId}));
    }
  }
  return { orderNumber: order.id, publicNumber: order.publicNumber, createdAt: order.createdAt, state: invoiceState(order), stage: order.status, carrier: order.carrier, trackingCode: order.shipmentTrackingCode, ...snapshot, items };
}
function conditionRow(item, acceptance) {
  if (!item.variantId || acceptance?.accepted !== true || !Array.isArray(acceptance.items) ||
      !acceptance.statement || !acceptance.acceptedAt || !Number.isFinite(Date.parse(acceptance.acceptedAt))) return '';
  const matches = acceptance.items.filter(x=>x?.variantId===item.variantId);
  const review = matches[0];
  if (matches.length!==1 || review.quantity!==item.quantity || !['B','C'].includes(review.grade)) return '';
  const time = new Date(acceptance.acceptedAt).toLocaleString('fa-IR', {timeZone:'Asia/Tehran', dateStyle:'short', timeStyle:'short'});
  const defects = Array.isArray(review.defects) ? review.defects.filter(Boolean).map(escape).join('، ') : '';
  return `<tr class="condition-note"><td colspan="4"><div>
    <strong>گرید <bdi>${review.grade}</bdi> · خریدار وضعیت این کالا را پذیرفته است.</strong>
    ${defects ? '<p>ایراد اعلام‌شدهٔ کالا: '+defects+'</p>' : ''}
    <p>«${escape(acceptance.statement)}»</p>
    <small>زمان تأیید به وقت تهران: ${escape(time)}</small>
  </div></td></tr>`;
}
function render(invoice, supportPhone='') {
  const phone = require('./support-phone').link(supportPhone);
  const i = invoice, r = i.recipient;
  const shipping = i.shipping.chargeMode === 'RECIPIENT_AT_DELIVERY'
    ? 'پس‌کرایه، پرداخت جداگانه هنگام تحویل' : i.shipping.fee === 0 ? 'رایگان' : money(i.shipping.fee);
  const totals = [
    ['جمع کالاها', money(i.goodsTotal)], ['ارسال', shipping], ['مبلغ نهایی', money(i.totalPrice)],
  ].map(([label, amount]) => `<tr><th scope="row" colspan="3">${escape(label)}</th><td>${escape(amount)}</td></tr>`).join('');
  const rows = i.items.map(x => `<tbody><tr><td>${escape(x.title)}<br><small>${escape(x.code)} · ${escape(x.size)} · ${escape(x.color)}</small></td><td>${escape(x.quantity)}</td><td>${escape(money(x.unitPrice))}</td><td>${escape(money(x.quantity * x.unitPrice))}</td></tr>${conditionRow(x,i.conditionAcceptance)}</tbody>`).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>فاکتور سفارش | MOTIF</title><link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/invoice.css?v=condition-1"><main><header><h1>MOTIF · فاکتور سفارش</h1>${phone?'<p>شماره پشتیبانی: '+phone+'</p>':''}</header><p class="badge ${(i.state==='پرداخت تأییدشده'||i.state==='پرداخت اقساطی ترب‌پی تأیید شده')?'paid':i.state==='در انتظار تأیید مدیر'?'review':'pending'}" role="status">${escape(i.state)}</p><p>شماره سفارش: <b dir="ltr">${escape(i.publicNumber || i.orderNumber)}</b></p><p>${new Date(i.createdAt).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'})}</p><h2>گیرنده</h2><p>${escape(r.fullName)} · ${escape(r.phone)}</p><p>${escape([r.province,r.city,r.address,r.postalCode].join('، '))}</p><div class="table-wrap"><table><thead><tr><th>کالا</th><th>تعداد</th><th>قیمت واحد</th><th>جمع</th></tr></thead>${rows}<tfoot>${totals}</tfoot></table></div><p>${escape(i.shipping.terms)}</p><p>${escape(i.shipping.method === 'COORDINATED_COURIER' ? 'ارسال فوری با هماهنگی' : 'پست ویژه')}</p><p>${escape(i.trackingCode ? 'رهگیری مرسوله: '+i.trackingCode : '')}</p><nav class="actions"><button id="printInvoice" type="button">چاپ / ذخیره PDF</button><a href="/tracking">پیگیری سفارش</a><a href="/account">سفارش‌های من</a></nav></main><script src="/invoice.js"></script></html>`;
}
module.exports = { invoiceState, view, render };
