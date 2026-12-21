const state={token:localStorage.getItem('ledgerly_token'),user:null,page:'dashboard',data:{},selectedPlan:'trial',posCart:[],posProducts:[],posTaxRate:0,pendingBarcode:'',posSaleId:null};
let posCameraStream=null,posCameraFrame=0,posLastCameraCode='',posLastCameraAt=0;
let posScanAudio=null;
function unlockPosScanAudio(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;posScanAudio=posScanAudio||new C();if(posScanAudio.state==='suspended')posScanAudio.resume().catch(()=>{});}catch{}}
function playPosScanSound(){try{unlockPosScanAudio();if(!posScanAudio)return;const now=posScanAudio.currentTime,osc=posScanAudio.createOscillator(),gain=posScanAudio.createGain();osc.type='sine';osc.frequency.value=880;gain.gain.setValueAtTime(.32,now);gain.gain.exponentialRampToValueAtTime(.001,now+.22);osc.connect(gain);gain.connect(posScanAudio.destination);osc.start(now);osc.stop(now+.23);}catch{}}
document.addEventListener('pointerdown',unlockPosScanAudio,{passive:true});document.addEventListener('keydown',unlockPosScanAudio);
let posScannerSessionId=localStorage.getItem('savro_pos_scanner_session')||null,posScannerPairingCode=null,posScannerDeviceLimit=5,posScannerPollTimer=null,posScannerHeartbeatTimer=null,posScannerDeviceTimer=null,posScannerBusy=false;
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(n)||0);
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
function toast(msg,error=false){const t=$('#toast');t.textContent=msg;t.style.background=error?'#c33f56':'#101828';t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800)}
async function api(url,options={}){const token=state.token||localStorage.getItem('ledgerly_token');const headers={'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})};const r=await fetch(url,{...options,headers});let d={};try{d=await r.json()}catch{}if(r.status===401){localStorage.removeItem('ledgerly_token');state.token=null;throw new Error(d.message||'Please sign in')}if(!r.ok)throw new Error(d.message||'Something went wrong');return d}
function stopPosCamera(){if(posCameraFrame)cancelAnimationFrame(posCameraFrame);posCameraFrame=0;if(posCameraStream){posCameraStream.getTracks().forEach(track=>track.stop());posCameraStream=null}}
function openModal(html){if(posCameraStream)stopPosCamera();$('#modalContent').innerHTML=html;$('#modal').classList.remove('hidden')}
function closeModal(){$('#modal').classList.add('hidden');stopPosCamera()}
function setAuth(mode){$$('.auth-tab').forEach(b=>b.classList.toggle('active',b.dataset.auth===mode));$('#loginForm').classList.toggle('hidden',mode!=='login');$('#registerForm').classList.toggle('hidden',mode!=='register')}
function showAuthForms(mode='register'){ $('#signupPlanChooser').classList.add('hidden');$('#authFormsArea').classList.remove('hidden');setAuth(mode);$('#selectedPlanSummary').classList.toggle('hidden',mode!=='register');$('#changePlanBtn').classList.toggle('hidden',mode!=='register');if(mode==='register'){const selected=state.selectedPlan==='trial'?{name:'30-day free trial',price:0,period:'trial'}:state.signupPlans?.find(p=>p._id===state.selectedPlan);const cycle=selected?.period==='yearly'?'year':'month';$('#selectedPlanSummary').textContent=selected?(state.selectedPlan==='trial'?'Selected: 30-day free trial — no payment method required.':`Selected: ${selected.name} — ${money(selected.price)} / ${cycle}. You'll complete secure payment checkout after creating your account.`):'Choose your plan.'}}
async function loadSignupPlans(){const holder=$('#signupPlanCards');if(!holder)return;try{const plans=await fetch('/api/plans').then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.message||'Could not load plans');return d});state.signupPlans=plans;const monthly=plans.filter(p=>(p.period||'monthly')==='monthly');const yearly=plans.filter(p=>p.period==='yearly'&&['business','pro'].includes(String(p.name||'').toLowerCase()));const card=p=>`<button class="signup-plan-option" type="button" data-signup-plan="${esc(p._id)}"><span class="signup-plan-top"><b>${esc(p.name)}</b><strong>${money(p.price)}<span class="signup-plan-cycle"> / ${p.period==='yearly'?'year':'month'}</span></strong></span><small>${(Array.isArray(p.features)?p.features:[]).map(esc).join(' · ')}</small></button>`;holder.innerHTML=`<button class="signup-plan-option" type="button" data-signup-plan="trial"><span class="signup-plan-top"><b>30-day free trial</b><strong>₹0</strong></span><small>Full access for 30 days · No payment method required</small><span class="trial-label">BEST WAY TO TRY SAVRO</span></button>`+monthly.map(card).join('')+`<div id="annualPlanSection" class="annual-plan-section hidden"><div class="annual-plan-heading"><b>Yearly subscriptions</b><small>Annual plans are billed yearly. Automatic renewal depends on the payment method and mandate authorised at checkout.</small></div>${yearly.map(card).join('')||'<p class="annual-plan-empty">Yearly plans are not available yet.</p>'}</div>`;const more=$('#seeMorePlansBtn');more.classList.toggle('hidden',yearly.length===0);more.setAttribute('aria-expanded','false');more.innerHTML='See More Plans <span aria-hidden="true">↓</span>';more.onclick=()=>{const section=$('#annualPlanSection'),open=section.classList.toggle('hidden')===false;more.setAttribute('aria-expanded',String(open));more.innerHTML=open?'Show Fewer Plans <span aria-hidden="true">↑</span>':'See More Plans <span aria-hidden="true">↓</span>'};holder.querySelectorAll('[data-signup-plan]').forEach(b=>b.onclick=()=>{state.selectedPlan=b.dataset.signupPlan;showAuthForms('register')})}catch(e){holder.innerHTML=`<div class="empty">${esc(e.message)}. Please refresh to try again.</div>`}}
$('#existingAccountBtn').onclick=()=>showAuthForms('login');$('#changePlanBtn').onclick=()=>{$('#authFormsArea').classList.add('hidden');$('#signupPlanChooser').classList.remove('hidden')};$$('.auth-tab').forEach(b=>b.onclick=()=>setAuth(b.dataset.auth));$$('[data-close-modal]').forEach(b=>b.onclick=closeModal);
$('#loginForm').onsubmit=async e=>{e.preventDefault();try{const d=await api('/api/auth/login',{method:'POST',body:JSON.stringify({email:$('#loginEmail').value.trim(),password:$('#loginPassword').value})});state.token=d.token;localStorage.setItem('ledgerly_token',d.token);state.user=d.user;showApp()}catch(err){toast(err.message||'Could not sign in',true)}};
$('#registerForm').onsubmit=async e=>{e.preventDefault();try{const d=await api('/api/auth/register',{method:'POST',body:JSON.stringify({name:$('#regName').value.trim(),businessName:$('#regBusiness').value.trim(),email:$('#regEmail').value.trim(),password:$('#regPassword').value,selectedPlan:state.selectedPlan})});state.token=d.token;localStorage.setItem('ledgerly_token',d.token);state.user=d.user;showApp();toast('Workspace created 🎉')}catch(err){toast(err.message||'Could not create account',true)}};
let forgotResetToken='';
function showForgotStage(stage){$('#loginForm').classList.add('hidden');$('#registerForm').classList.add('hidden');$('#forgotPasswordPanel').classList.remove('hidden');$('#forgotEmailForm').classList.toggle('hidden',stage!=='email');$('#forgotOtpForm').classList.toggle('hidden',stage!=='otp');$('#forgotNewPasswordForm').classList.toggle('hidden',stage!=='password');$('#forgotStatus').textContent='';$('#authFormsArea .auth-tabs').classList.add('hidden');$('#selectedPlanSummary').classList.add('hidden');$('#changePlanBtn').classList.add('hidden');if(stage==='email'){$('#forgotHeading').textContent='Reset your password';$('#forgotDescription').textContent="Enter your Savro email address and we'll send a six-digit verification code.";$('#forgotEmail').value=$('#loginEmail').value.trim();}else if(stage==='otp'){$('#forgotHeading').textContent='Check your email';$('#forgotDescription').textContent='Enter the six-digit code sent to your email. The code expires in 10 minutes.';$('#forgotOtp').focus()}else{$('#forgotHeading').textContent='Create a new password';$('#forgotDescription').textContent='Choose a strong password you have not used for this account.';$('#forgotNewPassword').focus()}}
function exitForgot(){forgotResetToken='';$('#forgotPasswordPanel').classList.add('hidden');$('#authFormsArea .auth-tabs').classList.remove('hidden');$('#loginForm').classList.remove('hidden');$('#registerForm').classList.add('hidden');$('#selectedPlanSummary').classList.remove('hidden');$('#changePlanBtn').classList.add('hidden');setAuth('login')}
$('#forgotPasswordLink').onclick=()=>showForgotStage('email');$('#forgotBackToLogin').onclick=exitForgot;
$('#forgotEmailForm').onsubmit=async e=>{e.preventDefault();const email=$('#forgotEmail').value.trim().toLowerCase();try{const d=await api('/api/auth/forgot-password/request',{method:'POST',body:JSON.stringify({email})});$('#forgotStatus').textContent=d.message||'If an account exists for that email, a code has been sent.';showForgotStage('otp');$('#forgotStatus').textContent=d.message||'If an account exists for that email, a code has been sent.';}catch(err){$('#forgotStatus').textContent=err.message||'Could not send the code.';}};
$('#resendForgotOtp').onclick=()=>$('#forgotEmailForm').requestSubmit();
$('#forgotOtpForm').onsubmit=async e=>{e.preventDefault();try{const d=await api('/api/auth/forgot-password/verify',{method:'POST',body:JSON.stringify({email:$('#forgotEmail').value.trim().toLowerCase(),otp:$('#forgotOtp').value.trim()})});forgotResetToken=d.resetToken;showForgotStage('password');$('#forgotStatus').textContent='Code verified. Choose your new password.';}catch(err){$('#forgotStatus').textContent=err.message||'Could not verify the code.';}};
$('#forgotNewPasswordForm').onsubmit=async e=>{e.preventDefault();const newPassword=$('#forgotNewPassword').value,confirm=$('#forgotConfirmPassword').value;if(newPassword!==confirm){$('#forgotStatus').textContent='The passwords do not match.';return}try{const d=await api('/api/auth/forgot-password/reset',{method:'POST',body:JSON.stringify({email:$('#forgotEmail').value.trim().toLowerCase(),resetToken:forgotResetToken,newPassword})});forgotResetToken='';$('#loginEmail').value=$('#forgotEmail').value.trim().toLowerCase();$('#loginPassword').value='';exitForgot();toast(d.message||'Password reset successfully. Sign in with your new password.');}catch(err){$('#forgotStatus').textContent=err.message||'Could not reset the password.';}};
async function logout(){
  openModal(`
    <div class="signout-confirm">
      <div class="signout-icon" aria-hidden="true"><span>↪</span></div>
      <div class="signout-eyebrow">ACCOUNT SECURITY</div>
      <h3>Sign out of Savro?</h3>
      <p>You’ll be signed out of your account on this device. You can sign back in anytime.</p>
      <div class="signout-actions">
        <button type="button" class="signout-cancel" id="cancelSignOut">Stay signed in</button>
        <button type="button" class="signout-confirm-btn" id="confirmSignOut"><span>Sign out</span><span aria-hidden="true">→</span></button>
      </div>
    </div>`);
  const cancelButton = $('#cancelSignOut');
  const confirmButton = $('#confirmSignOut');
  if (cancelButton) cancelButton.onclick = closeModal;
  if (confirmButton) confirmButton.onclick = () => {
    closeModal();
    state.token = null;
    state.user = null;
    localStorage.removeItem('ledgerly_token');
    $('#appView').classList.add('hidden');
    $('#authView').classList.remove('hidden');
    toast('You have signed out');
  };
}
$('#logoutBtn').onclick=logout;$('#mobileMenu').onclick=()=>$('.sidebar').classList.toggle('open');

/* Mobile: close the sidebar when tapping outside it */
document.addEventListener('click', function(event) {
  if (window.innerWidth > 780) return;

  const sidebar = document.querySelector('.sidebar');
  const menuButton = document.querySelector('#mobileMenu');

  if (!sidebar || !sidebar.classList.contains('open')) return;

  if (
    !sidebar.contains(event.target) &&
    !menuButton.contains(event.target)
  ) {
    sidebar.classList.remove('open');
  }
});

const refreshBtn = $('#refreshBtn');

if (refreshBtn) {
  refreshBtn.onclick = async () => {
    if (refreshBtn.disabled) return;

    refreshBtn.disabled = true;
    refreshBtn.style.opacity = '0.6';

    try {
      await render();

      const errorPanel = $('#page .panel.empty');

      if (errorPanel) {
        toast(errorPanel.textContent || 'Could not refresh data', true);
      } else {
        toast('Data refreshed successfully');
      }
    } catch (err) {
      toast(err.message || 'Could not refresh data', true);
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.style.opacity = '';
    }
  };
}

$$('.nav-item').forEach(b=>b.onclick=()=>{state.page=b.dataset.page;$$('.nav-item').forEach(x=>x.classList.toggle('active',x===b));$('.sidebar').classList.remove('open');render()});
function setAvatarLogo(logoUrl){const avatar=$('#avatar');if(!avatar)return;if(logoUrl&&/^data:image\/(png|jpeg|webp|gif);base64,/i.test(logoUrl)){avatar.innerHTML=`<img src="${logoUrl}" alt="Business logo">`;avatar.classList.add('has-logo')}else{avatar.textContent=(state.user?.name||'A')[0].toUpperCase();avatar.classList.remove('has-logo')}}
async function loadAvatarLogo(){try{const d=await api('/api/settings');setAvatarLogo(d.settings?.businessProfile?.logoUrl||'')}catch{setAvatarLogo('')}}

let notificationItems=[];
function notificationReadKey(){return `savro_notifications_read_${state.user?.uid||state.user?._id||'account'}`}
function getReadNotifications(){try{return new Set(JSON.parse(localStorage.getItem(notificationReadKey())||'[]'))}catch{return new Set()}}
function saveReadNotifications(read){try{localStorage.setItem(notificationReadKey(),JSON.stringify([...read].slice(-300)))}catch{}}
function buildNotifications(products,invoices,settings){
  const items=[],now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const iv=settings?.settings?.inventoryPreferences||{};
  if(iv.lowStockAlerts!==false){
    (Array.isArray(products)?products:[]).forEach(p=>{
      const stock=Number(p.stock)||0,threshold=Number(p.lowStockAt??iv.lowStockAt??5);
      if(stock<=threshold)items.push({id:`stock:${p._id}`,type:'stock',icon:'package',title:`${p.name||'Product'} is running low`,message:`${stock} item${stock===1?'':'s'} remaining · Restock threshold ${threshold}`,target:'inventory',level:stock===0?'urgent':'warning'});
    });
  }
  const terms=Math.max(0,Math.min(365,Number(settings?.settings?.invoicePreferences?.paymentTermsDays??14)));
  (Array.isArray(invoices)?invoices:[]).forEach(inv=>{
    const status=String(inv.status||'').toLowerCase();
    if(['paid','cancelled','draft'].includes(status))return;
    const issued=inv.date?new Date(inv.date):null;
    if(!issued||!Number.isFinite(issued.getTime()))return;
    const due=new Date(issued.getFullYear(),issued.getMonth(),issued.getDate()+terms);
    const days=Math.floor((due.getTime()-today.getTime())/86400000);
    if(days<0)items.push({id:`invoice-overdue:${inv._id}`,type:'invoice',icon:'file-text',title:`${inv.number||'Invoice'} is overdue`,message:`${inv.customer?.name||'Customer'} · ${money(inv.total)} · ${Math.abs(days)} day${Math.abs(days)===1?'':'s'} overdue`,target:'sales',level:'urgent'});
    else if(days<=3)items.push({id:`invoice-due:${inv._id}`,type:'invoice',icon:'calendar-clock',title:`${inv.number||'Invoice'} payment is due soon`,message:`${inv.customer?.name||'Customer'} · ${money(inv.total)} · ${days===0?'Due today':`Due in ${days} day${days===1?'':'s'}`}`,target:'sales',level:'warning'});
  });
  if(state.user?.subscriptionStatus==='trial'&&state.user?.trialEndsAt){
    const end=new Date(state.user.trialEndsAt),days=Math.ceil((end.getTime()-now.getTime())/86400000);
    if(Number.isFinite(end.getTime())&&days>=0&&days<=7)items.push({id:`trial:${state.user.trialEndsAt}`,type:'trial',icon:'clock',title:days===0?'Your free trial ends today':`Your free trial ends in ${days} day${days===1?'':'s'}`,message:'Review your plan to keep using all SAVRO features.',target:'subscriptions',level:'warning'});
    else if(Number.isFinite(end.getTime())&&days<0)items.push({id:`trial-expired:${state.user.trialEndsAt}`,type:'trial',icon:'clock',title:'Your free trial has expired',message:'Choose a subscription plan to restore editing access.',target:'subscriptions',level:'urgent'});
  }
  // Paid-plan expiry reminders use the expiry date saved by the Razorpay subscription webhook.
  if(state.user?.subscriptionStatus!=='trial'&&state.user?.subscriptionEndsAt){
    const end=new Date(state.user.subscriptionEndsAt),days=Math.ceil((end.getTime()-now.getTime())/86400000);
    const plan=state.user.subscriptionPlan||'Your subscription';
    if(Number.isFinite(end.getTime())){
      if(days<0)items.push({id:`subscription-expired:${state.user.subscriptionEndsAt}`,type:'subscription',icon:'calendar-clock',title:'Your subscription has expired',message:`Your ${plan} plan has ended. Renew your plan to continue using SAVRO.`,target:'subscriptions',level:'urgent'});
      else if(days===0)items.push({id:`subscription:${state.user.subscriptionEndsAt}:0`,type:'subscription',icon:'calendar-clock',title:'Your subscription expires today',message:`Your ${plan} plan reaches its end date today. Renew to avoid interruption.`,target:'subscriptions',level:'urgent'});
      else if([1,3,7].includes(days))items.push({id:`subscription:${state.user.subscriptionEndsAt}:${days}`,type:'subscription',icon:'calendar-clock',title:`Your subscription expires in ${days} day${days===1?'':'s'}`,message:`Your ${plan} plan is nearing its end. Renew to keep using SAVRO.`,target:'subscriptions',level:'warning'});
    }
  }
  return items.sort((a,b)=>({urgent:0,warning:1,info:2}[a.level]-({urgent:0,warning:1,info:2}[b.level])));
}
function notificationIcon(type){
  const paths={stock:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M7 7V4h10v3M3 12h18"/>',invoice:'<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v5h5M10 13h5M10 17h5"/>',trial:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',subscription:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h7"/>'};
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[type]||paths.trial}</svg>`;
}
function renderNotificationPanel(){
  const list=$('#notificationList'),count=$('#notificationCount'),summary=$('#notificationSummary');
  if(!list||!count||!summary)return;
  const read=getReadNotifications(),unread=notificationItems.filter(n=>!read.has(n.id)).length;
  count.textContent=unread>99?'99+':String(unread);count.classList.toggle('hidden',unread===0);
  summary.textContent=notificationItems.length?`${unread} unread · ${notificationItems.length} total`:'You’re all caught up';
  $('#markAllNotificationsRead').disabled=unread===0;
  if(!notificationItems.length){list.innerHTML='<div class="notification-empty"><span>✓</span><b>You’re all caught up</b><small>New stock and payment reminders will appear here.</small></div>';return}
  list.innerHTML=notificationItems.map(n=>`<button type="button" class="notification-item ${read.has(n.id)?'is-read':'is-unread'} ${n.level==='urgent'?'is-urgent':''}" data-notification-id="${esc(n.id)}" data-notification-target="${esc(n.target)}"><span class="notification-item-icon ${n.type}">${notificationIcon(n.type)}</span><span class="notification-item-copy"><b>${esc(n.title)}</b><small>${esc(n.message)}</small></span><span class="notification-unread-dot" aria-label="${read.has(n.id)?'Read':'Unread'}"></span></button>`).join('');
}
async function refreshNotifications(){
  if(!state.user||!$('#notificationList'))return;
  const list=$('#notificationList');list.innerHTML='<div class="notification-empty">Checking your reminders…</div>';
  try{
    const [products,invoices,settings]=await Promise.all([api('/api/products'),api('/api/invoices'),api('/api/settings')]);
    notificationItems=buildNotifications(products,invoices,settings);renderNotificationPanel();
  }catch(err){list.innerHTML=`<div class="notification-empty">Couldn’t load notifications.<small>${esc(err.message||'Please try again.')}</small></div>`}
}
function setupNotifications(){
  const wrap=$('#notificationWrap'),button=$('#notificationBtn'),panel=$('#notificationPanel');
  if(!wrap||!button||button.dataset.ready)return;
  button.dataset.ready='1';
  button.addEventListener('click',async()=>{
    const opening=panel.classList.contains('hidden');
    panel.classList.toggle('hidden',!opening);button.setAttribute('aria-expanded',String(opening));
    if(opening)await refreshNotifications();
  });
  $('#markAllNotificationsRead').addEventListener('click',()=>{
    const read=getReadNotifications();notificationItems.forEach(n=>read.add(n.id));saveReadNotifications(read);renderNotificationPanel();
  });
  $('#notificationList').addEventListener('click',event=>{
    const item=event.target.closest('[data-notification-id]');if(!item)return;
    const id=item.dataset.notificationId,target=item.dataset.notificationTarget,read=getReadNotifications();
    read.add(id);saveReadNotifications(read);renderNotificationPanel();
    panel.classList.add('hidden');button.setAttribute('aria-expanded','false');
    if(target){state.page=target;$$('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.page===target));render()}
  });
  document.addEventListener('click',event=>{
    if(!wrap.contains(event.target)){panel.classList.add('hidden');button.setAttribute('aria-expanded','false')}
  });
}
function showApp(){
 state.posCart=[];setupNotifications();refreshNotifications();
 $('#authView').classList.add('hidden');$('#appView').classList.remove('hidden');
 $('#businessName').textContent=state.user.businessName||'My Business';
 $('#userName').textContent=state.user.name;setAvatarLogo('');loadAvatarLogo();
 $('#userPlan').textContent=state.user.subscriptionPlan?`${state.user.subscriptionPlan} plan`:state.user.subscriptionStatus==='trial'?'Free trial':'No plan';
 const trialNotice=$('#trialNotice');
 if(trialNotice){
  const status=String(state.user.subscriptionStatus||'').toLowerCase();
  let message='';
  let bad=false;
  if(state.user.trialExpired){
   message='Your 30-day free trial has ended. Your existing records are safe and available in read-only mode. Choose a paid plan to resume editing.';bad=true;
  }else if(state.user.subscriptionExpired){
   message='Your paid subscription has expired. Your existing records are safe and available in read-only mode. Renew your plan to restore editing.';bad=true;
  }else if(status==='past_due'){
   message='Razorpay reported a failed recurring payment. Your workspace is read-only while the payment needs attention. Check Razorpay’s payment notification for recovery steps, or contact SAVRO support.';bad=true;
  }else if(status==='pending_payment'){
   message=`${state.user.subscriptionPlan||'Paid plan'} selected. Your payment is awaiting confirmation. Your workspace remains read-only until the subscription is activated.`;bad=true;
  }else if(status==='cancelled'&&state.user.subscriptionEndsAt){
   message=`Your subscription is set to end on ${new Date(state.user.subscriptionEndsAt).toLocaleDateString()}. You can continue using your paid features until then.`;
  }else if(status==='trial'&&state.user.trialEndsAt){
   message=`Free trial: ${state.user.trialDaysRemaining} day(s) remaining. No payment method is required during your trial.`;
  }
  trialNotice.textContent=message;
  trialNotice.classList.toggle('hidden',!message);
  trialNotice.classList.toggle('bad',bad);
 }
 $$('.admin-only').forEach(x=>x.classList.toggle('hidden',state.user.role!=='admin'));
 render();
}
async function boot(){try{if(!state.token)throw new Error('Sign in');const d=await api('/api/auth/me');state.user=d.user;showApp()}catch{$('#appView').classList.add('hidden');$('#authView').classList.remove('hidden')}}
function layoutHead(kicker,title,desc,actions=''){return `<div class="page-head"><div><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${desc}</p></div><div class="page-actions">${actions}</div></div>`}
async function render(){const page=$('#page');$('#pageTitle').textContent={dashboard:'Overview',sales:'Invoices',pos:'POS Billing',transactions:'Transactions',history:'History',inventory:'Inventory Manager',items:'Items',reports:'Revenue & Reports',accounting:'Accounting',settings:'Settings',subscriptions:'Plans & Billing',admin:'Admin panel'}[state.page]||'Overview';page.innerHTML='<div class="empty">Loading your workspace…</div>';try{if(state.page==='dashboard')return await renderDashboard();if(state.page==='sales')return await renderSales();if(state.page==='pos')return await renderPos();if(state.page==='transactions')return await renderTransactions();if(state.page==='history')return await renderHistory();if(state.page==='inventory')return await renderInventory();if(state.page==='items')return await renderItems();if(state.page==='reports')return await renderReports();if(state.page==='accounting')return await renderAccounting();if(state.page==='settings')return await renderSettings();if(state.page==='subscriptions')return await renderSubscriptions();if(state.page==='admin')return await renderAdmin()}catch(e){page.innerHTML=`<div class="panel empty">${esc(e.message)}</div>`}}
async function renderDashboard(){const d=await api('/api/dashboard');state.data.dashboard=d;const cashflow=Array.isArray(d.cashflow)?d.cashflow:[];const maxCashflow=Math.max(1,...cashflow.flatMap(m=>[Number(m.income)||0,Number(m.expenses)||0]));$('#page').innerHTML=layoutHead('OVERVIEW','Good evening, '+esc(state.user.name.split(' ')[0])+' 👋','A clean view of the numbers that matter most.',`<button class="primary-btn" onclick="openTransaction('income')">+ Add income</button><button class="secondary-btn" onclick="openTransaction('expense')">+ Expense</button>`)+`<div class="stats"><div class="stat"><small>MONTHLY INCOME</small><b>${money(d.metrics.income)}</b><span class="up">↗ Collected this month</span></div><div class="stat"><small>MONTHLY EXPENSES</small><b>${money(d.metrics.expenses)}</b><span class="up">↘ Tracked spending</span></div><div class="stat"><small>NET PROFIT</small><b>${money(d.metrics.profit)}</b><span class="up">${d.metrics.profit>=0?'Healthy margin':'Needs attention'}</span></div><div class="stat"><small>LOW STOCK</small><b>${d.metrics.lowStock}</b><span class="up">Items need restocking</span></div></div><div class="dash-grid"><section class="panel"><div class="panel-head"><div><span class="eyebrow">CASHFLOW</span><h3>Income vs expenses</h3><p>Your recent activity at a glance</p></div><span class="badge gray">Live</span></div><div class="chart-scroll" aria-label="Scrollable monthly cashflow chart"><div class="chart-inner"><div class="chart">${cashflow.map(m=>{const income=Number(m.income)||0,expenses=Number(m.expenses)||0;const incomeHeight=income?Math.max(3,income/maxCashflow*100):0;const expenseHeight=expenses?Math.max(3,expenses/maxCashflow*100):0;return `<div class="bar-col" title="${esc(m.label+' '+m.year)} — Income: ${esc(money(income))}; Expenses: ${esc(money(expenses))}"><i class="bar-income" style="height:${incomeHeight}%" title="Income: ${esc(money(income))}"></i><i class="bar-expense" style="height:${expenseHeight}%" title="Expenses: ${esc(money(expenses))}"></i></div>`}).join('')}</div><div class="chart-labels">${cashflow.map(m=>`<span title="${esc(m.label+' '+m.year)}">${esc(m.label)}</span>`).join('')}</div></div></div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">HEALTH</span><h3>Business snapshot</h3><p>Where your money is going</p></div></div><div class="metric-list"><div class="metric-row"><div><i class="metric-dot green"></i><span>Income collected</span></div><b>${money(d.metrics.income)}</b></div><div class="metric-row"><div><i class="metric-dot red"></i><span>Expenses paid</span></div><b>${money(d.metrics.expenses)}</b></div><div class="metric-row"><div><i class="metric-dot green"></i><span>Net profit</span></div><b>${money(d.metrics.profit)}</b></div><div class="metric-row"><div><i class="metric-dot red"></i><span>Invoices created</span></div><b>${d.metrics.invoiceCount}</b></div></div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">RECENT</span><h3>Latest transactions</h3></div><button class="action-link" onclick="go('transactions')">View all →</button></div><div class="recent-list">${d.transactions.length?d.transactions.slice(0,5).map(t=>`<div class="recent"><div><b>${esc(t.description)}</b><small>${esc(t.category||'Other')} · ${new Date(t.date).toLocaleDateString('en-IN')}</small></div><strong class="${t.type}">${t.type==='income'?'+':'-'}${money(t.amount)}</strong></div>`).join(''):'<div class="empty">No transactions yet.</div>'}</div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">INVENTORY</span><h3>Low stock alerts</h3></div><button class="action-link" onclick="go('inventory')">Inventory →</button></div><div class="recent-list">${d.lowStockProducts.length?d.lowStockProducts.map(p=>`<div class="recent"><div><b>${esc(p.name)}</b><small>${esc(p.sku||'No SKU')}</small></div><span class="badge ${p.stock===0?'red':'amber'}">${p.stock} left</span></div>`).join(''):'<div class="empty">All stocked up ✨</div>'}</div></section></div>`}
function go(page){state.page=page;$$('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.page===page));render()}
window.go=go;
window.openTransaction=type=>{openModal(`<h3>Add ${type==='income'?'income':'expense'}</h3><p>Keep your books up to date in a few seconds.</p><form id="txForm" class="form-grid"><label>Description<input name="description" placeholder="${type==='income'?'Customer payment':'Office rent'}" required></label><label>Amount<input name="amount" type="number" min="0" step="0.01" required></label><label>Category<select name="category">${(type==='income'?['Sales','Services','Other']:['Rent','Salary','Utilities','Inventory','Marketing','Other']).map(x=>`<option>${x}</option>`).join('')}</select></label><label>Date<input name="date" type="date" value="${new Date().toISOString().slice(0,10)}"></label><label>Party / customer<input name="partyName" placeholder="Optional"></label><label>Status<select name="paymentStatus"><option value="paid">Paid</option><option value="pending">Pending</option></select></label><label style="grid-column:1/-1">Notes<textarea name="notes" placeholder="Optional note"></textarea></label><button class="primary-btn" style="grid-column:1/-1">Save ${type}</button></form>`);$('#txForm').onsubmit=async e=>{e.preventDefault();const o=Object.fromEntries(new FormData(e.target));try{await api('/api/transactions',{method:'POST',body:JSON.stringify({...o,type,amount:Number(o.amount)})});closeModal();toast('Saved successfully');render()}catch(err){toast(err.message,true)}}}
async function renderHistory(){
 const [tx,invoices,movements]=await Promise.all([api('/api/transactions'),api('/api/invoices'),api('/api/stock-movements')]);
 const safeArray=value=>Array.isArray(value)?value:[];
 const transactions=safeArray(tx),invoiceRows=safeArray(invoices),stockRows=safeArray(movements);
 const dateOf=value=>{if(!value)return null;const d=new Date(value);return Number.isNaN(d.getTime())?null:d};
 const yearOf=value=>{const d=dateOf(value);return d?d.getFullYear():null};
 const monthOf=value=>{const d=dateOf(value);return d?d.getMonth():null};
 const years=[...new Set([new Date().getFullYear(),...transactions.map(x=>yearOf(x.date||x.createdAt)),...invoiceRows.map(x=>yearOf(x.date||x.createdAt)),...stockRows.map(x=>yearOf(x.date||x.createdAt))].filter(Number.isInteger))].sort((a,b)=>b-a);
 const initialYear=years[0]||new Date().getFullYear();
 let selectedMonth=initialYear===new Date().getFullYear()?new Date().getMonth():null;
 const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const makeActivity=()=>[
  ...transactions.map(x=>({date:x.date||x.createdAt,kind:'Transaction',type:x.type==='income'?'Income':'Expense',title:x.description||'Transaction',detail:[x.category||'Other',x.partyName||''].filter(Boolean).join(' · '),status:x.paymentStatus||'paid',amount:Number(x.amount)||0,sign:x.type==='income'?'+':'−',tone:x.type==='income'?'income':'expense'})),
  ...invoiceRows.map(x=>({date:x.date||x.createdAt,kind:'Invoice',type:'Invoice',title:x.number||'Invoice',detail:x.customer?.name||'Customer not specified',status:x.status||'draft',amount:Number(x.total)||0,sign:'',tone:'',note:'Invoice total; not included in collected income'})),
  ...stockRows.map(x=>({date:x.date||x.createdAt,kind:'Stock',type:x.type==='stock_in'?'Stock in':'Stock adjustment',title:x.productName||'Inventory item',detail:x.reason||'Stock movement',status:'Recorded',amount:null,quantity:Number(x.change)||0,sign:Number(x.change)>0?'+':'',tone:Number(x.change)>=0?'income':'expense'}))
 ];
 const all=makeActivity();
 const paid=x=>String(x.paymentStatus||'paid').toLowerCase()==='paid';
 const moneyValue=value=>money(value);
 const renderRows=items=>items.map(x=>`<tr data-history-search="${esc((x.title+' '+x.detail+' '+x.kind+' '+x.type+' '+x.status).toLowerCase())}"><td>${dateOf(x.date)?dateOf(x.date).toLocaleDateString('en-IN'):'—'}</td><td><b>${esc(x.title)}</b><small>${esc(x.detail)}</small></td><td>${esc(x.type)}</td><td><span class="badge ${String(x.status).toLowerCase()==='paid'?'green':String(x.status).toLowerCase()==='pending'?'amber':'gray'}">${esc(x.status)}</span></td><td class="${x.tone}">${x.amount!==null&&x.amount!==undefined?`${x.sign}${moneyValue(x.amount)}`:`Units ${x.sign}${x.quantity}`}</td></tr>`).join('')||'<tr><td colspan="5"><div class="empty">No activity found for this selection.</div></td></tr>';
 $('#page').innerHTML=layoutHead('BUSINESS RECORD','History','A chronological view of your recorded transactions, invoices and stock movements.',`<button class="secondary-btn" onclick="go('transactions')">View transactions</button>`)+
 `<section class="panel history-summary"><div class="history-summary-head"><div><span class="eyebrow">ANNUAL FINANCIAL SUMMARY</span><h3>Income and expenses for <span id="historyYearLabel">${initialYear}</span></h3><p>Based on transactions recorded as paid in the selected calendar year.</p></div><label class="history-year">Year<select id="historyYear">${years.map(y=>`<option value="${y}" ${y===initialYear?'selected':''}>${y}</option>`).join('')}</select></label></div><div class="stats"><div class="stat"><small>ANNUAL INCOME</small><b class="income" id="historyIncome">₹0</b><span class="up">Paid income received</span></div><div class="stat"><small>ANNUAL EXPENSES</small><b class="expense" id="historyExpenses">₹0</b><span class="up">Paid expenses recorded</span></div><div class="stat"><small>ANNUAL NET</small><b id="historyNet">₹0</b><span class="up">Income minus expenses</span></div><div class="stat"><small>ACTIVITY RECORDS</small><b id="historyCount">0</b><span class="up">For selected period</span></div></div></section>
 <section class="panel table-panel history-table-panel"><div class="toolbar history-toolbar"><input id="historySearch" class="table-search" placeholder="Search history..."><select id="historyType"><option value="all">All activity</option><option value="Transaction">Transactions</option><option value="Invoice">Invoices</option><option value="Stock">Stock movements</option></select><span class="badge gray" id="historyRecordCount">0 records</span></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Details</th><th>Activity</th><th>Status</th><th>Amount / Change</th></tr></thead><tbody id="historyBody"></tbody></table></div></section>
 <section class="panel history-monthly-panel"><div class="history-monthly-head"><div><span class="eyebrow">MONTH-BY-MONTH INCOME</span><h3><span id="historyMonthlyYear">${initialYear}</span> Yearly Summary</h3><p>Choose a month to filter the history records above. Select it again to show the full year.</p></div><span class="history-total-income" id="historyTotalIncome">Total Income (${initialYear}): ₹0</span></div><div class="history-month-grid" id="historyMonthGrid"></div></section>
 <p class="settings-hint history-note">Annual and monthly income includes only income transactions marked Paid. Invoice totals are shown in the activity list but are not added again, to avoid double-counting. This page displays existing transaction, invoice and stock-movement records; it is not yet a complete audit log of every edit or setting change.</p>`;
 const update=()=>{
  const year=Number($('#historyYear').value),q=$('#historySearch').value.trim().toLowerCase(),kind=$('#historyType').value;
  const ytx=transactions.filter(x=>yearOf(x.date||x.createdAt)===year);
  const income=ytx.filter(x=>x.type==='income'&&paid(x)).reduce((n,x)=>n+(Number(x.amount)||0),0);
  const expenses=ytx.filter(x=>x.type==='expense'&&paid(x)).reduce((n,x)=>n+(Number(x.amount)||0),0);
  const items=all.filter(x=>yearOf(x.date)===year).sort((a,b)=>(dateOf(b.date)?.getTime()||0)-(dateOf(a.date)?.getTime()||0));
  const periodItems=selectedMonth===null?items:items.filter(x=>monthOf(x.date)===selectedMonth);
  const filtered=periodItems.filter(x=>(kind==='all'||x.kind===kind)&&(!q||(x.title+' '+x.detail+' '+x.kind+' '+x.type+' '+x.status).toLowerCase().includes(q)));
  const monthlyIncome=monthNames.map((_,month)=>ytx.filter(x=>x.type==='income'&&paid(x)&&monthOf(x.date||x.createdAt)===month).reduce((n,x)=>n+(Number(x.amount)||0),0));
  $('#historyYearLabel').textContent=year;$('#historyMonthlyYear').textContent=year;
  $('#historyIncome').textContent=money(income);$('#historyExpenses').textContent=money(expenses);$('#historyNet').textContent=money(income-expenses);
  $('#historyCount').textContent=periodItems.length;$('#historyRecordCount').textContent=`${filtered.length} records`;
  $('#historyTotalIncome').textContent=`Total Income (${year}): ${money(income)}`;
  $('#historyBody').innerHTML=renderRows(filtered);
  $('#historyMonthGrid').innerHTML=monthNames.map((name,month)=>`<button type="button" class="history-month${selectedMonth===month?' active':''}" data-month="${month}" aria-pressed="${selectedMonth===month?'true':'false'}"><span>${name}</span><b>${money(monthlyIncome[month])}</b></button>`).join('');
  $('#historyMonthGrid').querySelectorAll('[data-month]').forEach(button=>button.addEventListener('click',()=>{const month=Number(button.dataset.month);selectedMonth=selectedMonth===month?null:month;update()}));
 };
 $('#historyYear').onchange=()=>{selectedMonth=null;update()};
 $('#historySearch').oninput=update;$('#historyType').onchange=update;
 update();
}
async function renderTransactions(){const tx=await api('/api/transactions');$('#page').innerHTML=layoutHead('BOOKKEEPING','Transactions','Every sale and expense, organized in one place.',`<button class="primary-btn" onclick="openTransaction('income')">+ Income</button><button class="secondary-btn" onclick="openTransaction('expense')">+ Expense</button>`)+`<section class="panel table-panel"><div class="toolbar"><input id="txSearch" class="table-search" placeholder="Search transactions..."><span class="badge gray">${tx.length} records</span></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Party</th><th>Status</th><th>Amount</th><th>Actions</th></tr></thead><tbody id="txBody">${tx.map(t=>`<tr data-search="${esc((t.description+' '+(t.partyName||'')+' '+t.category).toLowerCase())}"><td>${t.date?new Date(t.date).toLocaleDateString('en-IN'):'—'}</td><td><b>${esc(t.description)}</b></td><td>${esc(t.category||'Other')}</td><td>${esc(t.partyName||'—')}</td><td><span class="badge ${t.paymentStatus==='paid'?'green':'amber'}">${esc(t.paymentStatus)}</span></td><td class="${t.type}">${t.type==='income'?'+':'-'}${money(t.amount)}</td><td><button class="action-link" onclick="editTransaction('${t._id}')">Edit</button> <button class="action-link" onclick="deleteTx('${t._id}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="7"><div class="empty">No transactions yet.</div></td></tr>'}</tbody></table></div></section>`;$('#txSearch').oninput=e=>$$('#txBody tr').forEach(r=>r.style.display=r.dataset.search.includes(e.target.value.toLowerCase())?'':'')}
window.editTransaction=async id=>{try{const tx=await api('/api/transactions');const item=tx.find(x=>String(x._id)===String(id));if(!item){toast('Transaction not found',true);return}const dateValue=item.date?String(item.date).slice(0,10):new Date().toISOString().slice(0,10);const categories=item.type==='income'?['Sales','Services','Other']:['Rent','Salary','Utilities','Inventory','Marketing','Other'];if(item.category&&!categories.includes(item.category))categories.unshift(item.category);openModal(`<h3>Edit ${item.type==='income'?'income':'expense'}</h3><p>Update the transaction details.</p><form id="editTxForm" class="form-grid"><label>Description<input name="description" value="${esc(item.description||'')}" required></label><label>Amount<input name="amount" type="number" min="0" step="0.01" value="${Number(item.amount)||0}" required></label><label>Category<select name="category">${categories.map(x=>`<option value="${esc(x)}" ${x===(item.category||'Other')?'selected':''}>${esc(x)}</option>`).join('')}</select></label><label>Date<input name="date" type="date" value="${dateValue}" required></label><label>Party / customer<input name="partyName" value="${esc(item.partyName||'')}" placeholder="Optional"></label><label>Status<select name="paymentStatus"><option value="paid" ${item.paymentStatus==='paid'?'selected':''}>Paid</option><option value="pending" ${item.paymentStatus==='pending'?'selected':''}>Pending</option></select></label><label style="grid-column:1/-1">Notes<textarea name="notes" placeholder="Optional note">${esc(item.notes||'')}</textarea></label><button class="primary-btn" style="grid-column:1/-1">Save changes</button></form>`);$('#editTxForm').onsubmit=async e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.target));try{await api('/api/transactions/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({...values,amount:Number(values.amount)})});closeModal();toast('Transaction updated');await renderTransactions()}catch(err){toast(err.message||'Could not update transaction',true)}}}catch(err){toast(err.message||'Could not load transaction',true)}}
window.deleteTx=async id=>{if(!confirm('Delete this transaction?'))return;try{await api('/api/transactions/'+encodeURIComponent(id),{method:'DELETE'});toast('Transaction deleted');await renderTransactions()}catch(err){toast(err.message||'Could not delete transaction',true)}}
async function renderSales(){const invoices=await api('/api/invoices');$('#page').innerHTML=layoutHead('SALES','Invoices','Create polished invoices and keep payment status visible.',`<button class="primary-btn" onclick="openInvoice()">+ New invoice</button>`)+`<section class="panel table-panel"><div class="toolbar"><span class="badge gray">${invoices.length} invoices</span><span class="eyebrow">PRINTABLE • SHAREABLE</span></div><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${invoices.map(i=>`<tr><td><b>${esc(i.number)}</b></td><td>${esc(i.customer?.name||'—')}</td><td>${new Date(i.date).toLocaleDateString('en-IN')}</td><td>${money(i.total)}</td><td><span class="badge ${i.status==='paid'?'green':i.status==='cancelled'?'red':'amber'}">${esc(i.status)}</span></td><td><button class="action-link" onclick="printInvoice('${i._id}')">Print</button></td></tr>`).join('')||'<tr><td colspan="6"><div class="empty">Create your first invoice.</div></td></tr>'}</tbody></table></div></section>`}
window.openInvoice=async()=>{
 try{
  const [transactions,invoices]=await Promise.all([api('/api/transactions'),api('/api/invoices')]);
  const linked=new Set((Array.isArray(invoices)?invoices:[]).map(i=>String(i.transactionId||'')).filter(Boolean));
  const suggestions=(Array.isArray(transactions)?transactions:[]).filter(t=>t.type==='income'&&!linked.has(String(t._id)));
  if(!suggestions.length){
   openModal(`<h3>New invoice</h3><p>No uninvoiced income transactions were found.</p><div style="display:flex;gap:10px;justify-content:flex-end"><button type="button" class="secondary-btn" onclick="closeModal()">Cancel</button><button type="button" class="primary-btn" onclick="openManualInvoice()">Create manually</button></div>`);
   return;
  }
  const rows=suggestions.map(t=>`<label class="invoice-suggestion" style="display:flex;align-items:center;gap:12px;padding:13px;border:1px solid var(--line,#e5e7eb);border-radius:12px;margin:9px 0;cursor:pointer"><input type="checkbox" class="invoice-suggestion-check" value="${esc(t._id)}"><span style="flex:1;min-width:0"><b>${esc(t.partyName||'Customer not specified')}</b><small style="display:block;color:var(--muted,#667085);margin-top:3px">${esc(t.description||'Sales transaction')} · ${t.date?new Date(t.date).toLocaleDateString('en-IN'):'Date unavailable'} · ${esc(t.paymentStatus||'paid')}</small></span><b>${money(t.amount)}</b></label>`).join('');
  openModal(`<h3>Choose transactions</h3><p>Select the sales transactions you want to turn into separate invoices.</p><div style="max-height:55vh;overflow:auto">${rows}</div><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:16px;flex-wrap:wrap"><button type="button" class="secondary-btn" onclick="openManualInvoice()">Create manually</button><div style="display:flex;gap:8px"><button type="button" class="secondary-btn" onclick="closeModal()">Cancel</button><button type="button" class="primary-btn" id="createSelectedInvoices">Create selected invoices</button></div></div>`);
  $('#createSelectedInvoices').onclick=async()=>{
   const ids=[...document.querySelectorAll('.invoice-suggestion-check:checked')].map(x=>x.value);
   if(!ids.length){toast('Select at least one transaction.',true);return}
   const chosen=suggestions.filter(t=>ids.includes(String(t._id)));
   const button=$('#createSelectedInvoices');button.disabled=true;button.textContent='Creating…';
   let created=0,failed=[];
   for(const t of chosen){
    try{
     await api('/api/invoices',{method:'POST',body:JSON.stringify({
      transactionId:t._id,
      date:t.date||new Date().toISOString(),
      customer:{name:t.partyName||'Customer not specified',phone:'',email:'',gstin:''},
      items:[{name:t.description||'Sales transaction',qty:1,price:Number(t.amount)||0,tax:0}]
     })});
     created++;
    }catch(err){failed.push(`${t.partyName||t.description||'Transaction'}: ${err.message||'Could not create invoice'}`)}
   }
   closeModal();
   if(created)toast(`${created} invoice${created===1?'':'s'} created successfully`);
   if(failed.length)toast(failed.join(' | '),true);
   await renderSales();
  };
 }catch(err){toast(err.message||'Could not load invoice suggestions.',true)}
}
window.openManualInvoice=()=>{openModal(`<h3>New invoice</h3><p>Create a simple customer invoice. You can print it after saving.</p><form id="invoiceForm"><div class="form-grid"><label>Customer name<input name="customerName" required></label><label>Customer phone<input name="phone"></label><label>Customer email<input name="email" type="email"></label><label>GSTIN<input name="gstin"></label></div><div class="items" id="items"><div class="item-line"><input name="itemName" placeholder="Item / service" required><input name="qty" type="number" value="1" min="1"><input name="price" type="number" placeholder="Price" min="0"><input name="tax" type="number" placeholder="Tax %" value="0" min="0"><button type="button" class="danger-btn" onclick="this.parentElement.remove()">×</button></div></div><button type="button" class="secondary-btn" onclick="addInvoiceItem()">+ Add line</button><div style="display:flex;justify-content:flex-end;margin-top:20px"><button class="primary-btn">Save invoice</button></div></form>`);$('#invoiceForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const rows=[...document.querySelectorAll('#items .item-line')].map(r=>{const x=r.querySelectorAll('input');return{name:x[0].value,qty:Number(x[1].value),price:Number(x[2].value),tax:Number(x[3].value)}});try{await api('/api/invoices',{method:'POST',body:JSON.stringify({customer:{name:f.get('customerName'),phone:f.get('phone'),email:f.get('email'),gstin:f.get('gstin')},items:rows})});closeModal();toast('Invoice created');renderSales()}catch(err){toast(err.message,true)}}}
window.addInvoiceItem=()=>{const d=document.createElement('div');d.className='item-line';d.innerHTML='<input name="itemName" placeholder="Item / service" required><input name="qty" type="number" value="1" min="1"><input name="price" type="number" placeholder="Price" min="0"><input name="tax" type="number" placeholder="Tax %" value="0" min="0"><button type="button" class="danger-btn" onclick="this.parentElement.remove()">×</button>';$('#items').appendChild(d)};
window.printInvoice=async id=>{const invoices=await api('/api/invoices');const i=invoices.find(x=>x._id===id);if(!i)return;const w=window.open('','_blank');w.document.write(`<html><head><title>${i.number}</title><style>body{font-family:Arial;padding:40px;color:#111}h1{margin:0 0 10px}table{width:100%;border-collapse:collapse;margin-top:30px}th,td{padding:10px;border-bottom:1px solid #ddd;text-align:left}.total{text-align:right;font-size:22px;margin-top:20px}</style></head><body><h1>${esc(state.user.businessName)}</h1><p>Invoice <b>${esc(i.number)}</b><br>${new Date(i.date).toLocaleDateString('en-IN')}<br>Payment: ${esc(i.paymentMethod||'—')} · ${esc(i.status||'')}</p><h3>Bill to</h3><p>${esc(i.customer.name)}<br>${esc(i.customer.phone||'')}<br>${esc(i.customer.email||'')}</p><table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Tax</th><th>Total</th></tr>${i.items.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.qty}</td><td>${money(x.price)}</td><td>${x.tax}%</td><td>${money(x.qty*x.price*(1+x.tax/100))}</td></tr>`).join('')}</table><div class="total">Total: <b>${money(i.total)}</b></div><script>window.print()</script></body></html>`);w.document.close()}
async function renderInventory(){const products=await api('/api/products');const movements=await api('/api/stock-movements');const stockValue=products.reduce((n,p)=>n+(Number(p.buyPrice)||0)*(Number(p.stock)||0),0);const low=products.filter(p=>Number(p.stock)<=Number(p.lowStockAt??5)).length;$('#page').innerHTML=layoutHead('INVENTORY','Products & stock','Track available stock, record stock movements and monitor value.',`<button class="primary-btn" onclick="openProduct()">+ Add product</button>`)+`<div class="stats"><div class="stat"><small>TOTAL PRODUCTS</small><b>${products.length}</b><span class="up">In your catalogue</span></div><div class="stat"><small>STOCK VALUE</small><b>${money(stockValue)}</b><span class="up">Estimated at purchase price</span></div><div class="stat"><small>LOW STOCK</small><b>${low}</b><span class="up">Need restocking</span></div><div class="stat"><small>STOCK MOVEMENTS</small><b>${movements.length}</b><span class="up">Recorded changes</span></div></div><section class="panel table-panel" style="margin-top:16px"><div class="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Barcode</th><th>Category</th><th>Buy</th><th>Sell</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>${products.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.sku||'—')}</td><td>${esc(p.barcode||'—')}</td><td>${esc(p.category||'—')}</td><td>${money(p.buyPrice)}</td><td>${money(p.sellPrice)}</td><td><span class="badge ${Number(p.stock)<=Number(p.lowStockAt??5)?'amber':'green'}">${Number(p.stock)||0}</span></td><td>${Number(p.stock)<=Number(p.lowStockAt??5)?'<span class="badge amber">Low stock</span>':'<span class="badge green">In stock</span>'}</td><td><button class="action-link" onclick="editItem('${p._id}')">Edit</button> <button class="action-link" onclick="openStockMovement('${p._id}','stock_in')">Stock in</button> <button class="action-link" onclick="openStockMovement('${p._id}','adjustment')">Adjust</button> <button class="action-link" onclick="deleteProduct('${p._id}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="9"><div class="empty">No products yet.</div></td></tr>'}</tbody></table></div></section><section class="panel table-panel" style="margin-top:16px"><div class="panel-head"><div><span class="eyebrow">AUDIT TRAIL</span><h3>Stock movement history</h3><p>Incoming stock and adjustments, newest first.</p></div></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>Movement</th><th>Change</th><th>Previous</th><th>New stock</th><th>Reason</th><th>Receipt</th></tr></thead><tbody>${movements.map(m=>`<tr><td>${new Date(m.date||m.createdAt).toLocaleString('en-IN')}</td><td><b>${esc(m.productName||'Product')}</b><small>${esc(m.sku||'')}</small></td><td>${m.type==='stock_in'?'Stock in':'Adjustment'}</td><td class="${Number(m.change)>=0?'income':'expense'}">${Number(m.change)>0?'+':''}${Number(m.change)}</td><td>${Number(m.previousStock)||0}</td><td>${Number(m.newStock)||0}</td><td>${esc(m.reason||'—')}</td><td>${(/^POS sale\s+(POS-[A-Za-z0-9-]+)/i.exec(String(m.reason||''))||[])[1]?`<button type="button" class="action-link" onclick="viewStockMovementReceipt('${esc((/^POS sale\s+(POS-[A-Za-z0-9-]+)/i.exec(String(m.reason||''))||[])[1])}')">View receipt</button>`:'—'}</td></tr>`).join('')||'<tr><td colspan="8"><div class="empty">No stock movements recorded yet.</div></td></tr>'}</tbody></table></div></section>`}
window.openStockMovement=(id,type)=>{const isIn=type==='stock_in';openModal(`<h3>${isIn?'Record incoming stock':'Adjust stock'}</h3><p>${isIn?'Add received units to the current quantity.':'Increase or decrease stock after a physical count or loss.'}</p><form id="stockMovementForm" class="form-grid"><label>${isIn?'Quantity received':'Adjustment direction'}${isIn?'<input name="quantity" type="number" min="0.01" step="any" required>':'<select name="direction"><option value="1">Increase stock</option><option value="-1">Decrease stock</option></select>'}</label>${isIn?'':'<label>Quantity<input name="quantity" type="number" min="0.01" step="any" required></label>'}<label style="grid-column:1/-1">Reason<input name="reason" maxlength="500" placeholder="e.g. Supplier delivery, damaged goods, stock count" required></label><button class="primary-btn" style="grid-column:1/-1">Save stock movement</button></form>`);$('#stockMovementForm').onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));try{await api('/api/products/'+encodeURIComponent(id)+'/stock-movements',{method:'POST',body:JSON.stringify({type,quantity:Number(f.quantity),direction:f.direction,reason:f.reason})});closeModal();toast('Stock updated and movement recorded');await renderInventory()}catch(err){toast(err.message||'Could not update stock',true)}}}
async function renderItems(){
 const products=await api('/api/products');
 const categories=[...new Set(products.map(p=>String(p.category||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 $('#page').innerHTML=layoutHead('ITEM CATALOGUE','Items','Manage the products you sell, their codes, categories and prices.',`<button class="primary-btn" onclick="openItem()">+ Add item</button>`)+
 `<div class="stats"><div class="stat"><small>TOTAL ITEMS</small><b>${products.length}</b><span class="up">Saved in your catalogue</span></div><div class="stat"><small>ITEM CATEGORIES</small><b>${categories.length}</b><span class="up">Organized groups</span></div><div class="stat"><small>STOCK VALUE</small><b>${money(products.reduce((n,p)=>n+(Number(p.buyPrice)||0)*(Number(p.stock)||0),0))}</b><span class="up">Estimated at buy price</span></div><div class="stat"><small>LOW STOCK</small><b>${products.filter(p=>Number(p.stock)<=Number(p.lowStockAt??5)).length}</b><span class="up">Check inventory</span></div></div>
 <section class="panel table-panel" style="margin-top:16px"><div class="toolbar"><input id="itemSearch" class="table-search" placeholder="Search item name, SKU, barcode or category..."><select id="itemCategory" aria-label="Filter by category"><option value="">All categories</option>${categories.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select><span class="badge gray">${products.length} items</span></div><div class="table-wrap"><table><thead><tr><th>Item</th><th>Item code / SKU</th><th>Barcode</th><th>Category</th><th>Purchase price</th><th>Selling price</th><th>Margin</th><th>Stock</th><th>Actions</th></tr></thead><tbody id="itemsBody">${products.map(p=>`<tr data-name="${esc((p.name+' '+(p.sku||'')+' '+(p.barcode||'')+' '+(p.category||'')).toLowerCase())}" data-category="${esc(p.category||'')}"><td><b>${esc(p.name)}</b></td><td>${esc(p.sku||'—')}</td><td>${esc(p.barcode||'—')}</td><td>${esc(p.category||'Uncategorized')}</td><td>${money(p.buyPrice)}</td><td>${money(p.sellPrice)}</td><td class="${Number(p.sellPrice)>=Number(p.buyPrice)?'income':'expense'}">${money(Number(p.sellPrice)-Number(p.buyPrice))}</td><td><span class="badge ${Number(p.stock)<=Number(p.lowStockAt??5)?'amber':'green'}">${Number(p.stock)||0}</span></td><td><button class="action-link" onclick="editItem('${p._id}')">Edit</button> <button class="action-link danger-text" onclick="deleteItem('${p._id}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="9"><div class="empty">No items yet. Add your first item to start your catalogue.</div></td></tr>'}</tbody></table></div></section>`;
 const filter=()=>{const q=$('#itemSearch').value.toLowerCase(),cat=$('#itemCategory').value;$$('#itemsBody tr[data-name]').forEach(r=>r.style.display=r.dataset.name.includes(q)&&(!cat||r.dataset.category===cat)?'':'none')};$('#itemSearch').oninput=filter;$('#itemCategory').onchange=filter;
}
window.openItem=()=>itemModal();
window.editItem=async id=>{try{const p=(await api('/api/products')).find(x=>x._id===id);if(!p)throw new Error('Item not found.');itemModal(p)}catch(e){toast(e.message,true)}};
window.viewStockMovementReceipt=async number=>{try{const invoices=await api('/api/invoices');const i=invoices.find(x=>String(x.number||'')===String(number));if(!i){toast('The original POS receipt could not be found.',true);return}const customer=i.customer||{};const rows=(Array.isArray(i.items)?i.items:[]).map(x=>`<tr><td>${esc(x.name||'Item')}</td><td>${Number(x.qty)||0}</td><td>${money(x.price)}</td><td>${Number(x.tax)||0}%</td><td>${money((Number(x.qty)||0)*(Number(x.price)||0)*(1+(Number(x.tax)||0)/100))}</td></tr>`).join('');openModal(`<div class="receipt-review"><div class="panel-head"><div><span class="eyebrow">ORIGINAL POS RECEIPT</span><h3>${esc(i.number)}</h3><p>${new Date(i.date||Date.now()).toLocaleString('en-IN')}</p></div><span class="badge ${i.status==='paid'?'green':'amber'}">${esc(i.status||'')}</span></div><div class="receipt-review-meta"><span>Customer</span><b>${esc(customer.name||'Walk-in customer')}</b><span>Payment</span><b>${esc(String(i.paymentMethod||'—').toUpperCase())}</b></div><div class="table-wrap"><table><thead><tr><th>Product</th><th>Qty</th><th>Price</th><th>Tax</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div><div class="receipt-review-totals"><div><span>Subtotal</span><b>${money(i.subtotal)}</b></div><div><span>Tax</span><b>${money(i.taxTotal)}</b></div><div class="grand"><span>Total</span><b>${money(i.total)}</b></div></div><div class="pos-not-found-actions"><button type="button" class="secondary-btn" onclick="closeModal()">Close</button><button type="button" class="primary-btn" onclick="printInvoice('${esc(i._id)}')">Print receipt</button></div></div>`)}catch(e){toast(e.message||'Could not open receipt',true)}};
function itemModal(p=null){openModal(`<h3>${p?'Edit item':'Add item'}</h3><p>Item details are shared with Inventory, so prices and stock stay consistent.</p><form id="itemForm" class="form-grid"><label>Item name<input name="name" value="${esc(p?.name||'')}" required maxlength="120"></label><label>Item code / SKU<input name="sku" value="${esc(p?.sku||'')}" maxlength="80"></label><label>Barcode<input name="barcode" value="${esc(p?.barcode||'')}" maxlength="128" placeholder="Scan or enter product barcode"></label><label>Category<input name="category" value="${esc(p?.category||'')}" placeholder="e.g. Clothing, Services"></label><label>Opening / current stock<input name="stock" type="number" min="0" step="any" value="${Number(p?.stock)||0}" required></label><label>Purchase price (₹)<input name="buyPrice" type="number" min="0" step="0.01" value="${Number(p?.buyPrice)||0}" required></label><label>Selling price (₹)<input name="sellPrice" type="number" min="0" step="0.01" value="${Number(p?.sellPrice)||0}" required></label><label>Low stock alert at<input name="lowStockAt" type="number" min="0" step="any" value="${p?.lowStockAt===undefined?5:Number(p.lowStockAt)}" required></label><button class="primary-btn" style="grid-column:1/-1">${p?'Save changes':'Save item'}</button></form>`);$('#itemForm').onsubmit=async e=>{e.preventDefault();const o=Object.fromEntries(new FormData(e.target));try{await api(p?'/api/products/'+encodeURIComponent(p._id):'/api/products',{method:p?'PATCH':'POST',body:JSON.stringify(o)});closeModal();toast(p?'Item updated':'Item added');if(state.page==='pos')await renderPos();else if(state.page==='inventory')await renderInventory();else await renderItems()}catch(err){toast(err.message||'Could not save item',true)}}}
window.deleteItem=async id=>{if(!confirm('Delete this item from the catalogue and inventory? This cannot be undone.'))return;try{await api('/api/products/'+encodeURIComponent(id),{method:'DELETE'});toast('Item deleted');await renderItems()}catch(e){toast(e.message||'Could not delete item',true)}};
window.openProduct=(barcode='')=>{openModal(`<h3>Add product</h3><p>Track stock, pricing and barcode for products you sell.</p><form id="productForm" class="form-grid"><label>Product name<input name="name" required></label><label>Barcode<input name="barcode" maxlength="128" value="${esc(barcode)}" placeholder="Scan or enter barcode"></label><label>Category<input name="category"></label><label>Opening stock<input name="stock" type="number" min="0" value="0"></label><label>Buy price<input name="buyPrice" type="number" min="0" value="0"></label><label>Sell price<input name="sellPrice" type="number" min="0" value="0"></label><label>Low stock alert at<input name="lowStockAt" type="number" min="0" value="5"></label><button class="primary-btn" style="grid-column:1/-1">Save product</button></form>`);$('#productForm').onsubmit=async e=>{e.preventDefault();const o=Object.fromEntries(new FormData(e.target));try{await api('/api/products',{method:'POST',body:JSON.stringify(o)});closeModal();toast('Product added');if(state.page==='pos')await renderPos();else await renderInventory()}catch(err){toast(err.message,true)}}}
window.deleteProduct=async id=>{if(!confirm('Delete this product?'))return;try{await api('/api/products/'+encodeURIComponent(id),{method:'DELETE'});toast('Product deleted');await renderInventory()}catch(err){toast(err.message||'Could not delete product',true)}}

function hasPosAccess(){return state.user?.subscriptionStatus==='active'&&['business','pro'].includes(String(state.user.subscriptionPlan||'').toLowerCase())}
async function renderPos(){
 if(!hasPosAccess()){
  $('#page').innerHTML=layoutHead('POINT OF SALE','POS Billing','Fast barcode checkout for departmental stores and retail counters.')+`<section class="panel pos-upgrade-panel"><div class="pos-lock">▣</div><span class="eyebrow">BUSINESS & PRO FEATURE</span><h3>Make checkout faster with barcode billing</h3><p>Scan products with a USB/Bluetooth scanner or your phone camera. Build bills, collect payments and update stock automatically.</p><button class="primary-btn" onclick="go('subscriptions')">Explore Business & Pro plans →</button></section>`;return;
 }
 const [products,settings]=await Promise.all([api('/api/products'),api('/api/settings')]);
 state.posProducts=Array.isArray(products)?products:[];
 state.posTaxRate=Math.max(0,Math.min(100,Number(settings?.settings?.taxFinance?.defaultTaxRate)||0));
 let pairMarkup='';
 try{
  if(posScannerSessionId){try{const existing=await api(`/api/pos/scanner/sessions/${encodeURIComponent(posScannerSessionId)}`);posScannerPairingCode=existing.pairingCode||null;posScannerDeviceLimit=Number(existing.deviceLimit)||5}catch{posScannerSessionId=null;posScannerPairingCode=null;localStorage.removeItem('savro_pos_scanner_session')}}
  if(!posScannerSessionId){const session=await api('/api/pos/scanner/sessions',{method:'POST',body:'{}'});posScannerSessionId=session.sessionId;posScannerPairingCode=session.pairingCode||null;posScannerDeviceLimit=Number(session.deviceLimit)||5;localStorage.setItem('savro_pos_scanner_session',posScannerSessionId)}
  const pairUrl=`${location.origin}/app/mobile-scanner.html?pair=${encodeURIComponent(posScannerPairingCode||'')}`;
  pairMarkup=`<div class="pos-pair-card"><div><span class="eyebrow">WIRELESS MOBILE SCANNER</span><b>Share this business QR with your workers</b><small id="posPairStatus">Waiting for mobile scanners…</small><a href="${pairUrl}" target="_blank" rel="noopener">Open scanner link ↗</a></div><div class="pos-pair-qr" id="posPairQr" aria-label="Business mobile scanner QR code"></div><div id="posScannerDevices" class="pos-scanner-devices"><small>Loading paired phones…</small></div><label class="pos-device-limit">Maximum paired phones <select id="posDeviceLimit" onchange="setPosScannerDeviceLimit(this.value)">${Array.from({length:20},(_,i)=>i+1).map(n=>`<option value="${n}" ${n===posScannerDeviceLimit?'selected':''}>${n} ${n===1?'phone':'phones'}</option>`).join('')}</select></label><button class="secondary-btn" type="button" onclick="copyPosPairLink('${encodeURIComponent(pairUrl)}')">Copy business QR link</button><button class="action-link danger-text" type="button" onclick="disconnectPosScanner()">Disconnect all scanners</button></div>`;
 }catch(e){pairMarkup=`<div class="notice bad">Phone pairing unavailable: ${esc(e.message)}</div>`}
 $('#page').innerHTML=layoutHead('POINT OF SALE','Quick checkout','Scan a barcode or search for a product. Stock updates only after the sale is completed.',`<a class="secondary-btn" href="/app/mobile-pos.html" target="_blank" rel="noopener">Mobile billing counter ↗</a><button class="secondary-btn" type="button" onclick="openPosCamera()">▣ Scan with camera</button>`)+
 `${pairMarkup}<div class="pos-shell"><section class="panel pos-products-panel">
 <div class="pos-scan-row"><div class="pos-scan-input"><span>▦</span><input id="posBarcodeInput" autocomplete="off" placeholder="Scan barcode here, then press Enter" aria-label="Barcode scanner input"></div><button class="primary-btn" type="button" onclick="focusPosScanner()">Focus scanner</button></div>
 <div class="pos-camera-hint">USB/Bluetooth scanners work like a keyboard. Keep this field focused while scanning.</div>
 <div class="pos-product-search"><input id="posProductSearch" placeholder="Search product name, SKU or barcode…" aria-label="Search products"></div>
 <div class="pos-product-grid" id="posProductGrid">${posProductCards(state.posProducts)}</div></section>
 <section class="panel pos-cart-panel"><div class="pos-cart-heading"><div><span class="eyebrow">CURRENT BILL</span><h3>Shopping cart</h3></div><button class="action-link danger-text" type="button" onclick="clearPosCart()">Clear all</button></div>
 <div id="posCartRows" class="pos-cart-rows"></div><div class="pos-cart-fields"><label>Payment method<select id="posPaymentMethod"><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="other">Other</option></select></label><label>Payment status<select id="posPaymentStatus"><option value="paid">Paid now</option><option value="pending">Pay later / credit</option></select></label></div>
 <div id="posCartTotals" class="pos-cart-totals"></div><button id="posCheckoutBtn" class="primary-btn wide pos-checkout" type="button" onclick="completePosSale()">Complete sale & update stock</button><small class="pos-safe-note">Stock is deducted only after SAVRO confirms the sale.</small></section></div>`;
 const scan=$('#posBarcodeInput');scan.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const code=scan.value.trim();scan.value='';if(code)addPosByBarcode(code)}});
 $('#posProductSearch').addEventListener('input',e=>{$('#posProductGrid').innerHTML=posProductCards(state.posProducts,e.target.value)});renderPosCart();scan.focus();
 if(posScannerSessionId){renderPosPairQr();startPosScannerPolling()}
}
window.copyPosPairLink=async encoded=>{const url=decodeURIComponent(encoded);try{await navigator.clipboard.writeText(url);toast('Phone scanner link copied')}catch{toast(url)}};
async function renderPosPairQr(){const host=$('#posPairQr');if(!host||!posScannerSessionId)return;const url=`${location.origin}/app/mobile-scanner.html?pair=${encodeURIComponent(posScannerPairingCode||'')}`;try{host.innerHTML='';const link=host.parentElement?.querySelector('a[href*="mobile-scanner"]');if(link)link.href=url;const copy=host.parentElement?.querySelector('button[onclick^="copyPosPairLink"]');if(copy)copy.setAttribute('onclick',`copyPosPairLink('${encodeURIComponent(url)}')`);if(!window.QRCode){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';script.onload=resolve;script.onerror=reject;document.head.appendChild(script)})}if($('#posPairQr'))new QRCode($('#posPairQr'),{text:url,width:132,height:132,colorDark:'#111827',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});}catch{host.textContent='Use Copy pairing link';}}
async function loadPosScannerDevices(){const host=$('#posScannerDevices');if(!host||!posScannerSessionId)return;try{const devices=await api(`/api/pos/scanner/sessions/${encodeURIComponent(posScannerSessionId)}/devices`);host.innerHTML=devices.length?`<div class="pos-device-heading">PAIRED PHONES (${devices.length}/${posScannerDeviceLimit})</div>${devices.map(d=>`<div class="pos-device-row"><span><b>${esc(d.deviceName||'Mobile scanner')}</b><small>Last active: ${d.lastSeenAt?new Date(d.lastSeenAt).toLocaleString():'Not yet'}</small></span><button type="button" class="action-link danger-text" onclick="unpairPosDevice('${d._id}')">Unpair</button></div>`).join('')}`:'<small>No phones paired yet. Employees can scan this QR code to connect.</small>';}catch(e){host.innerHTML=`<small>${esc(e.message)}</small>`}}
window.setPosScannerDeviceLimit=async value=>{const limit=Number(value);try{const result=await api(`/api/pos/scanner/sessions/${encodeURIComponent(posScannerSessionId)}/device-limit`,{method:'PATCH',body:JSON.stringify({limit})});posScannerDeviceLimit=result.deviceLimit;await loadPosScannerDevices();toast(`Scanner limit set to ${limit} ${limit===1?'phone':'phones'}`)}catch(e){toast(e.message,true);const select=$('#posDeviceLimit');if(select)select.value=String(posScannerDeviceLimit)}};
window.unpairPosDevice=async id=>{if(!confirm('Unpair this phone? It will lose scanner access. The QR code will refresh for future pairings.'))return;try{const result=await api(`/api/pos/scanner/devices/${encodeURIComponent(id)}`,{method:'DELETE'});const session=await api(`/api/pos/scanner/sessions/${encodeURIComponent(posScannerSessionId)}`);posScannerPairingCode=session.pairingCode;posScannerDeviceLimit=Number(session.deviceLimit)||posScannerDeviceLimit;await renderPosPairQr();await loadPosScannerDevices();toast(result.message||'Phone unpaired')}catch(e){toast(e.message,true)}};
function startPosScannerPolling(){if(posScannerPollTimer)clearInterval(posScannerPollTimer);if(posScannerHeartbeatTimer)clearInterval(posScannerHeartbeatTimer);const session=posScannerSessionId;const poll=async()=>{if(posScannerBusy||!session)return;posScannerBusy=true;try{const scans=await api(`/api/pos/scanner/sessions/${encodeURIComponent(session)}/scans`);for(const scan of scans){try{await addPosByBarcode(scan.barcode);await api(`/api/pos/scanner/scans/${encodeURIComponent(scan._id)}`,{method:'PATCH',body:JSON.stringify({status:'processed'})});if($('#posPairStatus'))$('#posPairStatus').textContent=`Phone connected · Last barcode ${scan.barcode}`;}catch(err){await api(`/api/pos/scanner/scans/${encodeURIComponent(scan._id)}`,{method:'PATCH',body:JSON.stringify({status:'error',error:err.message})}).catch(()=>{});}}}catch(e){if($('#posPairStatus'))$('#posPairStatus').textContent='Connection interrupted · retrying';}finally{posScannerBusy=false}};poll();loadPosScannerDevices();posScannerPollTimer=setInterval(poll,1000);if(posScannerDeviceTimer)clearInterval(posScannerDeviceTimer);posScannerDeviceTimer=setInterval(()=>{if($('#posScannerDevices'))loadPosScannerDevices()},15000);const beat=()=>api(`/api/pos/scanner/sessions/${encodeURIComponent(session)}/heartbeat`,{method:'POST',body:'{}'}).catch(()=>{});beat();posScannerHeartbeatTimer=setInterval(beat,15000);}
window.disconnectPosScanner=async()=>{if(!posScannerSessionId)return;try{await api(`/api/pos/scanner/sessions/${encodeURIComponent(posScannerSessionId)}/disconnect`,{method:'POST',body:'{}'});toast('Phone scanner disconnected')}catch(e){toast(e.message,true)}if(posScannerPollTimer)clearInterval(posScannerPollTimer);if(posScannerHeartbeatTimer)clearInterval(posScannerHeartbeatTimer);if(posScannerDeviceTimer)clearInterval(posScannerDeviceTimer);posScannerPollTimer=posScannerHeartbeatTimer=posScannerDeviceTimer=null;posScannerSessionId=null;posScannerPairingCode=null;localStorage.removeItem('savro_pos_scanner_session');await renderPos()};

function posProductCards(products,query=''){
 const q=String(query||'').trim().toLowerCase(),filtered=(products||[]).filter(p=>!q||[p.name,p.sku,p.barcode,p.category].some(v=>String(v||'').toLowerCase().includes(q))).slice(0,60);
 return filtered.map(p=>`<button type="button" class="pos-product-card" onclick="addPosProduct('${p._id}')"><span class="pos-product-card-name">${esc(p.name)}</span><small>${esc(p.sku||p.barcode||p.category||'Product')}</small><b>${money(p.sellPrice)}</b><span class="${Number(p.stock)>0?'pos-stock-ok':'pos-stock-out'}">${Number(p.stock)||0} in stock</span></button>`).join('')||'<div class="empty">No matching products. Add this item in Inventory first.</div>';
}
window.focusPosScanner=()=>{$('#posBarcodeInput')?.focus();toast('Barcode field ready. Scan a product now.')};
function addPosProduct(id){
 const p=state.posProducts.find(x=>x._id===id);if(!p)return;const line=state.posCart.find(x=>x.productId===id),next=(line?.qty||0)+1;
 if(next>Number(p.stock||0)){toast(`Only ${Number(p.stock)||0} ${p.name} available in stock.`,true);return}
 if(line)line.qty=next;else state.posCart.push({productId:id,qty:1});state.posSaleId=null;renderPosCart();$('#posBarcodeInput')?.focus();
}
function addPosByBarcode(code){
 const normalized=String(code||'').trim().toLowerCase(),p=state.posProducts.find(x=>String(x.barcode||'').trim().toLowerCase()===normalized)||state.posProducts.find(x=>String(x.sku||'').trim().toLowerCase()===normalized);
 if(p){playPosScanSound();addPosProduct(p._id);return}if(posCameraStream)stopPosCamera();state.pendingBarcode=String(code||'').trim();
 openModal(`<h3>Product not found</h3><p>No product matches barcode <b>${esc(code)}</b>.</p><div class="pos-not-found-actions"><button type="button" class="secondary-btn" onclick="closeModal();focusPosScanner()">Scan again</button><button type="button" class="primary-btn" onclick="openProduct(state.pendingBarcode)">Add this product</button></div>`);
}
window.addPosProduct=addPosProduct;
window.changePosQty=(id,value)=>{const line=state.posCart.find(x=>x.productId===id),p=state.posProducts.find(x=>x._id===id);if(!line||!p)return;const qty=Number(value);if(!Number.isFinite(qty)||qty<1)state.posCart=state.posCart.filter(x=>x.productId!==id);else if(qty>Number(p.stock||0)){toast(`Only ${Number(p.stock)||0} available in stock.`,true);line.qty=Number(p.stock)||0}else line.qty=qty;state.posSaleId=null;renderPosCart()};
window.removePosProduct=id=>{state.posCart=state.posCart.filter(x=>x.productId!==id);state.posSaleId=null;renderPosCart()};
window.clearPosCart=()=>{state.posCart=[];state.posSaleId=null;renderPosCart()};
function renderPosCart(){
 const rows=$('#posCartRows'),totals=$('#posCartTotals'),checkout=$('#posCheckoutBtn');if(!rows||!totals)return;
 const items=state.posCart.map(line=>({...line,product:state.posProducts.find(p=>p._id===line.productId)})).filter(x=>x.product);
 rows.innerHTML=items.map(x=>`<div class="pos-cart-row"><div class="pos-cart-item"><b>${esc(x.product.name)}</b><small>${money(x.product.sellPrice)} each</small></div><input aria-label="Quantity for ${esc(x.product.name)}" type="number" min="1" max="${Number(x.product.stock)||0}" value="${x.qty}" onchange="changePosQty('${x.productId}',this.value)"><b>${money(Number(x.product.sellPrice)*x.qty)}</b><button type="button" class="pos-remove" aria-label="Remove ${esc(x.product.name)}" onclick="removePosProduct('${x.productId}')">×</button></div>`).join('')||'<div class="pos-cart-empty"><span>▤</span><b>Your bill is empty</b><small>Scan a barcode or select a product to get started.</small></div>';
 const subtotal=items.reduce((s,x)=>s+Number(x.product.sellPrice||0)*x.qty,0),tax=subtotal*state.posTaxRate/100,total=subtotal+tax;
 totals.innerHTML=`<div><span>Subtotal</span><b>${money(subtotal)}</b></div><div><span>Tax (${state.posTaxRate}%)</span><b>${money(tax)}</b></div><div class="pos-grand-total"><span>Total</span><b>${money(total)}</b></div>`;if(checkout)checkout.disabled=!items.length;
}
window.completePosSale=async()=>{
 if(!hasPosAccess()){toast('POS Billing requires an active Business or Pro plan.',true);return}if(!state.posCart.length){toast('Scan or add at least one product first.',true);return}
 const btn=$('#posCheckoutBtn'),paymentStatus=$('#posPaymentStatus')?.value||'paid',paymentMethod=$('#posPaymentMethod')?.value||'cash';state.posSaleId ||= (crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(36).slice(2)}`);btn.disabled=true;btn.textContent='Completing sale…';
 try{const result=await api('/api/pos/sales',{method:'POST',body:JSON.stringify({items:state.posCart,paymentStatus,paymentMethod,saleId:state.posSaleId})});state.posCart=[];state.posSaleId=null;toast('Sale completed. Inventory has been updated.');
 openModal(`<div class="pos-sale-success"><div class="pos-success-mark">✓</div><span class="eyebrow">SALE COMPLETED</span><h3>${esc(result.invoice.number)}</h3><p>Total collected / due: <b>${money(result.invoice.total)}</b></p><p>${paymentStatus==='paid'?'Payment marked as paid.':'Payment marked as pending; invoice is sent.'}</p><div class="pos-not-found-actions"><button type="button" class="secondary-btn" onclick="closeModal();go('pos')">New sale</button><button type="button" class="primary-btn" onclick="printInvoice('${result.invoice._id}')">Print receipt</button></div></div>`);
 }catch(err){toast(err.message||'Could not complete sale',true);btn.disabled=false;btn.textContent='Complete sale & update stock'}
};
window.openPosCamera=async()=>{
 unlockPosScanAudio();
 if(!navigator.mediaDevices?.getUserMedia){openModal('<h3>Camera unavailable</h3><p>Your browser cannot access a camera here. Use a USB/Bluetooth barcode scanner or the barcode input field.</p><button class="primary-btn" onclick="closeModal();focusPosScanner()">Use barcode input</button>');return}
 if(!('BarcodeDetector'in window)){openModal('<h3>Camera scanning is not supported</h3><p>This browser does not provide built-in barcode detection. You can still scan with a USB/Bluetooth scanner or enter the barcode in the scan field.</p><button class="primary-btn" onclick="closeModal();focusPosScanner()">Use barcode input</button>');return}
 openModal('<div class="pos-camera-modal"><div class="pos-camera-head"><div><span class="eyebrow">CAMERA SCANNER</span><h3>Point at a product barcode</h3></div><button type="button" class="pos-camera-close" onclick="closeModal()">×</button></div><video id="posCameraVideo" autoplay playsinline muted></video><p>Hold the barcode inside the camera view. SAVRO will add the product automatically.</p></div>');
 try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});posCameraStream=stream;const video=$('#posCameraVideo');if(!video){stopPosCamera();return}video.srcObject=stream;await video.play();
 const supported=await BarcodeDetector.getSupportedFormats(),preferred=['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code'],formats=preferred.filter(x=>supported.includes(x)),detector=new BarcodeDetector({formats:formats.length?formats:supported});
 const scan=async()=>{if(!posCameraStream||!$('#posCameraVideo'))return;try{const found=await detector.detect(video);if(found.length){const code=String(found[0].rawValue||'').trim(),now=Date.now();if(code&&(code!==posLastCameraCode||now-posLastCameraAt>1300)){posLastCameraCode=code;posLastCameraAt=now;if(navigator.vibrate)navigator.vibrate(60);addPosByBarcode(code)}}}catch{}if(posCameraStream)posCameraFrame=requestAnimationFrame(scan)};scan();
 }catch(err){closeModal();toast(err.name==='NotAllowedError'?'Allow camera permission to scan barcodes.':'Could not start the camera. Use a hardware scanner instead.',true)}
};
async function renderReports(){
 const r=await api('/api/reports'),cats=Object.entries(r.byCategory||{}).sort((a,b)=>b[1]-a[1]),months=Array.isArray(r.monthly)?r.monthly:[],max=Math.max(1,...months.flatMap(m=>[Number(m.income)||0,Number(m.expenses)||0]));
 const monthRows=months.map(m=>`<tr><td>${esc(m.month)}</td><td class="income">${money(m.income)}</td><td class="expense">${money(m.expenses)}</td><td><b>${money(Number(m.income)-Number(m.expenses))}</b></td></tr>`).join('');
 $('#page').innerHTML=layoutHead('REVENUE & REPORTS','Revenue overview','Retail sales, collections, expenses and stock performance in one place.',`<button class="secondary-btn" onclick="exportSavroData()">Export business data</button>`)+
 `<div class="stats"><div class="stat"><small>TOTAL REVENUE</small><b>${money(r.income)}</b><span class="up">Paid income recorded</span></div><div class="stat"><small>POS SALES</small><b>${r.posSales||0}</b><span class="up">${money(r.posRevenue||0)} completed POS revenue</span></div><div class="stat"><small>EXPENSES</small><b>${money(r.expenses)}</b><span class="up">Paid expenses</span></div><div class="stat"><small>NET PROFIT</small><b>${money(r.profit)}</b><span class="up">Income less expenses</span></div></div>
 <div class="dash-grid"><section class="panel"><div class="panel-head"><div><span class="eyebrow">MONTHLY PERFORMANCE</span><h3>Revenue vs expenses</h3><p>Based on paid transaction records</p></div></div>${months.length?`<div class="chart-scroll"><div class="chart-inner"><div class="chart">${months.map(m=>`<div class="bar-col" title="${esc(m.month)} · Revenue ${esc(money(m.income))} · Expenses ${esc(money(m.expenses))}"><i class="bar-income" style="height:${Math.max(0,Number(m.income)||0)/max*100}%"></i><i class="bar-expense" style="height:${Math.max(0,Number(m.expenses)||0)/max*100}%"></i></div>`).join('')}</div><div class="chart-labels">${months.map(m=>`<span>${esc(m.month.slice(5))}</span>`).join('')}</div></div></div>`:'<div class="empty">Sales and expense activity will appear here.</div>'}</section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">PAYMENT BREAKDOWN</span><h3>Revenue by payment method</h3></div></div>${Object.entries(r.byPaymentMethod||{}).length?Object.entries(r.byPaymentMethod).sort((a,b)=>b[1]-a[1]).map(([name,val])=>`<div class="metric-row" style="margin:14px 0"><div><i class="metric-dot green"></i><span>${esc(name)}</span></div><b>${money(val)}</b></div>`).join(''):'<div class="empty">No paid sales recorded yet.</div>'}<div class="metric-row" style="margin-top:18px"><div><i class="metric-dot red"></i><span>Pending POS bills</span></div><b>${money(r.pendingPos||0)}</b></div></section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">EXPENSE CONTROL</span><h3>Expenses by category</h3></div></div>${cats.length?cats.map(([name,val])=>`<div class="metric-row" style="margin:14px 0"><div><i class="metric-dot red"></i><span>${esc(name)}</span></div><b>${money(val)}</b></div>`).join(''):'<div class="empty">Add expenses to see your breakdown.</div>'}</section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">PROFITABILITY</span><h3>Profit margin</h3></div></div><div style="font:800 42px Manrope;margin:25px 0">${r.income?((r.profit/r.income)*100).toFixed(1):'0.0'}%</div><p style="font-size:11px;color:#7e899a">Net profit as a percentage of paid income. This is a management metric, not a tax statement.</p><div class="metric-row"><span>Invoices created</span><b>${r.invoiceCount||0}</b></div><div class="metric-row"><span>Transactions recorded</span><b>${r.transactionCount||0}</b></div></section></div>
 <section class="panel table-panel" style="margin-top:16px"><div class="panel-head"><div><span class="eyebrow">PERIOD REPORT</span><h3>Monthly revenue report</h3></div></div><div class="table-wrap"><table><thead><tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Net result</th></tr></thead><tbody>${monthRows||'<tr><td colspan="4"><div class="empty">No monthly records yet.</div></td></tr>'}</tbody></table></div></section>`;
}

async function renderSettings(){
 const d=await api('/api/settings'),s=d.settings||{},bp=s.businessProfile||{},profile=d.profile||state.user||{},ip=s.invoicePreferences||{},tf=s.taxFinance||{},iv=s.inventoryPreferences||{};
 $('#page').innerHTML=layoutHead('WORKSPACE PREFERENCES','Settings','Manage your business details and defaults. Changes are saved to your Savro account.')+
 `<form id="savroSettingsForm" class="settings-stack">
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">BUSINESS PROFILE</span><h3>Business details</h3><p>Used to identify your business in Savro.</p></div></div><div class="form-grid">
 <label>Business name<input name="businessName" required maxlength="100" value="${esc(bp.businessName??profile.businessName)}"></label><label>Owner name<input name="ownerName" maxlength="100" value="${esc(bp.ownerName??profile.name)}"></label><label>Phone<input name="phone" maxlength="40" value="${esc(bp.phone??profile.phone)}"></label><label>Business email<input value="${esc(profile.email)}" disabled></label><label>Business address<textarea name="address" maxlength="1000">${esc(bp.address||'')}</textarea></label><label>GSTIN (optional)<input name="gstin" maxlength="30" value="${esc(bp.gstin||'')}"></label><div class="logo-upload-field"><label for="businessLogoFile">Business logo (optional)</label><input id="businessLogoFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><input name="logoUrl" type="hidden" value="${esc(bp.logoUrl||'')}"><div class="logo-upload-preview" id="businessLogoPreview">${bp.logoUrl?`<img src="${esc(bp.logoUrl)}" alt="Business logo preview">`:`<span>No logo selected</span>`}</div><button class="secondary-btn" type="button" id="removeBusinessLogo">Remove logo</button><small>Choose an image up to 500 KB. It will appear in the account avatar.</small></div></div></section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">INVOICE PREFERENCES</span><h3>Invoice defaults</h3><p>These are preferences; existing invoices are not changed.</p></div></div><div class="form-grid"><label>Invoice prefix<input name="invoicePrefix" maxlength="12" value="${esc(ip.prefix||'INV-')}"></label><label>Payment terms (days)<input name="paymentTermsDays" type="number" min="0" max="365" value="${Number(ip.paymentTermsDays??14)}"></label><label>Default invoice note<textarea name="invoiceNote" maxlength="1000">${esc(ip.note||'')}</textarea></label><label>Default tax rate (%)<input name="defaultTaxRate" type="number" min="0" max="100" step="0.01" value="${Number(tf.defaultTaxRate??0)}"></label></div></section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">TAX & FINANCE</span><h3>Financial preferences</h3></div></div><div class="form-grid"><label>Currency<select name="currency"><option value="INR" ${(tf.currency||'INR')==='INR'?'selected':''}>INR — Indian Rupee (₹)</option></select></label><label>Financial year starts<select name="financialYearStart"><option value="4" ${String(tf.financialYearStart??4)==='4'?'selected':''}>April</option><option value="1" ${String(tf.financialYearStart??4)==='1'?'selected':''}>January</option></select></label><label>Default tax mode<select name="taxMode"><option value="exclusive" ${(tf.taxMode||'exclusive')==='exclusive'?'selected':''}>Tax added to price</option><option value="inclusive" ${tf.taxMode==='inclusive'?'selected':''}>Tax included in price</option></select></label></div></section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">INVENTORY</span><h3>Stock preferences</h3><p>Used as a default for newly created items.</p></div></div><div class="form-grid"><label>Default low-stock threshold<input name="lowStockAt" type="number" min="0" step="1" value="${Number(iv.lowStockAt??5)}"></label><label class="settings-check"><input name="lowStockAlerts" type="checkbox" ${iv.lowStockAlerts===false?'':'checked'}> Enable low-stock reminders in Savro</label></div></section>
 <section class="panel"><div class="panel-head"><div><span class="eyebrow">ACCOUNT & SECURITY</span><h3>Change password</h3><p>Use at least 8 characters. Your current password is required.</p></div></div><div class="form-grid"><label>Current password<input name="currentPassword" type="password" autocomplete="current-password"></label><label>New password<input name="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label></div><p class="settings-hint">Leave both password fields blank if you do not want to change your password.</p></section>
 <div class="settings-actions"><button class="primary-btn" type="submit">Save settings</button><button class="secondary-btn" type="button" onclick="exportSavroData()">Print / Save data as PDF</button></div></form>`;
 const logoInput=$('#businessLogoFile'),logoValue=$('#savroSettingsForm [name=logoUrl]'),logoPreview=$('#businessLogoPreview');logoInput.onchange=()=>{const file=logoInput.files?.[0];if(!file)return;if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)){toast('Choose a PNG, JPG, WebP or GIF image.',true);logoInput.value='';return}if(file.size>500*1024){toast('Logo must be 500 KB or smaller.',true);logoInput.value='';return}const reader=new FileReader();reader.onload=()=>{logoValue.value=String(reader.result||'');logoPreview.innerHTML=`<img src="${logoValue.value}" alt="Business logo preview">`};reader.readAsDataURL(file)};$('#removeBusinessLogo').onclick=()=>{logoInput.value='';logoValue.value='';logoPreview.innerHTML='<span>No logo selected</span>'};
 $('#savroSettingsForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,fd=new FormData(f),currentPassword=String(fd.get('currentPassword')||''),newPassword=String(fd.get('newPassword')||'');try{if(Boolean(currentPassword)!==Boolean(newPassword))throw new Error('Enter both current and new passwords to change your password.');const payload={businessProfile:{businessName:fd.get('businessName'),ownerName:fd.get('ownerName'),phone:fd.get('phone'),address:fd.get('address'),gstin:fd.get('gstin'),logoUrl:fd.get('logoUrl')},invoicePreferences:{prefix:fd.get('invoicePrefix'),paymentTermsDays:Number(fd.get('paymentTermsDays')),note:fd.get('invoiceNote')},taxFinance:{currency:fd.get('currency'),financialYearStart:Number(fd.get('financialYearStart')),defaultTaxRate:Number(fd.get('defaultTaxRate')),taxMode:fd.get('taxMode')},inventoryPreferences:{lowStockAt:Number(fd.get('lowStockAt')),lowStockAlerts:fd.get('lowStockAlerts')==='on'}};await api('/api/settings',{method:'PUT',body:JSON.stringify(payload)});if(currentPassword||newPassword){if(!currentPassword||!newPassword)throw new Error('Enter both current and new passwords to change your password.');await api('/api/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});f.currentPassword.value='';f.newPassword.value=''}const me=await api('/api/auth/me');state.user=me.user;$('#businessName').textContent=state.user.businessName||'My Business';setAvatarLogo(fd.get('logoUrl')||'');toast('Settings saved successfully')}catch(err){toast(err.message||'Could not save settings',true)}};
}
async function renderAccounting(){const [r,tx,invoices]=await Promise.all([api('/api/reports'),api('/api/transactions'),api('/api/invoices')]);const outstanding=invoices.filter(i=>!['paid','cancelled'].includes(String(i.status||'').toLowerCase())).reduce((n,i)=>n+Number(i.total||0),0);const income=Number(r.income)||0,expenses=Number(r.expenses)||0;const pendingTx=tx.filter(t=>String(t.paymentStatus||'').toLowerCase()==='pending');$('#page').innerHTML=layoutHead('FINANCIAL WORKSPACE','Accounting','A practical overview based on your existing transactions and invoices.')+`<div class="stats"><div class="stat"><small>RECORDED INCOME</small><b>${money(income)}</b><span class="up">Paid income transactions</span></div><div class="stat"><small>RECORDED EXPENSES</small><b>${money(expenses)}</b><span class="up">Paid expense transactions</span></div><div class="stat"><small>NET RESULT</small><b>${money(income-expenses)}</b><span class="up">Income less expenses</span></div><div class="stat"><small>INVOICE BALANCE</small><b>${money(outstanding)}</b><span class="up">Invoices not marked paid/cancelled</span></div></div><div class="dash-grid accounting-grid"><section class="panel"><div class="panel-head"><div><span class="eyebrow">ACCOUNT ACTIVITY</span><h3>Recent transactions</h3><p>Existing transaction records; no duplicate entries are created.</p></div><button class="secondary-btn" onclick="state.page='transactions';$$('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.page==='transactions'));render()">View transactions</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Status</th><th>Amount</th></tr></thead><tbody>${tx.slice(0,12).map(t=>`<tr><td>${esc(t.date?new Date(t.date).toLocaleDateString('en-IN'):'—')}</td><td>${esc(t.description)}</td><td>${esc(t.type||'—')}</td><td>${esc(t.paymentStatus||'paid')}</td><td>${money(t.amount)}</td></tr>`).join('')||'<tr><td colspan="5"><div class="empty">No transactions recorded yet.</div></td></tr>'}</tbody></table></div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">BOOKKEEPING NOTES</span><h3>What these figures mean</h3></div></div><div class="metric-row"><div><i class="metric-dot green"></i><span>All recorded income</span></div><b>${money(income)}</b></div><div class="metric-row" style="margin-top:15px"><div><i class="metric-dot red"></i><span>All recorded expenses</span></div><b>${money(expenses)}</b></div><p class="settings-hint" style="margin-top:20px">This is a management summary, not a complete double-entry ledger or tax filing. Invoice balances are calculated from invoice statuses and may not equal reconciled receivables until payment allocation is implemented.</p><button class="secondary-btn" style="margin-top:10px" onclick="exportSavroData()">Print / Save data as PDF</button></section></div>`}
async function exportSavroData(){
 const printWindow=window.open('','_blank');
 if(!printWindow){toast('Please allow pop-ups for Savro to print your data.',true);return}
 printWindow.document.write('<!doctype html><title>Preparing Savro report…</title><p style="font:16px Arial;padding:24px">Preparing your printable report…</p>');
 try{
  const [settings,transactions,invoices,products,movements]=await Promise.all([api('/api/settings'),api('/api/transactions'),api('/api/invoices'),api('/api/products'),api('/api/stock-movements')]);
  const escHtml=v=>String(v===null||v===undefined?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtDate=v=>{if(!v)return '—';const d=new Date(v);return Number.isNaN(d.getTime())?escHtml(v):d.toLocaleDateString('en-IN')};
  const fmtMoney=v=>'₹'+(Number(v)||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const table=(headers,rows,empty)=>`<table><thead><tr>${headers.map(h=>`<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(x=>`<td>${escHtml(x)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}">${escHtml(empty||'No records')}</td></tr>`}</tbody></table>`;
  const settingsData=settings?.settings||{},profile=settings?.profile||{},bp=settingsData.businessProfile||{},ip=settingsData.invoicePreferences||{},tf=settingsData.taxFinance||{},inv=Array.isArray(invoices)?invoices:[],tx=Array.isArray(transactions)?transactions:[],prod=Array.isArray(products)?products:[],mov=Array.isArray(movements)?movements:[];
  const sections=`<section><h2>Business profile & preferences</h2>${table(['Setting','Value'],[['Business name',bp.businessName||profile.businessName||'—'],['Owner',bp.ownerName||profile.name||'—'],['Phone',bp.phone||profile.phone||'—'],['Business email',profile.email||'—'],['Address',bp.address||'—'],['GSTIN',bp.gstin||'—'],['Invoice prefix',ip.prefix||'—'],['Payment terms (days)',ip.paymentTermsDays??'—'],['Invoice note',ip.note||'—'],['Currency',tf.currency||'INR'],['Financial year starts (month)',tf.financialYearStart??'—'],['Default tax rate (%)',tf.defaultTaxRate??'—'],['Tax mode',tf.taxMode||'—']])}</section>
  <section><h2>Transactions (${tx.length})</h2>${table(['Date','Description','Type','Category','Customer / party','Status','Amount'],tx.map(t=>[fmtDate(t.date),t.description||'—',t.type||'—',t.category||'—',t.partyName||'—',t.paymentStatus||'paid',fmtMoney(t.amount)]),'No transactions recorded.')}</section>
  <section><h2>Invoices (${inv.length})</h2>${table(['Invoice #','Date','Customer','Status','Total'],inv.map(i=>[i.invoiceNumber||i.number||i._id||'—',fmtDate(i.date||i.createdAt),i.customer?.name||i.customerName||'—',i.status||'—',fmtMoney(i.total)]),'No invoices recorded.')}</section>
  <section><h2>Items & inventory (${prod.length})</h2>${table(['Item','SKU','Category','Stock','Purchase price','Selling price','Low-stock alert'],prod.map(p=>[p.name||'—',p.sku||'—',p.category||'—',p.stock??0,fmtMoney(p.buyPrice),fmtMoney(p.sellPrice),p.lowStockAt??'—']),'No items recorded.')}</section>
  <section><h2>Stock movements (${mov.length})</h2>${table(['Date','Item','Movement','Quantity','Reason'],mov.map(m=>[fmtDate(m.date||m.createdAt),m.productName||m.name||m.product?.name||m.productId||'—',m.type||'—',m.quantity??'—',m.reason||'—']),'No stock movements recorded.')}</section>`;
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>Savro Business Data Export</title><style>body{font:12px Arial,sans-serif;color:#172033;margin:24px}h1{font-size:24px;margin-bottom:4px}h2{font-size:16px;margin:24px 0 8px;page-break-after:avoid}p{color:#5b6474}.meta{font-size:11px;color:#687386;margin-bottom:20px}table{width:100%;border-collapse:collapse;margin:8px 0 18px;table-layout:fixed;overflow-wrap:anywhere}th,td{border:1px solid #d9dee7;padding:6px;text-align:left;vertical-align:top}th{background:#f0f3f8}section{page-break-inside:auto}tr{page-break-inside:avoid}@media print{body{margin:12mm}button{display:none}h2{page-break-after:avoid}}.printbar{margin:16px 0;padding:10px 14px;border:0;border-radius:6px;background:#111827;color:white;cursor:pointer}</style></head><body><h1>${escHtml(bp.businessName||profile.businessName||'Savro')} — Business Data Export</h1><div class="meta">Generated ${escHtml(new Date().toLocaleString('en-IN'))}. Keep this report private; it may contain customer and financial information.</div><button class="printbar" onclick="window.print()">Print / Save as PDF</button>${sections}<script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`;
  printWindow.document.open();printWindow.document.write(html);printWindow.document.close();toast('Printable report prepared. Choose a printer or “Save as PDF”.');
 }catch(e){printWindow.close();toast(e.message||'Could not prepare printable report',true)}
}

async function renderSubscriptions(){
 const plans=await api('/api/plans');
 const active=state.user.subscriptionPlan;
 const selectedPlanId=state.user.selectedPlanId;
 const status=String(state.user.subscriptionStatus||'').toLowerCase();
 const pending=status==='pending_payment';
 const paidExpired=Boolean(state.user.subscriptionExpired);
 const endDate=state.user.subscriptionEndsAt?new Date(state.user.subscriptionEndsAt):null;
 const paidAccess=['active','cancelled'].includes(status)&&(!state.user.subscriptionEndsAt?status==='active':(!Number.isNaN(endDate.getTime())?endDate.getTime()>Date.now():status==='active'));
 const notices=`${status==='trial'&&!state.user.trialExpired?`<div class="notice">✨ You're on a free trial with ${state.user.trialDaysRemaining} day(s) remaining. No payment method is required during your trial.</div>`:''}${state.user.trialExpired?`<div class="notice bad">Your free trial has ended. Your records remain available in read-only mode. Choose a paid plan to resume editing.</div>`:''}${paidExpired?`<div class="notice bad">Your paid subscription has expired. Your records remain safe in read-only mode. Choose a plan to restore editing.</div>`:''}${status==='past_due'?`<div class="notice bad">Razorpay reported a failed recurring payment. Your workspace is read-only while the payment needs attention. Check Razorpay’s payment notification for recovery steps, or contact SAVRO support.</div>`:''}${pending?`<div class="notice bad">You've selected ${esc(active||'a paid plan')}. Your payment is awaiting confirmation. Your workspace remains read-only until the subscription is activated.</div>`:''}${status==='cancelled'&&!paidExpired&&state.user.subscriptionEndsAt?`<div class="notice">Your subscription is scheduled to end on ${new Date(state.user.subscriptionEndsAt).toLocaleDateString()}. Your paid access remains available until then.</div>`:''}`;
 const cards=plans.map((p,i)=>{
  const period=String(p.period||'monthly').toLowerCase();
  const isCurrent=Boolean(selectedPlanId&&selectedPlanId===p._id)&&paidAccess;
  const isPending=Boolean(selectedPlanId&&selectedPlanId===p._id)&&pending;
  const cycle=period==='yearly'?'year':'month';
  const label=isCurrent?'Current plan':isPending?'Selected · payment pending':`Choose ${esc(p.name)}`;
  const disabled=paidAccess||isPending;
  return `<article class="plan-card ${i===1?'featured':''}">${i===1?'<span class="tag">MOST POPULAR</span>':''}<span class="eyebrow">${period==='yearly'?'YEARLY':'MONTHLY'}</span><h3>${esc(p.name)}</h3><div class="price">${money(p.price)}<span>/ ${cycle}</span></div><ul>${([...((p.features||[])),...(['Business','Pro'].includes(p.name)?['Barcode POS billing · scanner + camera']:[])]).map(f=>`<li>${esc(f)}</li>`).join('')}</ul><button class="${isCurrent||isPending?'secondary-btn':'primary-btn'}" type="button" ${disabled?'disabled':''} onclick="requestPaidPlan('${p._id}')">${label}</button></article>`;
 }).join('');
 $('#page').innerHTML=layoutHead('BILLING','Plans that scale with you','Review your plan and subscription status.')+notices+`<div class="plans">${cards}</div><div class="panel" style="margin-top:15px"><div class="panel-head"><div><span class="eyebrow">YOUR BILLING</span><h3>${esc(active||(status==='trial'?'30-day free trial':'No active paid plan'))}</h3></div><span class="badge ${status==='active'?'green':status==='past_due'?'red':'amber'}">${esc(status)}</span></div><p style="font-size:11px;color:#7f899a">A successful monthly payment grants one month of access. A successful yearly payment grants one year. Automatic renewal depends on the recurring payment mandate authorised by the customer.</p></div>`;
}
window.requestPaidPlan=async id=>{
  try {
    if(!window.Razorpay)throw new Error('Secure checkout could not load. Refresh the page and try again.');
    const plans=await api('/api/plans');
    const chosen=plans.find(p=>p._id===id);
    if(!chosen)throw new Error('Plan is no longer available.');
    if(!state.user||state.user.role==='admin')throw new Error('Customer accounts are required to subscribe.');

    await api('/api/subscriptions/select',{method:'POST',body:JSON.stringify({planId:id})});
    const checkout=await api('/api/subscriptions/create',{method:'POST',body:JSON.stringify({planId:id})});
    if(!checkout.subscriptionId||!checkout.keyId)throw new Error('Checkout could not be prepared. Please contact support.');

    const options={
      key:checkout.keyId,
      subscription_id:checkout.subscriptionId,
      name:'Savro',
      description:`${chosen.name} ${chosen.period==='yearly'?'yearly':'monthly'} subscription`,
      prefill:{
        name:state.user.name||'',
        email:state.user.email||''
      },
      theme:{color:'#0b1220'},
      // Desktop UPI checkout should use QR, not the deprecated Collect flow.
      config:{
        display:{
          hide:[
            {
              method:'upi',
              flows:['collect']
            }
          ]
        }
      },
      handler:async response=>{
        try {
          await api('/api/subscriptions/verify',{
            method:'POST',
            body:JSON.stringify({
              razorpay_payment_id:response.razorpay_payment_id,
              razorpay_subscription_id:response.razorpay_subscription_id,
              razorpay_signature:response.razorpay_signature
            })
          });

          // The signed Checkout response can arrive just before the webhook.
          // Refresh the account briefly so customers see access as soon as
          // Razorpay confirms the subscription, without manual admin action.
          let latestUser=null;
          for(let attempt=0;attempt<10;attempt++){
            const me=await api('/api/auth/me');
            latestUser=me.user;
            if(latestUser?.subscriptionStatus==='active')break;
            if(attempt<9)await new Promise(resolve=>setTimeout(resolve,1500));
          }
          if(latestUser)state.user=latestUser;
          showApp();
          if(state.user?.subscriptionStatus==='active'){
            toast(`${chosen.name} subscription activated. Your workspace is ready.`);
          }else{
            toast('Payment response verified. Razorpay is still confirming activation. Your workspace will unlock automatically when confirmation arrives.');
          }
        } catch(err) {
          toast(err.message||'Payment verification could not be completed. Contact support before trying again.',true);
        }
      }
    };

    const rzp=new window.Razorpay(options);
    rzp.on('payment.failed',response=>{
      const message=response&&response.error&&response.error.description;
      toast(message||'Payment failed. No paid access has been activated.',true);
    });
    rzp.open();
  } catch(err) {
    toast(err.message||'Could not start secure checkout',true);
  }
};
async function renderAdmin(){const [users,plans]=await Promise.all([api('/api/admin/users'),api('/api/admin/plans')]);$('#page').innerHTML=layoutHead('CONTROL CENTER','Admin panel','Manage customer access and your subscription catalogue.',`<button class="primary-btn" onclick="openPlan()">+ Add plan</button>`)+`<div class="admin-grid"><section class="panel table-panel"><div class="toolbar"><b>Customers</b><span class="badge gray">${users.length}</span></div><div class="table-wrap"><table><thead><tr><th>Business</th><th>User</th><th>Plan</th><th>Status</th><th></th></tr></thead><tbody>${users.map(u=>`<tr><td><b>${esc(u.businessName)}</b></td><td>${esc(u.name)}<small>${esc(u.email)}</small></td><td>${esc(u.subscriptionPlan||'Trial')}</td><td><span class="badge ${u.subscriptionStatus==='active'?'green':u.subscriptionStatus==='cancelled'?'red':'amber'}">${esc(u.subscriptionStatus)}</span></td><td><select onchange="adminStatus('${u._id}',this.value)"><option value="trial" ${u.subscriptionStatus==='trial'?'selected':''} disabled>trial · extend below</option><option ${u.subscriptionStatus==='active'?'selected':''}>active</option><option ${u.subscriptionStatus==='past_due'?'selected':''}>past_due</option><option ${u.subscriptionStatus==='cancelled'?'selected':''}>cancelled</option><option ${u.subscriptionStatus==='none'?'selected':''}>none</option><option ${u.subscriptionStatus==='pending_payment'?'selected':''}>pending_payment</option></select>${u.subscriptionStatus==='trial'?`<button class="action-link" onclick="extendTrial('${u._id}')">+30 days</button>`:''}</td></tr>`).join('')}</tbody></table></div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">PLANS</span><h3>Your pricing</h3></div></div>${plans.map(p=>`<div class="recent"><div><b>${esc(p.name)}</b><small>${money(p.price)} / ${p.period}</small></div><span class="badge ${p.active?'green':'gray'}">${p.active?'Live':'Hidden'}</span></div>`).join('')}</section></div>`}
window.adminStatus=async(id,status)=>{try{await api('/api/admin/users/'+id+'/status',{method:'PATCH',body:JSON.stringify({subscriptionStatus:status})});toast('User status updated')}catch(e){toast(e.message,true)}}
window.extendTrial=async id=>{try{const d=await api('/api/admin/users/'+id+'/extend-trial',{method:'POST',body:JSON.stringify({days:30})});toast(d.message||'Trial extended by 30 days');await renderAdmin()}catch(e){toast(e.message,true)}}
window.openPlan=()=>{openModal(`<h3>Create pricing plan</h3><form id="planForm" class="form-grid"><label>Name<input name="name" placeholder="Business" required></label><label>Price / month<input name="price" type="number" min="1" required></label><label style="grid-column:1/-1">Features<input name="features" placeholder="Unlimited invoices, Inventory, Reports"></label><button class="primary-btn" style="grid-column:1/-1">Create plan</button></form>`);$('#planForm').onsubmit=async e=>{e.preventDefault();const o=Object.fromEntries(new FormData(e.target));o.features=o.features.split(',').map(x=>x.trim()).filter(Boolean);try{await api('/api/admin/plans',{method:'POST',body:JSON.stringify(o)});closeModal();toast('Plan created');renderAdmin()}catch(err){toast(err.message,true)}}}

// Global workspace search: searches the signed-in user's invoices, transactions, and products.
(function setupGlobalSearch(){
  const input = document.getElementById('globalSearch');
  if (!input) return;
  const shell = input.closest('.search');
  if (!shell) return;
  shell.style.position = 'relative';
  const panel = document.createElement('div');
  panel.id = 'globalSearchResults';
  panel.setAttribute('role','listbox');
  panel.style.cssText = 'display:none;position:absolute;top:calc(100% + 9px);right:0;width:min(430px,90vw);max-height:420px;overflow:auto;background:#fff;border:1px solid #e4e7ec;border-radius:14px;box-shadow:0 18px 48px rgba(16,24,40,.18);z-index:1000;padding:7px;color:#101828';
  shell.appendChild(panel);
  let timer = null, requestNo = 0;
  const norm = v => String(v ?? '').toLocaleLowerCase().trim();
  const close = () => { panel.style.display='none'; };
  const destination = {invoice:'sales',transaction:'transactions',product:'inventory'};
  function renderResults(items, query){
    if (!items.length) {
      panel.innerHTML = `<div style="padding:15px 12px;color:#667085;font-size:12px">No matching records found for “${esc(query)}”.</div>`;
      panel.style.display='block'; return;
    }
    panel.innerHTML = `<div style="padding:8px 10px 6px;color:#667085;font-size:10px;font-weight:800;letter-spacing:.08em">SEARCH RESULTS · ${items.length}</div>` + items.map((it,i)=>`<button type="button" data-result-index="${i}" style="display:flex;width:100%;gap:10px;align-items:center;text-align:left;padding:10px;border:0;border-radius:9px;background:transparent;cursor:pointer;color:#101828"><span style="width:34px;height:34px;flex:none;display:grid;place-items:center;background:#f2f4f7;border-radius:10px;font-size:15px">${it.type==='invoice'?'▤':it.type==='transaction'?'↕':'▦'}</span><span style="min-width:0;flex:1"><b style="display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.title)}</b><small style="display:block;margin-top:3px;color:#667085;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.subtitle)}</small></span><span style="font-size:9px;color:#667085;background:#f2f4f7;border-radius:20px;padding:4px 7px">${it.type==='invoice'?'Invoice':it.type==='transaction'?'Transaction':'Inventory'}</span></button>`).join('');
    panel.querySelectorAll('[data-result-index]').forEach(btn=>{
      btn.addEventListener('mouseenter',()=>btn.style.background='#f8fafc');
      btn.addEventListener('mouseleave',()=>btn.style.background='transparent');
      btn.addEventListener('click',async()=>{
        const item=items[Number(btn.dataset.resultIndex)];
        input.value=''; close();
        state.page=destination[item.type];
        $$('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.page===state.page));
        await render();
        const rows=Array.from(document.querySelectorAll('#page tbody tr'));
        const needle=norm(item.title);
        const row=rows.find(r=>norm(r.innerText||r.textContent).includes(needle));
        if(row){row.style.outline='2px solid #8b7cf6';row.style.outlineOffset='-2px';row.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>{row.style.outline='';row.style.outlineOffset=''},2600)}
      });
    });
    panel.style.display='block';
  }
  async function search(query, id){
    if(id!==requestNo)return;
    if(query.length<2){close();return;}
    panel.innerHTML='<div style="padding:14px 12px;color:#667085;font-size:12px">Searching invoices, transactions and inventory…</div>';
    panel.style.display='block';
    try{
      const [invoices,transactions,products]=await Promise.all([
        api('/api/invoices'), api('/api/transactions'), api('/api/products')
      ]);
      if(id!==requestNo)return;
      const results=[];
      (Array.isArray(invoices)?invoices:[]).forEach(i=>{
        const title=String(i.number||'Invoice');
        const customer=String(i.customer?.name||'');
        const text=norm([title,customer,i.customer?.phone,i.customer?.email,i.status,i.total].join(' '));
        if(text.includes(query))results.push({type:'invoice',title,subtitle:`${customer||'Customer not specified'} · ${String(i.status||'unpaid')} · ${money(i.total)}`});
      });
      (Array.isArray(transactions)?transactions:[]).forEach(t=>{
        const title=String(t.description||'Transaction');
        const party=String(t.partyName||'');
        const text=norm([title,party,t.category,t.type,t.paymentStatus,t.amount,t.date].join(' '));
        if(text.includes(query))results.push({type:'transaction',title,subtitle:`${party?party+' · ':''}${t.type==='income'?'Income':'Expense'} · ${money(t.amount)} · ${t.paymentStatus||'recorded'}`});
      });
      (Array.isArray(products)?products:[]).forEach(p=>{
        const title=String(p.name||'Product');
        const text=norm([title,p.sku,p.category,p.stock,p.buyPrice,p.sellPrice].join(' '));
        if(text.includes(query))results.push({type:'product',title,subtitle:`${p.sku?`SKU ${p.sku} · `:''}${p.category||'Uncategorized'} · ${Number(p.stock)||0} in stock`});
      });
      renderResults(results.slice(0,20),query);
    }catch(err){
      if(id!==requestNo)return;
      panel.innerHTML=`<div style="padding:14px 12px;color:#b42318;font-size:12px">Search couldn't load records. ${esc(err.message||'Please try again.')}</div>`;
      panel.style.display='block';
    }
  }
  input.addEventListener('input',()=>{
    clearTimeout(timer); const query=norm(input.value); const id=++requestNo;
    if(query.length<2){close();return;}
    timer=setTimeout(()=>search(query,id),250);
  });
  input.addEventListener('focus',()=>{if(norm(input.value).length>=2 && panel.innerHTML)panel.style.display='block'});
  input.addEventListener('keydown',event=>{if(event.key==='Escape'){input.value='';requestNo++;close();input.blur()}else if(event.key==='Enter'){const first=panel.querySelector('[data-result-index="0"]');if(first){event.preventDefault();first.click()}}});
  document.addEventListener('click',event=>{if(!shell.contains(event.target))close()});
})();
loadSignupPlans();
boot();
