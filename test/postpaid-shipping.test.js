const test=require('node:test'),assert=require('node:assert/strict');
const post=require('../src/lib/postpaid-shipping');
test('prepaid postage at origin always charges the customer only for goods and needs fresh consent',async()=>{
 const db={shippingOperations:{findUnique:async()=>({settings:{postalFreeThreshold:6000000}})}};
 for(const [province,city] of [['البرز','کرج'],['تهران','تهران'],['قم','قم']]){
  for(const price of [1,4999999,5000000,7000001]){
   const q=await post.quote(db,{province,city,postalCode:'1111111111'},[{quantity:1,unitPrice:price}]);
   assert.equal(q.tariffId,'motif-prepaid-post-pishtaz');
   assert.equal(q.details.method,'POST_PISHTAZ');
   assert.equal(q.totalPrice,price);
   assert.equal(q.shippingFee,0);
   assert.equal(q.details.shippingDueAtDelivery,0);
   assert.equal(q.freeShipping,true);
   assert.equal(q.freeShippingThreshold,0);
   assert.match(q.terms,/MOTIF.*مبدأ/);
   const acceptance={tariffId:q.tariffId,shippingFee:0,totalPrice:price,shippingChargeMode:'MERCHANT_PAYS',termsAccepted:true,policyRevision:q.policyRevision};
   post.accepted({shippingAcceptance:acceptance},q);
   for(const change of [{shippingChargeMode:post.mode},{policyRevision:'free-shipping-v1:initial'},{termsAccepted:false}]){
    assert.throws(()=>post.accepted({shippingAcceptance:{...acceptance,...change}},q),/صریحاً/);
   }
  }
 }
});
