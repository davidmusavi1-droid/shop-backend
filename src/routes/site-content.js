const router=require('express').Router();
const requireAdmin=require('../middleware/requireAdmin');
const content=require('../lib/site-content');
const prisma=require('../lib/prisma');
const multer=require('multer');
const {maxBytes,assetKey,validateFont,fontMime}=require('../lib/store-font');
const readFont=multer({storage:multer.memoryStorage(),limits:{fileSize:maxBytes,files:1,fields:0,parts:1}}).single('font');
function error(err,res,next) {
  if(['P2021','P2022'].includes(err.code))return res.status(503).json({error:'جدول تنظیمات آماده نیست؛ راهنمای استقرار مدیریت صفحهٔ اصلی را اجرا کنید.'});
  if(['P2034','P2002'].includes(err.code))return res.status(409).json({error:'تنظیمات تغییر کرده؛ دوباره بارگذاری کنید.'});
  if(!err.statusCode)return res.status(503).json({error:'دریافت یا ذخیرهٔ تنظیمات موقتاً ممکن نیست؛ دوباره تلاش کنید.'});
  next(err);
}
router.get('/',async(req,res,next)=>{res.set('Cache-Control','no-store');try{res.json(await content.published());}catch(err){error(err,res,next);}});
router.get('/admin',requireAdmin,async(req,res,next)=>{res.set('Cache-Control','no-store');try{res.json(await content.getAdmin());}catch(err){error(err,res,next);}});
router.post('/admin/fonts',requireAdmin,(req,res,next)=>{
  res.set('Cache-Control','no-store');
  readFont(req,res,async err=>{
    if(err||!req.file)return res.status(err?.code==='LIMIT_FILE_SIZE'?413:400).json({error:'یک فایل WOFF2، TTF یا OTF تا ۱ مگابایت انتخاب کنید.'});
    let id;
    try { id=await validateFont(req.file.buffer); }
    catch { return res.status(400).json({error:'ساختار فایل فونت معتبر نیست یا پشتیبانی نمی‌شود.'}); }
    try {
      await prisma.storeFont.upsert({where:{id},update:{},create:{id,bytes:req.file.buffer}});
      res.status(201).json({id});
    } catch (err) { error(err,res,next); }
  });
});
router.get('/fonts/:id',async(req,res,next)=>{
  if(!assetKey.test(req.params.id))return res.sendStatus(404);
  const send=async isPublished=>{
    const font=await prisma.storeFont.findUnique({where:{id:req.params.id},select:{bytes:true}});
    if(!font)return res.sendStatus(404);
    const bytes=Buffer.from(font.bytes);
    res.set({'Content-Type':fontMime(bytes),'Cache-Control':isPublished?'public, max-age=3600':'private, no-store','X-Content-Type-Options':'nosniff'});
    res.send(bytes);
  };
  try {
    const published=await content.published();
    if(Array.isArray(published.customFonts)&&published.customFonts.some(font=>font?.id===req.params.id))return await send(true);
    requireAdmin(req,res,()=>send(false).catch(err=>error(err,res,next)));
  } catch(err) { error(err,res,next); }
});
for(const action of ['draft','publish','restore'])router.post('/admin/'+action,requireAdmin,async(req,res,next)=>{
  res.set('Cache-Control','no-store');try{res.json(await content.change(action,req.body));}catch(err){error(err,res,next);}
});
const showcase=require('../lib/showcase');
for (const method of ['get','post']) router[method]('/admin/showcase',requireAdmin,async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  try {res.json(await (method==='get'?showcase.editor(prisma):showcase.save(prisma,req.body)));}
  catch(err){error(err,res,next);}
});
module.exports=router;
