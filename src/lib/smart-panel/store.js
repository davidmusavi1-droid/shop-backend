'use strict';

const { displayResearch } = require('./brand-research');
const { fabricsOf } = require('../../../public/catalog');
const { fail, uuid } = require('./validation');
const { mapFabric } = require('./suggestion-options');

const targets = ['identityHistory', 'identityDesign', 'identityUseCases'];
const brandKey = value => (value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const stale = () => fail(409, 'C22_TRANSFER_STALE', 'پیشنهاد یا محصول تغییر کرده است. متن را در پنل هوشمند دوباره بررسی کنید.');

function approvedSections(payload) {
  // Independently reviewed manual content is valid even when research has gone stale.
  // Prefer it over a research draft; neither path can replace existing product text.
  const manual = Object.fromEntries(targets.flatMap((key, i) =>
    payload.content?.[i]?.approved === true && payload.content[i].text?.trim()
      ? [[key, payload.content[i].text.trim()]] : []));
  const research = displayResearch(payload);
  const draft = research?.draft;
  if (research?.mode !== 'live' || !research.draftCurrent || draft.status !== 'pending') return manual;
  const { finding } = research;
  if ([finding.status, finding.design?.status, finding.style?.status]
    .some(status => ['pending_source_review', 'invalid_source'].includes(status))) return manual;
  const generated = Object.fromEntries(targets.flatMap((key, i) =>
    draft.decisions[i] === 'approved' && draft.sections[i]?.trim() &&
      (i !== 0 || research.finding.status === 'manager_verified') ? [[key, draft.sections[i]]] : []));
  return { ...generated, ...manual };
}

async function checkTransfer(tx, product, data, receipt) {
  if (process.env.MOTIF_SMART_PANEL !== 'store' ||
      !uuid.test(receipt?.id || '') || !Number.isSafeInteger(receipt.version) ||
      !Array.isArray(receipt.keys) || !receipt.keys.length || new Set(receipt.keys).size !== receipt.keys.length ||
      !receipt.keys.every(key => targets.includes(key))) throw stale();
  const [row] = await tx.$queryRaw`
    SELECT "version", "payload" FROM "SmartDossier"
    WHERE "id" = ${receipt.id} AND "productId" = ${product.id} AND "archivedAt" IS NULL FOR SHARE`;
  if (row?.version !== receipt.version || brandKey(row.payload.brand) !== brandKey(data.brand)) throw stale();
  const allowed = approvedSections(row.payload);
  if (receipt.keys.some(key => product[key]?.trim() || !allowed[key] || data[key] !== allowed[key])) throw stale();
}

function reviewedFabric(product, payload) {
  if (fabricsOf(product).length || product.mainFabric || product.complementaryFabrics?.length ||
      product.fabricNote?.trim() || product.fabricBasis !== 'UNKNOWN') return null;
  const { fabric, sources, analysis, gallery } = payload;
  if (fabric?.length !== 1 || sources?.fabric !== 'label') return null;
  const value = fabric[0].trim();
  const evidence = analysis?.find(item => item.key === 'fabric' && item.kind === 'label' &&
    mapFabric(item.value) === mapFabric(value) && item.evidence?.trim() && gallery.some(image => image.id === item.imageId));
  if (!evidence) return null;
  const label = mapFabric(value);
  return ['سایر', 'ترکیبی', 'کورتکس (اصطلاح رایج بازار)'].includes(label) ? null : label || null;
}

async function syncResearchIdentity(tx, product, previous, existingDossier) {
  const identity = {};
  for (const [source, target] of [['title','name'], ['brand','brand'], ['productType','type']]) {
    const value = (product[source] || '').slice(0,240);
    const changed = previous ? previous[source] !== product[source] : value && value !== existingDossier.payload[target];
    if (changed) identity[target] = value;
  }
  if (!Object.keys(identity).length) return existingDossier;
  const dossier = existingDossier || await tx.smartDossier.findUnique({where:{productId:product.id}});
  if (!dossier || dossier.archivedAt) return dossier;
  const validation = require('./validation');
  const payload = validation.draftFields(identity, dossier.payload);
  // A verified text for a previous brand must not transfer under the new brand.
  if (brandKey(payload.brand) !== brandKey(dossier.payload.brand)) {
    payload.content = payload.content.map(section => ({...section, approved:false}));
  }
  const updated = await tx.smartDossier.updateMany({where:{id:dossier.id,version:dossier.version},
    data:{payload,version:{increment:1}}});
  if (updated.count !== 1) throw validation.conflict();
  return {...dossier, payload, version:dossier.version+1};
}

module.exports = { syncResearchIdentity, reviewedFabric, approvedSections, brandKey, checkTransfer };
