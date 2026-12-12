(() => {
 const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),pairCode=params.get('pair');
 const DEVICE_KEY='savro_mobile_scanner_device_token',PAIR_KEY='savro_mobile_scanner_pair_code';let scanner=null,running=false,lastCode='',lastAt=0,valid=false,statusTimer=null,reconnectTimer=null,scanAudio=null,restartWanted=false;
 const deviceToken=()=>localStorage.getItem(DEVICE_KEY);
 function unlockAudio(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;scanAudio=scanAudio||new C();if(scanAudio.state==='suspended')scanAudio.resume().catch(()=>{})}catch{}}
 function beep(){try{unlockAudio();if(!scanAudio)return;const now=scanAudio.currentTime,o=scanAudio.createOscillator(),g=scanAudio.createGain();o.type='sine';o.frequency.value=880;g.gain.setValueAtTime(.32,now);g.gain.exponentialRampToValueAtTime(.001,now+.22);o.connect(g);g.connect(scanAudio.destination);o.start(now);o.stop(now+.23)}catch{}}
 const SAVRO_API_BASE='https://savro.thedigitalstorefront.online';
function savroApiUrl(url){return /^https?:\/\//i.test(String(url))?String(url):new URL(String(url),SAVRO_API_BASE).toString()}
async function api(url,options={}){const t=deviceToken();const r=await fetch(savroApiUrl(url),{...options,headers:{'Content-Type':'application/json',...(t?{Authorization:`Bearer ${t}`}:{ }),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(d.message||'Could not connect to SAVRO.');e.status=r.status;throw e}return d}
 function status(msg,connected=false,reconnecting=false){$('sessionStatus').textContent=msg;$('connectionText').textContent=connected?'Connected':reconnecting?'Reconnecting…':'Disconnected';$('connectionText').dataset.state=connected?'connected':reconnecting?'reconnecting':'disconnected'}
 function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2400)}
 async function pairIfNeeded(){
  const savedPairCode=localStorage.getItem(PAIR_KEY)||'';
  const effectivePairCode=pairCode||savedPairCode;
  if(deviceToken()){
   if(pairCode&&savedPairCode&&savedPairCode!==pairCode){
    await api('/api/pos/scanner/device/unpair',{method:'POST',body:'{}'}).catch(()=>{});
    localStorage.removeItem(DEVICE_KEY);
   }else{
    try{return await api('/api/pos/scanner/device')}
    catch(e){
     // Keep credentials on temporary network/server errors. Only recover a lost or revoked token.
     if(e.status!==401)throw e;
     localStorage.removeItem(DEVICE_KEY);
    }
   }
  }
  if(!effectivePairCode)throw new Error('This phone is not paired. Ask the owner to show the business QR code.');
  const d=await api('/api/pos/scanner/pair',{method:'POST',body:JSON.stringify({pairingCode:effectivePairCode,deviceName:(navigator.userAgent.match(/Android|iPhone|iPad/i)||['Mobile phone'])[0]+' scanner'})});
  localStorage.setItem(DEVICE_KEY,d.token);
  localStorage.setItem(PAIR_KEY,effectivePairCode);
  return d
 }
 async function validate(){try{status('Connecting to business scanner…',false,true);const d=await pairIfNeeded();valid=true;$('startCamera').disabled=false;status(`Paired with ${d.ownerName||'business'} · ready to scan.`,true);if(!statusTimer)statusTimer=setInterval(checkConnection,20000);if(!running)await start();return true}catch(e){valid=false;$('startCamera').disabled=true;status(e.message,false,false);toast(e.message);return false}}
 async function checkConnection(){if(!deviceToken())return validate();try{const d=await api('/api/pos/scanner/device');valid=true;const pcSeen=d.pcLastSeenAt?new Date(d.pcLastSeenAt).getTime():0;status(pcSeen&&Date.now()-pcSeen<45000?'Connected · ready to scan.':'Paired · waiting for billing PC.',!!(pcSeen&&Date.now()-pcSeen<45000))}catch(e){valid=false;status(e.message,false,true);if(e.message.toLowerCase().includes('unpaired')||e.message.toLowerCase().includes('subscription')){localStorage.removeItem(DEVICE_KEY);localStorage.removeItem(PAIR_KEY);$('startCamera').disabled=true}}}
 async function sendBarcode(raw){const code=String(raw||'').trim(),now=Date.now();if(!code||(code===lastCode&&now-lastAt<1800)||now-lastAt<700)return;lastCode=code;lastAt=now;$('lastBarcode').textContent=code;$('scanFeedback').textContent='Sending barcode to PC…';try{await api('/api/pos/scanner/device/scans',{method:'POST',body:JSON.stringify({barcode:code})});$('scanFeedback').textContent='Sent to business checkout ✓';beep();if(navigator.vibrate)navigator.vibrate(50)}catch(e){$('scanFeedback').textContent=e.message;toast(e.message)}}
 async function start(){if(!valid)return;unlockAudio();try{if(!window.Html5Qrcode)throw new Error('Camera library did not load. Refresh this page.');scanner=scanner||new Html5Qrcode('reader');const cams=await Html5Qrcode.getCameras();if(!cams.length)throw new Error('No camera found.');const rear=cams.find(c=>/back|rear|environment/i.test(c.label));await scanner.start(rear?.id||cams[cams.length-1].id,{fps:12,qrbox:{width:260,height:150},aspectRatio:1.7},sendBarcode,()=>{});running=true;restartWanted=true;$('startCamera').disabled=true;$('stopCamera').disabled=false;$('scanFeedback').textContent='Camera active. Point it at a product barcode.'}catch(e){toast(e.message);status(e.message)}}
 async function stop(manual=true){if(manual)restartWanted=false;if(scanner&&running){try{await scanner.stop();scanner.clear()}catch{}running=false}$('startCamera').disabled=!valid;$('stopCamera').disabled=true}
 async function resumeOnReturn(){if(document.visibilityState!=='visible')return;status('Reconnecting…',false,true);await checkConnection();if(!statusTimer)statusTimer=setInterval(checkConnection,20000);if(restartWanted&&valid&&!running){try{await start()}catch{}}}
 $('startCamera').addEventListener('click',()=>start());$('stopCamera').addEventListener('click',()=>stop(true));document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resumeOnReturn();else if(running)stop(false)});window.addEventListener('pageshow',resumeOnReturn);window.addEventListener('online',checkConnection);window.addEventListener('pagehide',()=>{if(statusTimer){clearInterval(statusTimer);statusTimer=null}if(reconnectTimer){clearInterval(reconnectTimer);reconnectTimer=null}if(running)scanner?.stop().then(()=>{running=false}).catch(()=>{running=false})});
 validate();
})();
