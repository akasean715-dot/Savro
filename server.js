import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Razorpay from 'razorpay';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { initializeSupport } from './support-integration.js';

const app=express(), PORT=Number(process.env.PORT||3000), ROOT_DIR=path.dirname(fileURLToPath(import.meta.url)), PUBLIC_DIR=path.join(ROOT_DIR,'public');
if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32) throw new Error('Set JWT_SECRET to a random secret of at least 32 characters in .env.');
const pool=mysql.createPool({
  host:process.env.MYSQL_HOST||'127.0.0.1',
  port:Number(process.env.MYSQL_PORT||3306),
  user:process.env.MYSQL_USER||'root',
  password:process.env.MYSQL_PASSWORD||'',
  database:process.env.MYSQL_DATABASE||'ledgerly',
  ssl:process.env.MYSQL_SSL==='true'?{minVersion:'TLSv1.2'}:undefined,
  waitForConnections:true,
  connectionLimit:10,
  decimalNumbers:true
});
const razorpay=process.env.RAZORPAY_KEY_ID&&process.env.RAZORPAY_KEY_SECRET?new Razorpay({key_id:process.env.RAZORPAY_KEY_ID,key_secret:process.env.RAZORPAY_KEY_SECRET}):null;
if(process.env.CORS_ORIGIN){const origins=process.env.CORS_ORIGIN.split(',').map(x=>x.trim()).filter(Boolean);app.use(cors({origin(o,cb){if(!o||origins.includes(o))return cb(null,true);cb(new Error('Origin is not allowed by CORS.'));}}));}
app.disable('x-powered-by');app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cache-Control','no-store');next()});
app.use(express.json({limit:'1mb',verify:(req,res,buf)=>{req.rawBody=Buffer.from(buf)}}));app.use(express.static(PUBLIC_DIR));
const parseJSON=v=>typeof v==='string'?JSON.parse(v):v;
const safeUser=u=>{if(!u)return null;const {passwordHash,...safe}=u;return safe};
async function initDB(){
 await pool.query(`CREATE TABLE IF NOT EXISTS users (id CHAR(36) PRIMARY KEY,email VARCHAR(255) NOT NULL UNIQUE,password_hash VARCHAR(255) NOT NULL,role VARCHAR(20) NOT NULL DEFAULT 'user',profile JSON NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)) ENGINE=InnoDB`);
 await pool.query(`CREATE TABLE IF NOT EXISTS records (id CHAR(36) PRIMARY KEY,collection_name VARCHAR(40) NOT NULL,user_id CHAR(36) NOT NULL,data JSON NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),INDEX idx_records_owner(collection_name,user_id),CONSTRAINT fk_records_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`);
 await pool.query(`CREATE TABLE IF NOT EXISTS plans (id CHAR(36) PRIMARY KEY,data JSON NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)) ENGINE=InnoDB`);
 await pool.query(`CREATE TABLE IF NOT EXISTS password_reset_otps (email VARCHAR(255) PRIMARY KEY,otp_hash CHAR(64) NOT NULL,expires_at DATETIME(3) NOT NULL,attempts INT NOT NULL DEFAULT 0,last_sent_at DATETIME(3) NOT NULL,verified_token_hash CHAR(64) NULL,verified_expires_at DATETIME(3) NULL,request_ip VARCHAR(64) NULL,updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),INDEX idx_reset_expiry(expires_at)) ENGINE=InnoDB`);
 const [rows]=await pool.query('SELECT data FROM plans');const existing=new Set(rows.map(r=>{const p=parseJSON(r.data);return `${String(p.name||'').toLowerCase()}|${String(p.period||'monthly').toLowerCase()}`}));
 const defaultPlans=[
  {name:'Starter',price:99,period:'monthly',interval:1,features:['Sales & expenses','Basic reports','50 invoices / month'],active:true},
  {name:'Business',price:249,period:'monthly',interval:1,features:['Unlimited invoices','Inventory','Profit & loss','Export reports','POS billing','Receipt printing'],active:true},
  {name:'Pro',price:499,period:'monthly',interval:1,features:['Everything in Business','Multi-user access','Priority support','Advanced reports'],active:true},
  {name:'Business',price:2490,period:'yearly',interval:1,features:['Unlimited invoices','Inventory','Profit & loss','Export reports','POS billing','Receipt printing'],active:true},
  {name:'Pro',price:4990,period:'yearly',interval:1,features:['Everything in Business','Multi-user access','Priority support','Advanced reports'],active:true}
 ];
 for(const p of defaultPlans){const key=`${p.name.toLowerCase()}|${p.period}`;if(!existing.has(key)){await addPlan(p);existing.add(key)}}
}
const dateISO=v=>{if(!v)return null;const d=new Date(v);return Number.isNaN(d.getTime())?null:d.toISOString()};
// Parse YYYY-MM-DD as a local calendar date to avoid UTC timezone month-boundary errors.
const recordDate=v=>{if(!v)return null;if(v instanceof Date)return Number.isNaN(v.getTime())?null:v;const raw=String(v);const m=raw.match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);const d=m?new Date(Number(m[1]),Number(m[2])-1,Number(m[3])):new Date(v);return Number.isNaN(d.getTime())?null:d};
const isPaidRecord=x=>['paid','complete','completed','received'].includes(String(x.paymentStatus??x.status??'').trim().toLowerCase());
const recordType=x=>String(x.type??x.kind??'').trim().toLowerCase();

function hasPaidSubscriptionAccess(user){
 if(!user)return false;
 const status=String(user.subscriptionStatus||'').toLowerCase();
 const rawEnd=user.subscriptionEndsAt;
 if(!rawEnd)return status==='active';
 const end=new Date(rawEnd);
 if(!Number.isFinite(end.getTime()))return status==='active';
 return ['active','cancelled'].includes(status)&&end.getTime()>Date.now();
}

function userShape(row){
 const p=parseJSON(row.profile)||{};
 const trialEnd=p.trialEndsAt?new Date(p.trialEndsAt):null;
 const trialExpired=p.subscriptionStatus==='trial'&&trialEnd&&Number.isFinite(trialEnd.getTime())&&trialEnd.getTime()<=Date.now();
 const subscriptionEnd=p.subscriptionEndsAt?new Date(p.subscriptionEndsAt):null;
 const subscriptionExpired=['active','cancelled'].includes(p.subscriptionStatus)&&subscriptionEnd&&Number.isFinite(subscriptionEnd.getTime())&&subscriptionEnd.getTime()<=Date.now();
 return {
  _id:row.id,
  uid:row.id,
  email:row.email,
  role:row.role,
  ...p,
  trialExpired:Boolean(trialExpired),
  subscriptionExpired:Boolean(subscriptionExpired),
  trialDaysRemaining:p.subscriptionStatus==='trial'&&trialEnd&&!trialExpired?Math.max(0,Math.ceil((trialEnd.getTime()-Date.now())/86400000)):0,
  createdAt:dateISO(row.created_at),
  updatedAt:dateISO(row.updated_at)
 };
}
async function getUser(id){
 const [r]=await pool.query('SELECT * FROM users WHERE id=?',[id]);
 return r.length?userShape(r[0]):null;
}

async function getRecord(collection,id){const [r]=await pool.query('SELECT * FROM records WHERE collection_name=? AND id=?',[collection,id]);if(!r.length)return null;return {_id:r[0].id,...parseJSON(r[0].data),userId:r[0].user_id,createdAt:dateISO(r[0].created_at),updatedAt:dateISO(r[0].updated_at)}}
async function listRecords(collection,userId=null,order='createdAt',desc=true){let q='SELECT * FROM records WHERE collection_name=?',args=[collection];if(userId){q+=' AND user_id=?';args.push(userId)}q+=` ORDER BY ${order==='date' ? "JSON_UNQUOTE(JSON_EXTRACT(data, '$.date'))" : order==='name' ? "JSON_UNQUOTE(JSON_EXTRACT(data, '$.name'))" : 'created_at'} ${desc?'DESC':'ASC'}`;const [rows]=await pool.query(q,args);return rows.map(r=>({_id:r.id,...parseJSON(r.data),createdAt:dateISO(r.created_at),updatedAt:dateISO(r.updated_at)}))}
async function addRecord(collection,userId,data){const id=randomUUID();await pool.query('INSERT INTO records(id,collection_name,user_id,data) VALUES(?,?,?,?)',[id,collection,userId,JSON.stringify(data)]);return getRecord(collection,id)}
async function updateRecord(collection,id,userId,data){const old=await getRecord(collection,id);if(!old|| (userId&&old.userId!==userId))return null;const next={...old,...data};delete next._id;delete next.createdAt;delete next.updatedAt;await pool.query('UPDATE records SET data=? WHERE id=? AND collection_name=?',[JSON.stringify(next),id,collection]);return getRecord(collection,id)}
async function getPlan(id){const [r]=await pool.query('SELECT * FROM plans WHERE id=?',[id]);return r.length?{_id:r[0].id,...parseJSON(r[0].data),createdAt:dateISO(r[0].created_at),updatedAt:dateISO(r[0].updated_at)}:null}
async function listPlans(desc=false){const [rows]=await pool.query('SELECT * FROM plans');return rows.map(r=>({_id:r.id,...parseJSON(r.data),createdAt:dateISO(r.created_at),updatedAt:dateISO(r.updated_at)})).sort((a,b)=>desc?new Date(b.createdAt)-new Date(a.createdAt):Number(a.price)-Number(b.price))}
async function addPlan(data){const id=randomUUID();await pool.query('INSERT INTO plans(id,data) VALUES(?,?)',[id,JSON.stringify(data)]);return getPlan(id)}
async function updatePlan(id,patch){const old=await getPlan(id);if(!old)return null;const next={...old,...patch};delete next._id;delete next.createdAt;delete next.updatedAt;await pool.query('UPDATE plans SET data=? WHERE id=?',[JSON.stringify(next),id]);return getPlan(id)}

async function auth(req,res,next){
 const h=req.headers.authorization||'';
 const token=h.startsWith('Bearer ')?h.slice(7):null;
 if(!token)return res.status(401).json({message:'Please sign in.'});

 try{
  const decoded=jwt.verify(token,process.env.JWT_SECRET);
  const user=await getUser(decoded.sub);
  if(!user)return res.status(401).json({message:'Account not found.'});

  req.user=user;

  const trialEnd=user.trialEndsAt?new Date(user.trialEndsAt):null;
  const validTrial=user.subscriptionStatus==='trial'&&trialEnd&&Number.isFinite(trialEnd.getTime())&&trialEnd.getTime()>Date.now();

  const validPaid=hasPaidSubscriptionAccess(user);
  const readOnly=!validPaid&&!validTrial;

  const billingEndpoint=[
   '/api/subscriptions/create',
   '/api/subscriptions/cancel',
   '/api/subscriptions/select',
   '/api/subscriptions/verify'
  ].includes(req.path);

  if(user.role!=='admin'&&readOnly&&!['GET','HEAD','OPTIONS'].includes(req.method)&&!billingEndpoint){
   return res.status(403).json({
    code:'TRIAL_READ_ONLY',
    message:user.subscriptionExpired
     ?'Your paid subscription has expired. Your records are safe and can still be viewed, but changes are disabled until you renew.'
     :user.trialExpired
      ?'Your 30-day free trial has ended. Your records are safe and can still be viewed, but changes are disabled until a paid plan is activated.'
      :'Your account is read-only until a valid trial is active or a paid subscription is activated.'
   });
  }

  next();
 }catch{
  return res.status(401).json({message:'Session expired. Please sign in again.'});
 }
}

function adminOnly(req,res,next){if(req.user.role!=='admin')return res.status(403).json({message:'Admin access required.'});next()}
// Support authentication verifies the normal Savro login without applying subscription read-only rules.
// Customers must still be able to contact support even if their trial or subscription has expired.
async function supportCustomerAuth(req,res,next){
 const h=req.headers.authorization||'',token=h.startsWith('Bearer ')?h.slice(7):null;
 if(!token)return res.status(401).json({error:'Please sign in to your Savro account to contact support.'});
 try{
  const decoded=jwt.verify(token,process.env.JWT_SECRET);
  const user=await getUser(decoded.sub);
  if(!user||user.role==='admin')return res.status(401).json({error:'A customer Savro account is required.'});
  req.user=user;
  next();
 }catch{return res.status(401).json({error:'Your Savro session has expired. Please sign in again.'})}
}
const issueToken=u=>jwt.sign({sub:u._id,role:u.role},process.env.JWT_SECRET,{expiresIn:'7d',issuer:'ledgerly'});
app.post('/api/auth/register',async(req,res)=>{try{const name=String(req.body.name||'').trim(),businessName=String(req.body.businessName||'My Business').trim(),email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||''),selectedPlan=String(req.body.selectedPlan||'trial');if(name.length<1||name.length>100||!/\S+@\S+\.\S+$/.test(email)||password.length<8||password.length>128)return res.status(400).json({message:'Enter your name, a valid email, and a password between 8 and 128 characters.'});const [exists]=await pool.query('SELECT id FROM users WHERE email=?',[email]);if(exists.length)return res.status(409).json({message:'An account with this email already exists. Free trials are available only when creating a new account.'});let selectedPaidPlan=null;if(selectedPlan!=='trial'){selectedPaidPlan=await getPlan(selectedPlan);if(!selectedPaidPlan||!selectedPaidPlan.active)return res.status(400).json({message:'Please choose an available plan.'});}const isTrial=selectedPlan==='trial';const id=randomUUID(),profile={name,email,businessName,phone:'',subscriptionStatus:isTrial?'trial':'pending_payment',trialUsed:isTrial,trialEndsAt:isTrial?new Date(Date.now()+30*86400000).toISOString():null,subscriptionPlan:selectedPaidPlan?selectedPaidPlan.name:null,selectedPlanId:selectedPaidPlan?selectedPaidPlan._id:null,razorpaySubscriptionId:null,subscriptionEndsAt:null};const hash=await bcrypt.hash(password,12);await pool.query('INSERT INTO users(id,email,password_hash,role,profile) VALUES(?,?,?,\'user\',?)',[id,email,hash,JSON.stringify(profile)]);const user=await getUser(id);res.status(201).json({token:issueToken(user),user:safeUser(user)});}catch(e){console.error('Registration failed:',e.message);res.status(500).json({message:'Could not create account. Check that MySQL is running and configured.'})}});
app.post('/api/auth/login',async(req,res)=>{try{const email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||'');const [rows]=await pool.query('SELECT * FROM users WHERE email=?',[email]);if(!rows.length||!await bcrypt.compare(password,rows[0].password_hash))return res.status(401).json({message:'Email or password is incorrect.'});const user=userShape(rows[0]);res.json({token:issueToken(user),user:safeUser(user)});}catch(e){console.error('Login failed:',e.message);res.status(500).json({message:'Could not sign in. Please try again.'})}});
const resetHash=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&value.length<=255;
async function sendResetOtp(email,otp){
 const key=process.env.RESEND_API_KEY,from=process.env.RESEND_FROM_EMAIL;
 if(!key||!from)throw new Error('Email recovery is not configured yet. Please contact Savro support.');
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from,to:[email],subject:'Your Savro password reset code',text:`Your Savro password reset code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this email. Do not share this code with anyone.`,html:`<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;color:#172033"><div style="font-size:22px;font-weight:800;letter-spacing:4px">SAVRO</div><p style="color:#667085">ACCOUNT SECURITY</p><h1 style="font-size:24px">Reset your password</h1><p>Use this verification code to reset your Savro password. It expires in 10 minutes.</p><div style="font-size:32px;font-weight:800;letter-spacing:9px;padding:18px;background:#f4f5fb;border-radius:12px;text-align:center">${otp}</div><p style="color:#667085;font-size:13px">If you did not request this code, you can ignore this email. Never share this code with anyone.</p></div>`})});
 if(!response.ok){const body=await response.text().catch(()=> '');console.error('Resend email failed:',response.status,body.slice(0,300));throw new Error('Could not send the verification email. Please try again later.');}
}
app.post('/api/auth/forgot-password/request',async(req,res)=>{try{
 const email=String(req.body?.email||'').trim().toLowerCase();if(!validEmail(email))return res.status(400).json({message:'Enter a valid email address.'});
 const [users]=await pool.query('SELECT id FROM users WHERE email=? LIMIT 1',[email]);
 if(users.length){
  const [existing]=await pool.query('SELECT (TIMESTAMPDIFF(SECOND,last_sent_at,UTC_TIMESTAMP(3)) < 60) AS resend_blocked FROM password_reset_otps WHERE email=?',[email]);
  if(existing.length&&Number(existing[0].resend_blocked)===1)return res.status(429).json({message:'Please wait a minute before requesting another code.'});
  const otp=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  await sendResetOtp(email,otp);
  await pool.query(`INSERT INTO password_reset_otps(email,otp_hash,expires_at,attempts,last_sent_at,verified_token_hash,verified_expires_at,request_ip) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE),0,UTC_TIMESTAMP(3),NULL,NULL,?) ON DUPLICATE KEY UPDATE otp_hash=VALUES(otp_hash),expires_at=VALUES(expires_at),attempts=0,last_sent_at=VALUES(last_sent_at),verified_token_hash=NULL,verified_expires_at=NULL,request_ip=VALUES(request_ip)`,[email,resetHash(`${email}:${otp}:${process.env.JWT_SECRET}`),String(req.ip||'').slice(0,64)]);
 }
 return res.json({message:'If an account exists for that email, a verification code has been sent.'});
 }catch(e){console.error('Password reset request failed:',e.message);res.status(e.message.includes('not configured')?503:502).json({message:e.message.includes('not configured')?e.message:'Could not send the verification code. Please try again later.'})}});
app.post('/api/auth/forgot-password/verify',async(req,res)=>{try{
 const email=String(req.body?.email||'').trim().toLowerCase(),otp=String(req.body?.otp||'').trim();if(!validEmail(email)||!/^\d{6}$/.test(otp))return res.status(400).json({message:'Enter the email address and six-digit code.'});
 const [rows]=await pool.query('SELECT *, (expires_at <= UTC_TIMESTAMP(3)) AS otp_expired FROM password_reset_otps WHERE email=?',[email]);if(!rows.length)return res.status(400).json({message:'The code is invalid or expired. Request a new code.'});const row=rows[0];if(Number(row.otp_expired)===1)return res.status(400).json({message:'The code has expired. Request a new one.'});if(Number(row.attempts)>=5)return res.status(429).json({message:'Too many incorrect attempts. Request a new code.'});
 const expected=resetHash(`${email}:${otp}:${process.env.JWT_SECRET}`);if(!crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(row.otp_hash,'hex'))){await pool.query('UPDATE password_reset_otps SET attempts=attempts+1 WHERE email=?',[email]);return res.status(400).json({message:'The code is incorrect. Please try again.'});}
 const resetToken=crypto.randomBytes(32).toString('hex');await pool.query('UPDATE password_reset_otps SET otp_hash=?,verified_token_hash=?,verified_expires_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE),expires_at=UTC_TIMESTAMP(3) WHERE email=?',[resetHash(`used:${crypto.randomBytes(16).toString('hex')}`),resetHash(resetToken),email]);res.json({resetToken,message:'Code verified. You can now choose a new password.'});
 }catch(e){console.error('OTP verification failed:',e.message);res.status(500).json({message:'Could not verify the code. Please try again.'})}});
app.post('/api/auth/forgot-password/reset',async(req,res)=>{try{
 const email=String(req.body?.email||'').trim().toLowerCase(),token=String(req.body?.resetToken||''),password=String(req.body?.newPassword||'');if(!validEmail(email)||token.length!==64||password.length<8||password.length>128)return res.status(400).json({message:'Enter a valid new password between 8 and 128 characters.'});
 const [rows]=await pool.query('SELECT verified_token_hash,verified_expires_at, (verified_expires_at <= UTC_TIMESTAMP(3)) AS verification_expired FROM password_reset_otps WHERE email=?',[email]);if(!rows.length||!rows[0].verified_token_hash||!rows[0].verified_expires_at||Number(rows[0].verification_expired)===1)return res.status(400).json({message:'Verification expired. Please request and verify a new code.'});const expected=resetHash(token),stored=rows[0].verified_token_hash;if(!crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(stored,'hex')))return res.status(400).json({message:'Password reset authorization is invalid. Verify your code again.'});
 const hash=await bcrypt.hash(password,12);const conn=await pool.getConnection();try{await conn.beginTransaction();const [locked]=await conn.query('SELECT verified_token_hash,verified_expires_at, (verified_expires_at <= UTC_TIMESTAMP(3)) AS verification_expired FROM password_reset_otps WHERE email=? FOR UPDATE',[email]);if(!locked.length||locked[0].verified_token_hash!==stored||Number(locked[0].verification_expired)===1)throw new Error('Verification expired. Please request and verify a new code.');await conn.query('UPDATE users SET password_hash=? WHERE email=?',[hash,email]);await conn.query('DELETE FROM password_reset_otps WHERE email=?',[email]);await conn.commit();}catch(err){await conn.rollback();throw err}finally{conn.release()}res.json({message:'Password reset successfully. Please sign in with your new password.'});
 }catch(e){console.error('Password reset failed:',e.message);res.status(e.message.includes('expired')?400:500).json({message:e.message.includes('expired')?e.message:'Could not reset the password. Please try again.'})}});
app.get('/api/auth/me',auth,(req,res)=>res.json({user:safeUser(req.user)}));app.post('/api/auth/logout',(_req,res)=>res.sendStatus(204));
// Customer-owned settings are stored inside that user's existing MySQL profile JSON.
app.get('/api/settings',auth,(req,res)=>{const u=req.user;res.json({settings:u.settings||{},profile:{name:u.name||'',businessName:u.businessName||'',phone:u.phone||'',email:u.email||''}})});
app.put('/api/settings',auth,async(req,res)=>{try{const b=req.body||{},allowed=['businessProfile','invoicePreferences','taxFinance','inventoryPreferences'];const incoming={};for(const key of allowed){if(b[key]!==undefined){if(!b[key]||typeof b[key]!=='object'||Array.isArray(b[key]))return res.status(400).json({message:'Invalid settings format.'});incoming[key]=b[key]}}const old=req.user.settings&&typeof req.user.settings==='object'?req.user.settings:{};const settings={...old,...incoming};if(settings.businessProfile){for(const k of ['businessName','ownerName','phone','address','gstin'])if(settings.businessProfile[k]!==undefined&&String(settings.businessProfile[k]).length>1000)return res.status(400).json({message:'A business profile field is too long.'});if(settings.businessProfile.logoUrl!==undefined&&String(settings.businessProfile.logoUrl).length>700000)return res.status(400).json({message:'Business logo is too large. Choose an image under 500 KB.'});if(settings.businessProfile.businessName!==undefined){const businessName=String(settings.businessProfile.businessName).trim();if(!businessName)return res.status(400).json({message:'Business name cannot be empty.'});await updateUserProfile(req.user.uid,{businessName})}if(settings.businessProfile.ownerName!==undefined)await updateUserProfile(req.user.uid,{name:String(settings.businessProfile.ownerName).trim().slice(0,100)});if(settings.businessProfile.phone!==undefined)await updateUserProfile(req.user.uid,{phone:String(settings.businessProfile.phone).trim().slice(0,40)})}await updateUserProfile(req.user.uid,{settings});res.json({settings, message:'Settings saved.'})}catch(e){console.error('Settings save failed:',e.message);res.status(500).json({message:'Could not save settings.'})}});
app.post('/api/auth/change-password',auth,async(req,res)=>{try{const current=String(req.body?.currentPassword||''),next=String(req.body?.newPassword||'');if(next.length<8||next.length>128)return res.status(400).json({message:'New password must be 8–128 characters.'});const [rows]=await pool.query('SELECT password_hash FROM users WHERE id=?',[req.user.uid]);if(!rows.length||!await bcrypt.compare(current,rows[0].password_hash))return res.status(400).json({message:'Current password is incorrect.'});const hash=await bcrypt.hash(next,12);await pool.query('UPDATE users SET password_hash=? WHERE id=?',[hash,req.user.uid]);res.json({message:'Password changed successfully. Please sign in again on other devices.'})}catch(e){console.error('Password change failed:',e.message);res.status(500).json({message:'Could not change password.'})}});
app.get('/api/dashboard',auth,async(req,res)=>{try{const tx=await listRecords('transactions',req.user.uid,'date'),invoices=await listRecords('invoices',req.user.uid,'date'),products=await listRecords('products',req.user.uid);const now=new Date(),monthStart=new Date(now.getFullYear(),now.getMonth(),1),nextMonthStart=new Date(now.getFullYear(),now.getMonth()+1,1);const inCurrentMonth=tx.filter(x=>{const d=recordDate(x.date||x.createdAt);return d&&d>=monthStart&&d<nextMonthStart});const income=inCurrentMonth.filter(x=>recordType(x)==='income'&&isPaidRecord(x)).reduce((a,x)=>a+Number(x.amount||0),0),expenses=inCurrentMonth.filter(x=>recordType(x)==='expense'&&isPaidRecord(x)).reduce((a,x)=>a+Number(x.amount||0),0),low=products.filter(p=>Number(p.stock||0)<=Number(p.lowStockAt??5));const chartStart=new Date(now.getFullYear(),now.getMonth(),1);const cashflow=Array.from({length:12},(_,i)=>{const date=new Date(chartStart.getFullYear(),chartStart.getMonth()+i,1);return{label:date.toLocaleDateString('en-IN',{month:'short'}),year:date.getFullYear(),income:0,expenses:0}});for(const t of tx){const d=recordDate(t.date||t.createdAt);if(!d||!isPaidRecord(t))continue;const idx=(d.getFullYear()-chartStart.getFullYear())*12+d.getMonth()-chartStart.getMonth();if(idx<0||idx>=cashflow.length)continue;const amount=Number(t.amount||0);if(recordType(t)==='income')cashflow[idx].income+=amount;else if(recordType(t)==='expense')cashflow[idx].expenses+=amount}res.json({metrics:{income,expenses,profit:income-expenses,invoiceCount:invoices.length,lowStock:low.length},transactions:tx.slice(0,8),lowStockProducts:low.slice(0,6),cashflow})}catch(e){console.error('Dashboard data failed:',e.message);res.status(500).json({message:'Could not load dashboard data. Please try again.'})}});
app.get('/api/transactions',auth,async(req,res)=>res.json(await listRecords('transactions',req.user.uid,'date')));
app.post('/api/transactions',auth,async(req,res)=>{const b=req.body||{},amount=Number(b.amount);if(!['income','expense'].includes(b.type)||typeof b.description!=='string'||!b.description.trim()||!Number.isFinite(amount)||amount<0||(b.paymentStatus&&!['paid','pending'].includes(b.paymentStatus)))return res.status(400).json({message:'Enter a valid transaction.'});res.status(201).json(await addRecord('transactions',req.user.uid,{userId:req.user.uid,type:b.type,description:b.description.trim(),category:b.category||'Other',amount,date:b.date||new Date().toISOString(),paymentStatus:b.paymentStatus||'paid',partyName:b.partyName||'',notes:b.notes||''}))});
app.patch('/api/transactions/:id',auth,async(req,res)=>{const b=req.body||{},allowed=['description','category','amount','date','partyName','paymentStatus','notes'],patch={};for(const key of allowed)if(b[key]!==undefined)patch[key]=b[key];if(!Object.keys(patch).length)return res.status(400).json({message:'No valid transaction fields supplied.'});if('description'in patch){if(typeof patch.description!=='string'||!patch.description.trim())return res.status(400).json({message:'Description is required.'});patch.description=patch.description.trim()}if('amount'in patch){patch.amount=Number(patch.amount);if(!Number.isFinite(patch.amount)||patch.amount<0)return res.status(400).json({message:'Enter a valid non-negative amount.'})}if('paymentStatus'in patch&&!['paid','pending'].includes(String(patch.paymentStatus).toLowerCase()))return res.status(400).json({message:'Payment status must be Paid or Pending.'});if('paymentStatus'in patch)patch.paymentStatus=String(patch.paymentStatus).toLowerCase();if('category'in patch)patch.category=String(patch.category||'Other').trim()||'Other';if('partyName'in patch)patch.partyName=String(patch.partyName||'').trim();if('notes'in patch)patch.notes=String(patch.notes||'');if('date'in patch){const value=String(patch.date);const d=new Date(value+'T00:00:00');if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(d.getTime()))return res.status(400).json({message:'Enter a valid transaction date.'});patch.date=value}const old=await getRecord('transactions',req.params.id);if(!old||old.userId!==req.user.uid)return res.status(404).json({message:'Transaction not found.'});const updated=await updateRecord('transactions',req.params.id,req.user.uid,patch);if(patch.paymentStatus!==undefined&&old.type==='income'){const linked=await listRecords('invoices',req.user.uid,'date');for(const invoice of linked){if(String(invoice.transactionId||'')!==String(req.params.id)||invoice.status==='cancelled')continue;const nextStatus=patch.paymentStatus==='paid'?'paid':'sent';if(invoice.status!==nextStatus)await updateRecord('invoices',invoice._id,req.user.uid,{status:nextStatus})}}res.json(updated)});
app.delete('/api/transactions/:id',auth,async(req,res)=>{await pool.query('DELETE FROM records WHERE id=? AND collection_name=? AND user_id=?',[req.params.id,'transactions',req.user.uid]);res.sendStatus(204)});
app.get('/api/invoices',auth,async(req,res)=>res.json(await listRecords('invoices',req.user.uid,'date')));
app.post('/api/invoices',auth,async(req,res)=>{const b=req.body||{},items=Array.isArray(b.items)?b.items.map(i=>({name:String(i.name||''),qty:Number(i.qty)||0,price:Number(i.price)||0,tax:Number(i.tax)||0})):[];if(typeof b.customer?.name!=='string'||!b.customer.name.trim()||!items.length||items.some(i=>!i.name.trim()||!Number.isFinite(i.qty)||i.qty<=0||!Number.isFinite(i.price)||i.price<0||!Number.isFinite(i.tax)||i.tax<0||i.tax>100))return res.status(400).json({message:'Enter a customer name and valid invoice items. Quantities must be positive; prices non-negative; tax 0–100.'});let sourceTransaction=null,sourceTransactionRecord=null;if(b.transactionId){const tx=await getRecord('transactions',String(b.transactionId));if(!tx||tx.userId!==req.user.uid||tx.type!=='income')return res.status(400).json({message:'The selected sales transaction could not be found.'});const linked=await listRecords('invoices',req.user.uid,'date');if(linked.some(i=>String(i.transactionId||'')===String(b.transactionId)))return res.status(409).json({message:'This transaction already has an invoice.'});sourceTransaction=String(b.transactionId);sourceTransactionRecord=tx}const subtotal=items.reduce((s,i)=>s+i.qty*i.price,0),taxTotal=items.reduce((s,i)=>s+i.qty*i.price*i.tax/100,0),existing=await listRecords('invoices',req.user.uid,'date'),number=`INV-${new Date().getFullYear()}-${String(existing.length+1).padStart(4,'0')}`;const sourcePaymentStatus=String(sourceTransactionRecord?.paymentStatus||'paid').trim().toLowerCase();const invoiceStatus=sourceTransactionRecord?(sourcePaymentStatus==='pending'?'sent':'paid'):'draft';const invoice={userId:req.user.uid,number,date:b.date||new Date().toISOString(),customer:b.customer,items,status:invoiceStatus,subtotal,taxTotal,total:subtotal+taxTotal};if(sourceTransaction)invoice.transactionId=sourceTransaction;res.status(201).json(await addRecord('invoices',req.user.uid,invoice))});
app.patch('/api/invoices/:id/status',auth,async(req,res)=>{if(!['draft','sent','paid','cancelled'].includes(req.body.status))return res.status(400).json({message:'Invalid invoice status.'});const item=await updateRecord('invoices',req.params.id,req.user.uid,{status:req.body.status});if(!item)return res.status(404).json({message:'Invoice not found.'});res.json(item)});
app.get('/api/products',auth,async(req,res)=>res.json(await listRecords('products',req.user.uid)));
app.post('/api/products',auth,async(req,res)=>{const b=req.body||{};if(typeof b.name!=='string'||!b.name.trim())return res.status(400).json({message:'Product name is required.'});for(const k of ['buyPrice','sellPrice','stock','lowStockAt'])if(b[k]!==undefined&&b[k]!==''&&(!Number.isFinite(Number(b[k]))||Number(b[k])<0))return res.status(400).json({message:'Prices and stock values must be non-negative numbers.'});const barcode=String(b.barcode||'').trim().slice(0,128);if(barcode){const existing=await listRecords('products',req.user.uid);if(existing.some(p=>String(p.barcode||'').trim()===barcode))return res.status(409).json({message:'That barcode is already assigned to another product.'})}res.status(201).json(await addRecord('products',req.user.uid,{userId:req.user.uid,name:b.name.trim(),sku:b.sku||'',barcode,category:b.category||'',buyPrice:Number(b.buyPrice)||0,sellPrice:Number(b.sellPrice)||0,stock:Number(b.stock)||0,lowStockAt:b.lowStockAt===''||b.lowStockAt===undefined?5:Number(b.lowStockAt)}))});
app.patch('/api/products/:id',auth,async(req,res)=>{const allowed=['name','sku','barcode','category','buyPrice','sellPrice','stock','lowStockAt'],u=Object.fromEntries(Object.entries(req.body||{}).filter(([k])=>allowed.includes(k)));if(!Object.keys(u).length)return res.status(400).json({message:'No valid product fields supplied.'});if('name'in u&&!String(u.name).trim())return res.status(400).json({message:'Product name cannot be empty.'});for(const k of ['buyPrice','sellPrice','stock','lowStockAt'])if(k in u){u[k]=Number(u[k]);if(!Number.isFinite(u[k])||u[k]<0)return res.status(400).json({message:'Prices and stock values must be non-negative numbers.'})}if('name'in u)u.name=String(u.name).trim();if('barcode'in u){u.barcode=String(u.barcode||'').trim().slice(0,128);if(u.barcode){const existing=await listRecords('products',req.user.uid);if(existing.some(p=>p._id!==req.params.id&&String(p.barcode||'').trim()===u.barcode))return res.status(409).json({message:'That barcode is already assigned to another product.'})}}const item=await updateRecord('products',req.params.id,req.user.uid,u);if(!item)return res.status(404).json({message:'Product not found.'});res.json(item)});
app.delete('/api/products/:id',auth,async(req,res)=>{await pool.query('DELETE FROM records WHERE id=? AND collection_name=? AND user_id=?',[req.params.id,'products',req.user.uid]);res.sendStatus(204)});
app.get('/api/stock-movements',auth,async(req,res)=>{const rows=await listRecords('stock_movements',req.user.uid,'createdAt',true);res.json(rows)});
app.post('/api/products/:id/stock-movements',auth,async(req,res)=>{const b=req.body||{},type=String(b.type||'');if(!['stock_in','adjustment'].includes(type))return res.status(400).json({message:'Choose stock in or adjustment.'});const qty=Number(b.quantity);if(!Number.isFinite(qty)||qty<=0)return res.status(400).json({message:'Quantity must be greater than zero.'});if(typeof b.reason!=='string'||!b.reason.trim())return res.status(400).json({message:'A reason is required.'});const conn=await pool.getConnection();try{await conn.beginTransaction();const [rows]=await conn.query('SELECT id,user_id,data FROM records WHERE id=? AND collection_name=? AND user_id=? FOR UPDATE',[req.params.id,'products',req.user.uid]);if(!rows.length){await conn.rollback();return res.status(404).json({message:'Product not found.'})}const product={_id:rows[0].id,...parseJSON(rows[0].data)};const previous=Number(product.stock)||0;const delta=type==='stock_in'?qty:Number(b.direction)==='-1'?-qty:qty;const next=previous+delta;if(next<0){await conn.rollback();return res.status(400).json({message:'Stock cannot become negative.'})}const data={...parseJSON(rows[0].data),stock:next};await conn.query('UPDATE records SET data=? WHERE id=? AND collection_name=? AND user_id=?',[JSON.stringify(data),req.params.id,'products',req.user.uid]);const movement={userId:req.user.uid,productId:req.params.id,productName:product.name||'',sku:product.sku||'',type,quantity:Math.abs(delta),change:delta,previousStock:previous,newStock:next,reason:b.reason.trim().slice(0,500),date:new Date().toISOString()};const movementId=randomUUID();await conn.query('INSERT INTO records(id,collection_name,user_id,data) VALUES(?,?,?,?)',[movementId,'stock_movements',req.user.uid,JSON.stringify(movement)]);await conn.commit();res.status(201).json({_id:movementId,...movement})}catch(e){await conn.rollback();console.error('Stock movement failed:',e.message);res.status(500).json({message:'Could not update stock. Please try again.'})}finally{conn.release()}});
app.get('/api/reports',auth,async(req,res)=>{const [tx,invoices]=await Promise.all([listRecords('transactions',req.user.uid,'date'),listRecords('invoices',req.user.uid,'date')]);const paid=tx.filter(x=>recordType(x)==='income'&&isPaidRecord(x)),expensesRows=tx.filter(x=>recordType(x)==='expense'&&isPaidRecord(x)),income=paid.reduce((a,x)=>a+Number(x.amount||0),0),expenses=expensesRows.reduce((a,x)=>a+Number(x.amount||0),0),byCategory={},byPaymentMethod={},monthly={};for(const x of expensesRows)byCategory[x.category||'Other']=(byCategory[x.category||'Other']||0)+Number(x.amount||0);for(const x of paid){const method=String(x.paymentMethod||'other').toUpperCase();byPaymentMethod[method]=(byPaymentMethod[method]||0)+Number(x.amount||0);const d=recordDate(x.date||x.createdAt);if(d){const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;monthly[key]??={month:key,income:0,expenses:0};monthly[key].income+=Number(x.amount||0)}}for(const x of expensesRows){const d=recordDate(x.date||x.createdAt);if(d){const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;monthly[key]??={month:key,income:0,expenses:0};monthly[key].expenses+=Number(x.amount||0)}}const posInvoices=invoices.filter(i=>i.source==='pos'),posSales=posInvoices.length,posRevenue=posInvoices.filter(i=>i.status==='paid').reduce((a,i)=>a+Number(i.total||0),0),pendingPos=posInvoices.filter(i=>i.status!=='paid').reduce((a,i)=>a+Number(i.total||0),0);res.json({income,expenses,profit:income-expenses,byCategory,transactionCount:tx.length,posSales,posRevenue,pendingPos,byPaymentMethod,monthly:Object.values(monthly).sort((a,b)=>a.month.localeCompare(b.month)).slice(-12),invoiceCount:invoices.length})});
app.get('/api/plans',async(_req,res)=>res.json((await listPlans()).filter(p=>p.active)));

app.post('/api/subscriptions/select',auth,async(req,res)=>{
 try{
  const plan=await getPlan(String(req.body?.planId||''));
  if(!plan||!plan.active)return res.status(404).json({message:'Plan not found.'});
  if(req.user.role==='admin')return res.status(400).json({message:'Admin accounts do not need a customer subscription.'});

  // Never interrupt a currently paid billing period.
  if(hasPaidSubscriptionAccess(req.user)){
   return res.status(409).json({
    code:'SUBSCRIPTION_STILL_ACTIVE',
    message:'Your current subscription is still paid and active. You can choose another plan after your current billing period ends.'
   });
  }

  // Resolve an old subscription directly with Razorpay before allowing renewal.
  if(req.user.razorpaySubscriptionId){
   if(!razorpay){
    return res.status(503).json({message:'Subscription renewal cannot be checked right now. Please try again later.'});
   }

   let oldSubscription;
   try{
    oldSubscription=await razorpay.subscriptions.fetch(req.user.razorpaySubscriptionId);
   }catch(fetchError){
    console.error('Previous subscription lookup failed:',fetchError.message);
    return res.status(409).json({
     code:'SUBSCRIPTION_NEEDS_RESOLUTION',
     message:'We could not confirm the status of your previous subscription. Please try again later or contact SAVRO support.'
    });
   }

   const oldStatus=String(oldSubscription?.status||'').toLowerCase();
   const terminalStatuses=['cancelled','completed','expired'];

   if(!terminalStatuses.includes(oldStatus)){
    return res.status(409).json({
     code:'SUBSCRIPTION_NEEDS_RESOLUTION',
     message:'Your previous Razorpay subscription is not confirmed as ended. Please resolve it before starting another subscription.'
    });
   }

   // Clear the old ID only after Razorpay confirms it has ended.
   await updateUserProfile(req.user.uid,{
    razorpaySubscriptionId:null,
    subscriptionStatus:'none',
    subscriptionEndsAt:null
   });

   req.user.razorpaySubscriptionId=null;
   req.user.subscriptionStatus='none';
   req.user.subscriptionEndsAt=null;
   req.user.subscriptionExpired=false;
  }

  await updateUserProfile(req.user.uid,{
   subscriptionPlan:plan.name,
   selectedPlanId:plan._id,
   subscriptionStatus:'pending_payment',
   razorpaySubscriptionId:null,
   subscriptionEndsAt:null
  });

  res.json({
   user:safeUser(await getUser(req.user.uid)),
   message:'Plan selected. Paid access remains locked until payment is verified.'
  });
 }catch(e){
  console.error('Plan selection failed:',e.message);
  res.status(500).json({message:'Could not save your plan selection.'});
 }
});


app.post('/api/subscriptions/create', auth, async (req, res) => {
  try {
    if (!razorpay) {
      return res.status(503).json({
        message: 'Razorpay is not configured.'
      });
    }

    const plan = await getPlan(req.body.planId);

    if (!plan || !plan.active) {
      return res.status(404).json({ message: 'Plan not found.' });
    }

    if (req.user.role === 'admin') {
      return res.status(400).json({ message: 'Admin accounts do not need a customer subscription.' });
    }
    if (hasPaidSubscriptionAccess(req.user)) {
      return res.status(409).json({ message: 'Your current subscription is still active. You can start another plan after the current paid period ends.' });
    }
    if (req.user.razorpaySubscriptionId && ['pending_payment', 'past_due'].includes(String(req.user.subscriptionStatus || '').toLowerCase())) {
      return res.status(409).json({ message: 'Your previous subscription needs to be resolved before starting another checkout. Please contact SAVRO support.' });
    }
    if (req.user.selectedPlanId !== plan._id) {
      return res.status(409).json({ message: 'Please select this plan again before starting checkout.' });
    }

    const price = Number(plan.price);
    const period = String(plan.period || 'monthly').toLowerCase();
    const interval = Number(plan.interval || 1);

    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ message: 'This plan has an invalid price.' });
    }
    if (!['monthly', 'yearly'].includes(period) || !Number.isInteger(interval) || interval < 1) {
      return res.status(400).json({ message: 'This plan has an invalid billing period.' });
    }

    // Razorpay total_count is the number of charges, not the service duration
    // granted by one charge. Cap the recurring schedule at roughly 10 years.
    const totalCount = Math.max(1, Math.floor((period === 'yearly' ? 10 : 120) / interval));

    // Create a new Razorpay plan when the saved price or billing schedule changes.
    // Existing Razorpay plans and subscriptions are not modified.
    let planId = plan.razorpayPlanId;

    if (!planId || Number(plan.razorpayPlanPrice) !== price || plan.razorpayPlanPeriod !== period || Number(plan.razorpayPlanInterval || 1) !== interval) {
      const rp = await razorpay.plans.create({
        period,
        interval,
        item: {
          name: `Savro ${plan.name}`,
          amount: Math.round(price * 100),
          currency: 'INR',
          description: `${plan.name} bookkeeping plan`
        }
      });

      planId = rp.id;

      await updatePlan(plan._id, {
        razorpayPlanId: planId,
        razorpayPlanPrice: price,
        razorpayPlanPeriod: period,
        razorpayPlanInterval: interval
      });
    }

    const sub = await razorpay.subscriptions.create({
      plan_id: planId,
      total_count: totalCount,
      quantity: 1,
      customer_notify: true,
      notes: {
        userId: req.user.uid,
        plan: plan.name,
        billingPeriod: period
      }
    });

    await updateUserProfile(req.user.uid, {
      razorpaySubscriptionId: sub.id,
      subscriptionPlan: plan.name,
      subscriptionStatus: 'pending_payment'
    });

    res.json({
      subscriptionId: sub.id,
      keyId: process.env.RAZORPAY_KEY_ID,
      plan
    });
  } catch (e) {
    console.error('Subscription creation failed:', e.message);
    res.status(500).json({
      message: 'Could not create the subscription. Please try again.'
    });
  }
});

async function updateUserProfile(id,patch){const [rows]=await pool.query('SELECT profile FROM users WHERE id=?',[id]);if(!rows.length)return;await pool.query('UPDATE users SET profile=? WHERE id=?',[JSON.stringify({...parseJSON(rows[0].profile),...patch}),id])}
app.post('/api/subscriptions/verify',auth,async(req,res)=>{
  try {
    const paymentId=String(req.body?.razorpay_payment_id||'');
    const subscriptionId=String(req.body?.razorpay_subscription_id||'');
    const signature=String(req.body?.razorpay_signature||'');
    if(!paymentId||!subscriptionId||!/^[a-f0-9]{64}$/i.test(signature)){
      return res.status(400).json({message:'Invalid payment verification details.'});
    }
    if(!req.user.razorpaySubscriptionId||req.user.razorpaySubscriptionId!==subscriptionId){
      return res.status(400).json({message:'Subscription does not match your account.'});
    }
    const secret=process.env.RAZORPAY_KEY_SECRET;
    if(!secret||!razorpay)return res.status(503).json({message:'Payment verification is not configured.'});
    const expected=crypto.createHmac('sha256',secret).update(`${paymentId}|${subscriptionId}`).digest();
    const received=Buffer.from(signature,'hex');
    if(received.length!==expected.length||!crypto.timingSafeEqual(received,expected)){
      return res.status(400).json({message:'Payment signature verification failed.'});
    }

    // A valid Checkout signature confirms the callback, but the subscription
    // must be fetched from Razorpay before SAVRO unlocks paid features.
    let remote;
    try {
      remote=await razorpay.subscriptions.fetch(subscriptionId);
    } catch(fetchError) {
      console.warn('Could not fetch subscription after verified checkout:',fetchError.message);
      return res.status(200).json({
        verified:true,
        subscriptionStatus:'pending_payment',
        message:'Payment response verified. Waiting for Razorpay subscription confirmation.'
      });
    }
    if(!remote||remote.id!==subscriptionId){
      return res.status(400).json({message:'Razorpay subscription could not be matched to this account.'});
    }

    const remoteStatus=String(remote.status||'').toLowerCase();
    const statusMap={active:'active',halted:'past_due',cancelled:'cancelled',completed:'cancelled'};
    const confirmedStatus=statusMap[remoteStatus];
    if(confirmedStatus){
      const endTimestamp=Number(remote.current_end||remote.end_at||0);
      const patch={subscriptionStatus:confirmedStatus};
      if(endTimestamp>0)patch.subscriptionEndsAt=new Date(endTimestamp*1000).toISOString();
      await updateUserProfile(req.user.uid,patch);
    }

    res.json({
      verified:true,
      subscriptionStatus:confirmedStatus||'pending_payment',
      message:confirmedStatus==='active'
        ?'Your subscription is active.'
        :'Payment response verified. Waiting for Razorpay to activate the subscription.'
    });
  } catch(e) {
    console.error('Subscription verification failed:',e.message);
    res.status(500).json({message:'Could not verify the payment response.'});
  }
});

app.post('/api/subscriptions/cancel',auth,async(req,res)=>{if(!razorpay||!req.user.razorpaySubscriptionId)return res.status(400).json({message:'No active Razorpay subscription.'});const c=await razorpay.subscriptions.cancel(req.user.razorpaySubscriptionId,{cancel_at_cycle_end:1});if(c?.current_end)await updateUserProfile(req.user.uid,{subscriptionEndsAt:new Date(c.current_end*1000).toISOString()});res.json({message:'Subscription cancellation scheduled for the end of the billing cycle.'})});
app.post('/api/payments/razorpay/webhook',async(req,res)=>{
  try {
    const secret=process.env.RAZORPAY_WEBHOOK_SECRET;
    if(!secret)return res.status(503).send('Webhook secret not configured');

    // express.json captures the exact request bytes in req.rawBody above.
    // Verify those bytes; never verify a re-serialized JSON object.
    const raw=req.rawBody;
    const signature=req.headers['x-razorpay-signature'];
    if(!raw||typeof signature!=='string'||!/^[a-f0-9]{64}$/i.test(signature)){
      return res.status(401).send('Invalid signature');
    }
    const expected=crypto.createHmac('sha256',secret).update(raw).digest();
    const received=Buffer.from(signature,'hex');
    if(received.length!==expected.length||!crypto.timingSafeEqual(received,expected)){
      return res.status(401).send('Invalid signature');
    }

    const event=req.body&&typeof req.body==='object'?req.body:JSON.parse(raw.toString('utf8'));
    const entity=event?.payload?.subscription?.entity;
    const subscriptionId=entity?.id;
    const statusMap={
      'subscription.activated':'active',
      'subscription.charged':'active',
      'subscription.resumed':'active',
      'subscription.halted':'past_due',
      'subscription.cancelled':'cancelled',
      'subscription.completed':'cancelled'
    };
    const status=statusMap[event.event];

    if(subscriptionId&&status){
      const [rows]=await pool.query('SELECT id,profile FROM users');
      for(const row of rows){
        const profile=parseJSON(row.profile)||{};
        if(profile.razorpaySubscriptionId!==subscriptionId)continue;
        const patch={subscriptionStatus:status};
        const endTimestamp=Number(entity.current_end||entity.end_at||0);
        if(endTimestamp>0)patch.subscriptionEndsAt=new Date(endTimestamp*1000).toISOString();
        await updateUserProfile(row.id,patch);
        break;
      }
    }

    // Acknowledge valid, unrelated, or already-processed events so Razorpay
    // does not retry events SAVRO does not need.
    return res.sendStatus(200);
  } catch(e) {
    console.error('Webhook error',e.message);
    return res.sendStatus(500);
  }
});
app.get('/api/admin/users',auth,adminOnly,async(_req,res)=>{const [rows]=await pool.query('SELECT * FROM users ORDER BY created_at DESC');res.json(rows.map(userShape).map(safeUser))});
app.patch('/api/admin/users/:id/status',auth,adminOnly,async(req,res)=>{if(!['active','past_due','cancelled','none','pending_payment'].includes(req.body.subscriptionStatus))return res.status(400).json({message:'Invalid subscription status. Use the admin trial-extension action to grant trial access.'});const user=await getUser(req.params.id);if(!user)return res.status(404).json({message:'User not found.'});await updateUserProfile(req.params.id,{subscriptionStatus:req.body.subscriptionStatus});res.json(safeUser(await getUser(req.params.id)))});
app.post('/api/admin/users/:id/extend-trial',auth,adminOnly,async(req,res)=>{const days=Number(req.body?.days??30);if(!Number.isInteger(days)||days<1||days>365)return res.status(400).json({message:'Trial extension must be between 1 and 365 days.'});const user=await getUser(req.params.id);if(!user)return res.status(404).json({message:'User not found.'});const currentEnd=user.trialEndsAt?new Date(user.trialEndsAt):new Date();const base=Number.isFinite(currentEnd.getTime())&&currentEnd.getTime()>Date.now()?currentEnd:new Date();const trialEndsAt=new Date(base.getTime()+days*86400000).toISOString();await updateUserProfile(req.params.id,{subscriptionStatus:'trial',trialEndsAt,subscriptionPlan:null,subscriptionEndsAt:null});res.json({user:safeUser(await getUser(req.params.id)),message:`Trial extended by ${days} days.`})});
app.get('/api/admin/plans',auth,adminOnly,async(_req,res)=>res.json(await listPlans()));
app.post('/api/admin/plans',auth,adminOnly,async(req,res)=>{const b=req.body||{},price=Number(b.price),name=typeof b.name==='string'?b.name.trim():'';if(!name||name.length>50||!Number.isFinite(price)||price<=0||!['monthly','yearly'].includes(b.period||'monthly'))return res.status(400).json({message:'Enter a plan name (up to 50 characters), a positive price, and a valid billing period.'});res.status(201).json(await addPlan({name,price,period:b.period||'monthly',interval:1,features:Array.isArray(b.features)?b.features:[],active:true}))});
app.patch('/api/admin/plans/:id',auth,adminOnly,async(req,res)=>{const allowed=['name','price','period','interval','features','active'],u=Object.fromEntries(Object.entries(req.body||{}).filter(([k])=>allowed.includes(k)));if('price'in u&&(!Number.isFinite(Number(u.price))||Number(u.price)<0))return res.status(400).json({message:'Plan price must be non-negative.'});if('period'in u&&!['monthly','yearly'].includes(u.period))return res.status(400).json({message:'Invalid plan period.'});if('features'in u&&(!Array.isArray(u.features)||u.features.some(x=>typeof x!=='string')))return res.status(400).json({message:'Features must be a list of text values.'});if('price'in u)u.price=Number(u.price);const plan=await updatePlan(req.params.id,u);if(!plan)return res.status(404).json({message:'Plan not found.'});res.json(plan)});
// Savro Support is mounted under its own URL and database namespace.
// A Support configuration/database problem must not prevent the main Savro app from starting.
app.use('/support', express.static(path.join(ROOT_DIR,'support-public')));
try {
    app.use('/api/support', await initializeSupport({ authenticateCustomer: supportCustomerAuth, mainPool: pool }));
    console.log('Savro Support integration initialized.');
} catch (supportError) {
    console.error('Savro Support is temporarily unavailable; main Savro will continue:', supportError.message);
    app.use('/api/support', (_req, res) => res.status(503).json({
        error: 'Savro Support is temporarily unavailable. Please try again later.'
    }));
}


// POS scanner pairing and scan queue. Sessions are stored per SAVRO account in MySQL,
// so the phone never depends on the old Firebase scanner collections.

function requirePosPlan(req,res){
 const plan=String(req.user.subscriptionPlan||'').trim().toLowerCase();
 if(!hasPaidSubscriptionAccess(req.user)||!['business','pro'].includes(plan)){
  res.status(403).json({
   code:'POS_PLAN_REQUIRED',
   message:'POS Billing is available on active Business and Pro subscriptions.'
  });
  return false;
 }
 return true;
}

// Persistent, business-owned Mobile Scanner pairing. Each phone receives its own
// revocable device token; employee phones do not need separate SAVRO subscriptions.
const scannerTokenHash=value=>crypto.createHash('sha256').update(String(value)).digest('hex');

async function scannerOwnerCanUsePos(ownerId){
 const owner=await getUser(ownerId);
 return owner&&hasPaidSubscriptionAccess(owner)&&['business','pro'].includes(String(owner.subscriptionPlan||'').trim().toLowerCase())?owner:null;
}

async function scannerDeviceAuth(req,res,next){
 const h=req.headers.authorization||'',token=h.startsWith('Bearer ')?h.slice(7):'';
 if(!token)return res.status(401).json({message:'This phone is not paired. Scan the business QR code again.'});
 try{
  const hash=scannerTokenHash(token),devices=await listRecords('scanner_devices');
  const device=devices.find(x=>x.tokenHash===hash&&x.active);
  if(!device)return res.status(401).json({message:'This phone has been unpaired. Ask the owner to pair it again.'});
  const owner=await scannerOwnerCanUsePos(device.userId);
  if(!owner)return res.status(403).json({message:'The business POS subscription is not active.'});
  const sessions=await listRecords('scanner_sessions',device.userId),session=sessions.find(x=>x.sessionId===device.sessionId&&x.active);
  if(!session)return res.status(403).json({message:'The business scanner pairing has been disconnected.'});
  await updateRecord('scanner_devices',device._id,device.userId,{lastSeenAt:new Date().toISOString()});
  req.scannerDevice=device;req.scannerOwner=owner;req.scannerSession=session;next();
 }catch(e){console.error('Scanner device authentication failed:',e.message);res.status(500).json({message:'Could not verify this scanner device.'})}
}
app.post('/api/pos/scanner/pair',async(req,res)=>{
 try{
  const code=String(req.body?.pairingCode||'').trim(),deviceName=String(req.body?.deviceName||'Mobile scanner').trim().slice(0,80)||'Mobile scanner';
  if(!code||code.length>160)return res.status(400).json({message:'Invalid business pairing QR code.'});
  const sessions=await listRecords('scanner_sessions');
  const session=sessions.find(x=>x.pairingCode===code&&x.active);
  if(!session)return res.status(404).json({message:'This business QR code has expired. Ask the owner to display the latest QR code.'});
  const owner=await scannerOwnerCanUsePos(session.userId);
  if(!owner)return res.status(403).json({message:'The owner’s Business or Pro subscription is not active.'});
  const devices=await listRecords('scanner_devices',session.userId),active=devices.filter(x=>x.sessionId===session.sessionId&&x.active);
  const limit=Math.max(1,Math.min(20,Number(session.deviceLimit)||5));
  if(active.length>=limit)return res.status(409).json({code:'SCANNER_DEVICE_LIMIT',message:`This business has reached its ${limit}-device scanner limit. Ask the owner to remove an old device.`});
  const deviceToken=crypto.randomBytes(32).toString('base64url'),now=new Date().toISOString();
  const device=await addRecord('scanner_devices',session.userId,{userId:session.userId,sessionId:session.sessionId,deviceName,tokenHash:scannerTokenHash(deviceToken),active:true,pairedAt:now,lastSeenAt:now});
  res.status(201).json({token:deviceToken,deviceId:device._id,deviceName,pairedAt:now,ownerName:owner.businessName||owner.name||'Business'});
 }catch(e){console.error('Scanner pairing failed:',e.message);res.status(500).json({message:'Could not pair this phone. Please try again.'})}
});
app.get('/api/pos/scanner/device',scannerDeviceAuth,async(req,res)=>res.json({ok:true,deviceId:req.scannerDevice._id,deviceName:req.scannerDevice.deviceName,ownerName:req.scannerOwner.businessName||req.scannerOwner.name||'Business',pcLastSeenAt:req.scannerSession.pcLastSeenAt||null}));
app.post('/api/pos/scanner/device/unpair',scannerDeviceAuth,async(req,res)=>{
 await updateRecord('scanner_devices',req.scannerDevice._id,req.scannerOwner.uid,{active:false,unpairedAt:new Date().toISOString()});
 res.json({ok:true,message:'This phone has been unpaired.'});
});
app.post('/api/pos/scanner/device/scans',scannerDeviceAuth,async(req,res)=>{
 const barcode=String(req.body?.barcode||'').trim().slice(0,128);
 if(!barcode)return res.status(400).json({message:'Barcode is required.'});
 const now=new Date().toISOString();
 await updateRecord('scanner_sessions',req.scannerSession._id,req.scannerOwner.uid,{connected:true,phoneLastSeenAt:now});
 const scan=await addRecord('mobile_scans',req.scannerOwner.uid,{userId:req.scannerOwner.uid,sessionId:req.scannerSession.sessionId,deviceId:req.scannerDevice._id,barcode,status:'pending',createdAt:now});
 res.status(201).json({ok:true,scanId:scan._id});
});
app.patch('/api/pos/scanner/sessions/:id/device-limit',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const limit=Number(req.body?.limit);
 if(!Number.isInteger(limit)||limit<1||limit>20)return res.status(400).json({message:'Choose a device limit between 1 and 20.'});
 const sessions=await listRecords('scanner_sessions',req.user.uid),session=sessions.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 await updateRecord('scanner_sessions',session._id,req.user.uid,{deviceLimit:limit});
 res.json({ok:true,deviceLimit:limit});
});
app.get('/api/pos/scanner/sessions/:id/devices',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const sessions=await listRecords('scanner_sessions',req.user.uid),session=sessions.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 const devices=await listRecords('scanner_devices',req.user.uid);
 res.json(devices.filter(x=>x.sessionId===session.sessionId&&x.active).map(x=>({_id:x._id,deviceName:x.deviceName,pairedAt:x.pairedAt,lastSeenAt:x.lastSeenAt})));
});
app.delete('/api/pos/scanner/devices/:deviceId',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const [rows]=await pool.query('SELECT id FROM records WHERE collection_name=? AND id=? AND user_id=? LIMIT 1',['scanner_devices',req.params.deviceId,req.user.uid]);
 if(!rows.length)return res.status(404).json({message:'Scanner device not found.'});
 const device=await getRecord('scanner_devices',req.params.deviceId);
 if(!device)return res.status(404).json({message:'Scanner device not found.'});
 await updateRecord('scanner_devices',device._id,req.user.uid,{active:false,unpairedAt:new Date().toISOString()});
 // Rotate the invite QR after revocation so a removed employee cannot simply pair again
 // using an old screenshot; already-paired phones keep their independent device tokens.
 const sessions=await listRecords('scanner_sessions',req.user.uid),session=sessions.find(x=>x.sessionId===device.sessionId&&x.active);
 if(session)await updateRecord('scanner_sessions',session._id,req.user.uid,{pairingCode:crypto.randomBytes(32).toString('base64url')});
 res.json({ok:true,message:'Device unpaired. Share the refreshed QR code with authorized employees.'});
});
app.post('/api/pos/scanner/sessions',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const now=new Date().toISOString();
 const existing=(await listRecords('scanner_sessions',req.user.uid)).find(x=>x.active);
 if(existing){
  let session=existing;
  const patch={pcLastSeenAt:now};
  if(!session.pairingCode)patch.pairingCode=crypto.randomBytes(32).toString('base64url');
  if(!session.deviceLimit)patch.deviceLimit=5;
  session=await updateRecord('scanner_sessions',session._id,req.user.uid,patch);
  return res.json({sessionId:session.sessionId,session:session._id,active:true,connected:!!session.connected,createdAt:session.createdAt,pairingCode:session.pairingCode});
 }
 const id=randomUUID().replace(/-/g,'');
 const session=await addRecord('scanner_sessions',req.user.uid,{userId:req.user.uid,active:true,connected:false,createdAt:now,pcLastSeenAt:now,pairingCode:crypto.randomBytes(32).toString('base64url'),deviceLimit:5});
 // Persist the public pairing id before returning it, so the phone cannot
 // race the first session lookup and receive a temporary 404.
 const saved=await updateRecord('scanner_sessions',session._id,req.user.uid,{sessionId:id});
 res.status(201).json({sessionId:id,session:session._id,active:true,connected:false,createdAt:now,pairingCode:saved.pairingCode,deviceLimit:5});
});
app.get('/api/pos/scanner/sessions/:id',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const rows=await listRecords('scanner_sessions',req.user.uid);
 let session=rows.find(x=>x.sessionId===req.params.id);
 if(!session||!session.active)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 if(!session.pairingCode)session=await updateRecord('scanner_sessions',session._id,req.user.uid,{pairingCode:crypto.randomBytes(32).toString('base64url'),deviceLimit:5});
 res.json({sessionId:session.sessionId,active:!!session.active,connected:!!session.connected,pairingCode:session.pairingCode,deviceLimit:Number(session.deviceLimit)||5,pcLastSeenAt:session.pcLastSeenAt||null,phoneLastSeenAt:session.phoneLastSeenAt||null});
});
app.post('/api/pos/scanner/sessions/:id/heartbeat',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const rows=await listRecords('scanner_sessions',req.user.uid),session=rows.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 await updateRecord('scanner_sessions',session._id,req.user.uid,{pcLastSeenAt:new Date().toISOString()});
 res.json({ok:true});
});
app.post('/api/pos/scanner/sessions/:id/connect',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const rows=await listRecords('scanner_sessions',req.user.uid),session=rows.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 await updateRecord('scanner_sessions',session._id,req.user.uid,{connected:true,phoneLastSeenAt:new Date().toISOString()});
 res.json({ok:true,connected:true});
});
app.post('/api/pos/scanner/sessions/:id/scans',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const rows=await listRecords('scanner_sessions',req.user.uid),session=rows.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 const barcode=String(req.body?.barcode||'').trim().slice(0,128);
 if(!barcode)return res.status(400).json({message:'Barcode is required.'});
 await updateRecord('scanner_sessions',session._id,req.user.uid,{connected:true,phoneLastSeenAt:new Date().toISOString()});
 const scan=await addRecord('mobile_scans',req.user.uid,{userId:req.user.uid,sessionId:req.params.id,barcode,status:'pending',createdAt:new Date().toISOString()});
 res.status(201).json({ok:true,scanId:scan._id});
});
app.get('/api/pos/scanner/sessions/:id/scans',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const sessions=await listRecords('scanner_sessions',req.user.uid),session=sessions.find(x=>x.sessionId===req.params.id&&x.active);
 if(!session)return res.status(404).json({message:'Scanner pairing is no longer active.'});
 const scans=await listRecords('mobile_scans',req.user.uid);
 res.json(scans.filter(x=>x.sessionId===req.params.id&&x.status==='pending').slice(0,30));
});
app.patch('/api/pos/scanner/scans/:scanId',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const status=String(req.body?.status||'');
 if(!['processed','error'].includes(status))return res.status(400).json({message:'Invalid scan status.'});
 // Verify ownership from the SQL owner column. Older scan queue rows did not
 // store userId inside their JSON payload, so checking scan.userId caused every
 // acknowledgement to return 404 and the PC kept processing the same scan.
 const [ownedScan]=await pool.query(
  'SELECT id FROM records WHERE collection_name=? AND id=? AND user_id=? LIMIT 1',
  ['mobile_scans',req.params.scanId,req.user.uid]
 );
 if(!ownedScan.length)return res.status(404).json({message:'Scan not found.'});
 const updated=await updateRecord('mobile_scans',req.params.scanId,req.user.uid,{userId:req.user.uid,status,processedAt:new Date().toISOString(),error:status==='error'?String(req.body?.error||'Could not add barcode').slice(0,300):null});
 if(!updated)return res.status(404).json({message:'Scan not found.'});
 res.json(updated);
});
app.post('/api/pos/scanner/sessions/:id/disconnect',auth,async(req,res)=>{
 if(!requirePosPlan(req,res))return;
 const rows=await listRecords('scanner_sessions',req.user.uid),session=rows.find(x=>x.sessionId===req.params.id);
 if(session){
  await updateRecord('scanner_sessions',session._id,req.user.uid,{active:false,pairingCode:null,disconnectedAt:new Date().toISOString()});
  const devices=await listRecords('scanner_devices',req.user.uid);
  for(const device of devices.filter(x=>x.sessionId===session.sessionId&&x.active))await updateRecord('scanner_devices',device._id,req.user.uid,{active:false,unpairedAt:new Date().toISOString()});
 }
 res.json({ok:true});
});

// POS checkout is limited server-side to active Business and Pro subscriptions.
// Stock, invoice, transaction and stock-movement records are committed atomically.
app.post('/api/pos/sales',auth,async(req,res)=>{
 const plan=String(req.user.subscriptionPlan||'').trim().toLowerCase();
  if(!hasPaidSubscriptionAccess(req.user)||!['business','pro'].includes(plan))return res.status(403).json({code:'POS_PLAN_REQUIRED',message:'POS Billing is available on active Business and Pro subscriptions.'});
 const b=req.body||{},rawItems=Array.isArray(b.items)?b.items:[];
 const customerName=String(b.customerName||'Walk-in customer').trim().slice(0,120);
 const paymentStatus=String(b.paymentStatus||'paid').toLowerCase(),paymentMethod=String(b.paymentMethod||'cash').toLowerCase();
 const saleId=String(b.saleId||'').trim().slice(0,80);
 if(!saleId||!rawItems.length||rawItems.length>100||!['paid','pending'].includes(paymentStatus)||!['cash','upi','card','other'].includes(paymentMethod))return res.status(400).json({message:'Add valid products and choose a payment status and payment method.'});
 const priorInvoices=await listRecords('invoices',req.user.uid,'date');
 const priorInvoice=priorInvoices.find(i=>i.saleId===saleId);
 if(priorInvoice){const priorTx=priorInvoice.transactionId?await getRecord('transactions',priorInvoice.transactionId):null;return res.json({invoice:priorInvoice,transaction:priorTx})}
 const quantities=new Map();
 for(const line of rawItems){const id=String(line.productId||'').trim(),qty=Number(line.qty);if(!id||!Number.isFinite(qty)||qty<=0||qty>100000)return res.status(400).json({message:'Each product needs a valid positive quantity.'});quantities.set(id,(quantities.get(id)||0)+qty)}
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const ids=[...quantities.keys()];
  const [rows]=await conn.query('SELECT id,data FROM records WHERE collection_name=? AND user_id=? AND id IN (?) FOR UPDATE',['products',req.user.uid,ids]);
  const productMap=new Map(rows.map(row=>[row.id,parseJSON(row.data)||{}]));
  if(productMap.size!==ids.length){await conn.rollback();return res.status(400).json({message:'One or more selected products no longer exist. Refresh the POS screen and try again.'})}
  const taxRate=Math.max(0,Math.min(100,Number(req.user.settings?.taxFinance?.defaultTaxRate)||0));
  const invoiceItems=[];let subtotal=0,taxTotal=0;
  for(const [id,qty] of quantities){
   const p=productMap.get(id),stock=Number(p.stock)||0;
   if(stock<qty){await conn.rollback();return res.status(409).json({code:'INSUFFICIENT_STOCK',message:`Not enough stock for ${String(p.name||'this product')}. Available: ${stock}.`})}
   const price=Number(p.sellPrice)||0,lineSubtotal=price*qty,lineTax=lineSubtotal*taxRate/100;
   subtotal+=lineSubtotal;taxTotal+=lineTax;
   invoiceItems.push({productId:id,name:String(p.name||'Product'),sku:String(p.sku||''),barcode:String(p.barcode||''),qty,price,tax:taxRate});
  }
  const total=subtotal+taxTotal,date=new Date().toISOString(),invoiceNumber=`POS-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0,4).toUpperCase()}`;
  const invoiceId=randomUUID(),transactionId=randomUUID();
  const invoice={userId:req.user.uid,number:invoiceNumber,date,customer:{name:customerName,phone:String(b.customerPhone||'').trim().slice(0,30)},items:invoiceItems,status:paymentStatus==='paid'?'paid':'sent',subtotal,taxTotal,total,source:'pos',saleId,transactionId,paymentMethod};
  const transaction={userId:req.user.uid,type:'income',description:`POS sale · ${invoiceItems.length} product${invoiceItems.length===1?'':'s'}`,category:'Sales',amount:total,date,paymentStatus,partyName:customerName,notes:`POS invoice ${invoiceNumber} · ${paymentMethod.toUpperCase()}`,paymentMethod};
  await conn.query('INSERT INTO records(id,collection_name,user_id,data) VALUES(?,?,?,?)',[invoiceId,'invoices',req.user.uid,JSON.stringify(invoice)]);
  await conn.query('INSERT INTO records(id,collection_name,user_id,data) VALUES(?,?,?,?)',[transactionId,'transactions',req.user.uid,JSON.stringify(transaction)]);
  for(const [id,qty] of quantities){
   const p=productMap.get(id),previous=Number(p.stock)||0,next=previous-qty;
   const updated={...p,stock:next};
   await conn.query('UPDATE records SET data=? WHERE id=? AND collection_name=? AND user_id=?',[JSON.stringify(updated),id,'products',req.user.uid]);
   const movement={userId:req.user.uid,productId:id,productName:String(p.name||''),sku:String(p.sku||''),type:'adjustment',quantity:qty,change:-qty,previousStock:previous,newStock:next,reason:`POS sale ${invoiceNumber}`,date};
   await conn.query('INSERT INTO records(id,collection_name,user_id,data) VALUES(?,?,?,?)',[randomUUID(),'stock_movements',req.user.uid,JSON.stringify(movement)]);
  }
  await conn.commit();
  res.status(201).json({invoice:{_id:invoiceId,...invoice},transaction:{_id:transactionId,...transaction}});
 }catch(error){
  await conn.rollback();
  console.error('POS checkout failed:',error.message);
  res.status(500).json({message:'Could not complete this sale. No stock changes were saved; please try again.'});
 }finally{conn.release()}
});

app.get('/api/health',async(_req,res)=>{try{await pool.query('SELECT 1');res.json({ok:true,service:'Ledgerly MySQL API'})}catch{res.status(503).json({ok:false,service:'Ledgerly MySQL API',message:'MySQL is unavailable.'})}});
app.get(/.*/, (req,res,next)=>{if(req.path.startsWith('/api/'))return res.status(404).json({message:'API endpoint not found.'});res.sendFile(path.join(PUBLIC_DIR,'index.html'),e=>{if(e)next(e)})});
app.use((err,req,res,next)=>{if(res.headersSent)return next(err);console.error('Request failed:',err.message);const s=Number(err.status||err.statusCode);res.status(s>=400&&s<600?s:500).json({message:s>=400&&s<500?err.message:'An unexpected server error occurred.'})});

try {
    await initDB();

    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Ledgerly MySQL API running on port ${PORT}`);
    });
} catch (e) {
    console.error(
        'Could not connect to MySQL or initialize tables:',
        e.message
    );
    process.exit(1);
}

