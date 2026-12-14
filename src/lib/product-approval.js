const {createHash} = require('node:crypto');
const {Prisma} = require('@prisma/client');
const readiness = require('../../public/admin-readiness');
const {checkCode} = require('./motif-code');
const V = require('./smart-panel/validation');

const fields = model => Prisma.dmmf.datamodel.models.find(m=>m.name===model).fields
  .filter(f=>f.kind!=='object' && !['id','productId','createdAt','updatedAt','isActive'].includes(f.name))
  .map(f=>f.name).sort();
const productFields = fields('Product');
const variantFields = fields('Variant');
const pick = (row, keys) => Object.fromEntries(keys.map(key=>[key,row[key]??null]));
function productSnapshot(product) {
  return {...pick(product,productFields),variants:product.variants.map(v=>pick(v,variantFields))
    .sort((a,b)=>a.sku.localeCompare(b.sku))};
}
const digest = product => createHash('sha256').update(JSON.stringify(productSnapshot(product))).digest('hex');
const failure = message => Object.assign(new Error(message),{statusCode:409});

async function approved(db, product) {
  const dossier = await db.smartDossier.findUnique({where:{productId:product.id}});
  if(!dossier || dossier.archivedAt || dossier.phase!=='approved' || dossier.approvedVersion===null) return false;
  const approval=await db.smartApproval.findUnique({where:{dossierId_version:{dossierId:dossier.id,version:dossier.approvedVersion}}});
  return approval?.snapshot?.productDigest===digest(product);
}
// Read only the current digest, without returning historical approval snapshots.
async function withApprovals(db, products) {
  if (!products.length) return [];
  const rows = await db.$queryRaw`
    SELECT d."productId", a.snapshot->>'productDigest' AS digest
    FROM "SmartDossier" d JOIN "SmartApproval" a
      ON a."dossierId" = d.id AND a.version = d."approvedVersion"
    WHERE d."archivedAt" IS NULL AND d.phase = 'approved'
      AND d."productId" IN (${Prisma.join(products.map(product => product.id))})`;
  const byProduct = new Map(rows.map(row => [row.productId, row.digest]));
  return products.map(product => ({ ...product,
    approved: byProduct.has(product.id) && byProduct.get(product.id) === digest(product),
  }));
}
async function ensureDossier(db, product) {
  let dossier=await db.smartDossier.findUnique({where:{productId:product.id}});
  if(!dossier) dossier=await db.smartDossier.create({data:{productId:product.id,payload:V.draftFields({
    name:product.title.slice(0,240),brand:(product.brand||'').slice(0,240),type:(product.productType||'').slice(0,240),
  },V.emptyPayload())}});
  return dossier;
}

async function approve(db, product, updatedAt, actorToken = '') {
  if(product.updatedAt.toISOString()!==updatedAt) throw failure('محصول تغییر کرده است؛ دوباره بارگذاری کنید.');
  const issues=readiness.issues(product);
  if(issues.length) throw Object.assign(new Error('اطلاعات لازم برای تأیید ناقص است: '+issues.map(i=>i.label).join('، ')),{statusCode:422});
  const dossier=await ensureDossier(db,product);
  if(dossier.archivedAt) throw failure('پرونده بایگانی شده است.');
  await checkCode(db,product.productCode,{productId:product.id,dossierId:dossier.id,final:true,previousCode:product.productCode});
  if(await approved(db,product)) return;
  const version=dossier.version+1;
  const result=await db.smartDossier.updateMany({where:{id:dossier.id,version:dossier.version},data:{version,approvedVersion:version,phase:'approved'}});
  if(result.count!==1) throw failure('پرونده تغییر کرده است؛ دوباره بررسی کنید.');
  await db.smartApproval.create({data:{dossierId:dossier.id,version,snapshot:{
    code:product.productCode,fields:dossier.payload,productDigest:digest(product),productSnapshot:productSnapshot(product),
  }}});
  await db.smartEvent.create({data:{dossierId:dossier.id,version,action:'approved',
    actor:createHash('sha256').update(actorToken).digest('hex').slice(0,16)}});
}
const enabled = (env = process.env) => require('./commerce-v2').enabled(env) ||
  env.MOTIF_TABLER_PREVIEW === 'true' || env.MOTIF_SMART_PANEL === 'store';
module.exports={ensureDossier,approve,approved,digest,withApprovals,enabled};
