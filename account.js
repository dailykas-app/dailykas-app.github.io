/* DailyKas: akun, masa coba, langganan, dan sinkron */
(function(){
const CFG=window.DK,K='dailykas_acc',DAY=86400000;
let C={};try{C=JSON.parse(localStorage.getItem(K)||'{}')||{}}catch(e){}
const keep=()=>{try{localStorage.setItem(K,JSON.stringify(C))}catch(e){}};
const BK=()=>'dailykas_base_'+C.uid;
let base={};try{base=JSON.parse(localStorage.getItem(BK())||'{}')||{}}catch(e){}
const keepBase=()=>{try{localStorage.setItem(BK(),JSON.stringify(base))}catch(e){}};
let busy=false,again=false,tmr,err='',last=0,paket='bulanan';

/* ---------- server ---------- */
async function api(url,opt){
  const ac=new AbortController(),limit=setTimeout(()=>ac.abort(),10000);
  let r,j;
  try{r=await fetch(url,Object.assign({cache:'no-store',signal:ac.signal},opt));j=await r.json().catch(()=>null);if(ac.signal.aborted)throw new Error('TIMEOUT')}
  finally{clearTimeout(limit)}
  if(!r.ok){const e=new Error((j&&j.error&&(j.error.message||j.error))||('HTTP '+r.status));e.status=r.status;throw e}
  return j;
}
const auth=(op,body)=>api('https://identitytoolkit.googleapis.com/v1/accounts:'+op+'?key='+CFG.key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function token(){
  if(C.id&&Date.now()<C.exp)return C.id;
  const j=await api('https://securetoken.googleapis.com/v1/token?key='+CFG.key,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=refresh_token&refresh_token='+encodeURIComponent(C.rt)});
  C.id=j.id_token;C.rt=j.refresh_token;C.exp=Date.now()+(Number(j.expires_in)-60)*1000;keep();
  return C.id;
}
const url=async path=>CFG.db+'/dk/'+path+'.json?auth='+encodeURIComponent(await token());

/* ---------- masa aktif ---------- */
const until=()=>Math.max(C.start?C.start+CFG.hariCoba*DAY:0,C.until||0);
const now=()=>Math.max(Date.now(),C.seen||0);
const active=()=>!!C.rt&&until()>now();
const tgl=ms=>new Date(ms).toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
function status(){
  if(!active())return'Masa aktif habis';
  const n=Math.ceil((until()-now())/DAY);
  return premium()?'Premium sampai '+tgl(C.until):'Coba gratis · sisa '+n+' hari';
}
window.accStatus=status;
const premium=()=>!!C.until&&C.until>now();
/* bulatan di ikon setelan: merah = gratis, hijau = berlangganan */
window.accPro=premium;
function paintDot(){const d=document.getElementById('pdot');if(d)d.setAttribute('fill',premium()?'#1FB565':'#FF3B47')}
async function refreshSub(){
  const u=await url('sub/'+C.uid);
  let s=await api(u);
  if(!s){await api(u,{method:'PUT',body:JSON.stringify({email:C.email,name:C.name||'',start:{'.sv':'timestamp'}})});s=await api(u)}
  C.start=Number(s.start)||0;C.until=Number(s.until)||0;C.name=s.name||C.name||'';C.seen=Date.now();C.checked=Date.now();keep();
  paintName();
}

/* ---------- sinkron ---------- */
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v=='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
const keyOf=x=>String(x.id).replace(/\./g,'_');
function merge(remote){
  const rtx=(remote&&remote.tx)||{},rko=(remote&&remote.ko)||{},next={},patch={},rdel=(remote&&remote.del)||{};
  let changed=false;
  for(const k in rdel)if(!S.del[k]){S.del[k]=1;changed=true}
  const before=S.tx.length;
  S.tx=S.tx.filter(x=>!S.del[keyOf(x)]);
  const removed=S.tx.length<before;if(removed)changed=true;
  for(const k in S.del){if(rtx[k])patch['tx/'+k]=null;if(!rdel[k])patch['del/'+k]=true;next['del/'+k]='1'}
  const local=new Map(S.tx.map(x=>[keyOf(x),x]));
  for(const k of new Set([...local.keys(),...Object.keys(rtx)])){
    if(S.del[k])continue;
    const l=local.get(k),r=rtx[k],p='tx/'+k,ls=l&&canon(l),rs=r&&canon(r);
    if(l&&r){
      if(ls===rs)next[p]=ls;
      else if(ls!==base[p]){patch[p]=l;next[p]=ls}
      else{for(const f in l)delete l[f];Object.assign(l,r);next[p]=rs;changed=true}
    }else if(l){patch[p]=l;next[p]=ls}
    else{S.tx.push(r);next[p]=rs;changed=true}
  }
  for(const m of new Set([...Object.keys(S.ko),...Object.keys(rko),...Object.keys(base).filter(k=>k.startsWith('ko/')).map(k=>k.slice(3))])){
    const p='ko/'+m,l=Number(S.ko[m])||0,has=m in rko,r=Number(rko[m])||0,b=base[p];
    if(has&&l===r)next[p]=String(l);
    else if(b===undefined?l!==0:String(l)!==b){patch[p]=l;next[p]=String(l)}
    else if(has){S.ko[m]=r;next[p]=String(r);changed=true}
  }
  return{patch,next,changed,removed};
}
const send=(u,body)=>api(u,{method:'PATCH',body,keepalive:body.length<20000});
async function sync(){
  if(!active())return;
  if(busy){again=true;return}
  busy=true;
  try{
    const u=await url('data/'+C.uid),out={},sent={};
    for(const x of S.tx){const p='tx/'+keyOf(x),v=canon(x);if(base[p]!==v){out[p]=JSON.parse(v);sent[p]=v}}
    for(const k in S.del){const p='del/'+k;if(base[p]!=='1'){out[p]=true;out['tx/'+k]=null;sent[p]='1'}}
    if(Object.keys(out).length){await send(u,JSON.stringify(out));Object.assign(base,sent);keepBase()}
    const{patch,next,changed,removed}=merge(await api(u));
    if(removed&&dg.open&&dg.className=='rc')dg.close();
    const body=JSON.stringify(patch);
    if(changed){save();if(view!='catat'&&!dg.open){const y=scrollY;render();scrollTo(0,y)}}
    if(body!=='{}')await send(u,body);
    base=next;keepBase();err='';last=Date.now();
  }catch(e){
    err=!navigator.onLine?'Offline, menunggu internet':e.status==401||e.status==403?'Ditolak server':'Gagal sinkron, akan dicoba lagi';
    if(e.status==401||e.status==403)check();
  }finally{
    busy=false;
    if(again){again=false;soon()}
  }
}
const soon=()=>{clearTimeout(tmr);tmr=setTimeout(sync,0)};
async function check(){
  if(!C.rt)return;
  const lama=C.until||0;
  try{await refreshSub()}catch(e){if(/TOKEN_EXPIRED|USER_|INVALID_REFRESH/.test(e.message)){logout();return}}
  gate();
  if(C.until>lama&&premium())toast('Akun Premium aktif sampai '+tgl(C.until));
}
function logout(){C={email:C.email};keep();location.reload()}

/* ---------- tampilan ---------- */
const css=document.createElement('style');
css.textContent=`#gate{position:fixed;inset:0;z-index:9999;overflow:auto;background:#eaf3ff;color:#1d2433;padding:calc(env(safe-area-inset-top,0px) + 24px) 20px 32px;font-family:'Plus Jakarta Sans',system-ui,sans-serif}
#gate .box{max-width:400px;margin:0 auto;background:#fff;border-radius:24px;padding:22px 18px;box-shadow:0 10px 30px rgba(30,90,200,.12)}
#gate h2{margin:8px 0 6px;font-size:22px;text-align:center}#gate p{margin:6px 0;font-size:14px;text-align:center}
#gate img.ic{display:block;width:76px;height:76px;border-radius:20px;margin:0 auto}
#gate input[type=text],#gate input[type=email],#gate input[type=password]{display:block;width:100%;box-sizing:border-box;margin-top:10px;padding:14px;font:inherit;font-size:16px;color:#1d2433;background:#f4f8ff;border:1px solid #cfdcf2;border-radius:14px}
#gate button,#gate a.btn{display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:14px;font:inherit;font-weight:800;font-size:15px;text-align:center;text-decoration:none;border-radius:16px;border:2px solid #1668e0;background:#fff;color:#1668e0;cursor:pointer}
#gate .main{background:#1668e0;color:#fff}#gate a.btn.wa{background:#128c4a;border-color:#128c4a;color:#fff}
#gate .link{border:0;background:none;padding:6px;margin-top:8px;font-weight:700;font-size:14px}
#gate .pk{display:flex;gap:10px;align-items:center;margin-top:10px;padding:14px;border:2px solid #cfdcf2;border-radius:16px;font-weight:700}
#gate .pay{margin-top:12px;padding:14px;background:#f4f8ff;border-radius:16px;text-align:center;font-size:14px}#gate .pay b{display:block;font-size:20px}
#gate .msg{min-height:18px;color:#b3261e;font-weight:700}#gate a{color:#1668e0}`;
document.head.appendChild(css);
let screen='';
function show(name,html){
  let g=$('#gate');
  if(!g){g=document.createElement('div');g.id='gate';document.body.appendChild(g)}
  if(screen!==name){screen=name;g.scrollTop=0}
  g.innerHTML='<div class="box">'+html+'</div>';document.body.style.overflow='hidden';
  try{dg.close()}catch(e){}
}
function hide(){screen='';const g=$('#gate');if(g)g.remove();document.body.style.overflow=''}
const say=m=>{const e=$('#gmsg');if(e)e.textContent=m};
const head=(h,p)=>`<img class="ic" src="icon-192.png" alt=""><h2>${h}</h2><p>${p}</p>`;
const inp=(id,type,ph,val,ac)=>`<input id="${id}" type="${type}" placeholder="${ph}" value="${esc(val||'')}" autocomplete="${ac}" autocapitalize="${type=='text'?'words':'off'}">`;
function authScreen(mode){
  const daftar=mode=='daftar',lupa=mode=='lupa';
  show(mode,head(daftar?'Daftar DailyKas':lupa?'Lupa password':'Masuk ke DailyKas',daftar?'Coba gratis '+CFG.hariCoba+' hari.':lupa?'Kami kirim link ganti password ke email Anda.':'Catat keuangan, tersimpan di akun Anda.')+
   (daftar?inp('gn','text','Nama Anda','','name'):'')+inp('ge','email','Email',C.email,'email')+(lupa?'':inp('gp','password',daftar?'Password (minimal 6 karakter)':'Password','',daftar?'new-password':'current-password'))+
   `<p class="msg" id="gmsg" role="status"></p><button class="main" data-g="${lupa?'kirim':daftar?'buat':'masuk'}">${lupa?'Kirim link':daftar?'Daftar':'Masuk'}</button>`+
   (mode=='masuk'?'<button data-g="ke-daftar">Daftar akun baru</button><button class="link" data-g="ke-lupa">Lupa password?</button>':'<button class="link" data-g="ke-masuk">Sudah punya akun? Masuk</button>')+
   '<p><a href="privacy.html">Kebijakan privasi</a></p>');
}
function waLink(){
  const teks='Halo, saya sudah bayar DailyKas paket '+(paket=='tahunan'?'Tahunan':'Bulanan')+'. Email saya: '+C.email;
  return'https://wa.me/'+CFG.whatsapp+'?text='+encodeURIComponent(teks);
}
function payScreen(early){
  if(!early&&!C.checked)return show('tunggu',head('Akun belum bisa dicek','Pastikan internet menyala, lalu coba lagi. Masa coba Anda belum dihitung.')+'<p class="msg" id="gmsg" role="status"></p><button class="main" data-g="cek">Coba lagi</button><button class="link" data-g="keluar">Keluar dari akun</button>');
  const pk=(v,n,h,x)=>`<label class="pk"><input type="radio" name="pk" value="${v}" ${paket==v?'checked':''}><span>${n}: ${rp(h)}${x}</span></label>`;
  const save_=CFG.bulanan*12-CFG.tahunan;
  show(early?'bayar':'kunci',head(early?'Perpanjang langganan':(C.until?'Masa langganan sudah habis':'Masa coba sudah habis'),early?status():'Berlangganan untuk lanjut memakai DailyKas. Catatan Anda <b>tetap tersimpan</b>.')+
   pk('bulanan','Bulanan',CFG.bulanan,'')+pk('tahunan','Tahunan',CFG.tahunan,save_>0?' (hemat '+rp(save_)+')':'')+
   `<div class="pay">Bayar ke ${esc(CFG.metode)}<b>${esc(CFG.nomor)}</b>a.n. ${esc(CFG.atasNama)}</div>
   <a class="btn wa" id="gwa" href="${waLink()}" target="_blank" rel="noopener">Kirim Bukti Bayar via WhatsApp</a>
   <p>Akun diaktifkan setelah pembayaran dicek.</p><p style="font-size:12px">Bantuan: ${esc(CFG.email)}</p>`+
   `<button class="link" data-g="${early?'tutup':'keluar'}">${early?'Tutup':'Keluar'}</button>`);
}
function gate(){
  paintDot();
  if(!C.rt){if(!['masuk','daftar','lupa'].includes(screen))authScreen('masuk');return}
  if(active()){if(screen&&screen!='bayar')hide()}
  else if(screen!=(C.checked?'kunci':'tunggu'))payScreen(false);
}
function paintName(){const n=$('.nm');if(n)n.textContent=C.name||'';paintDot()}

async function enter(j,name){
  C={uid:j.localId,email:j.email,id:j.idToken,rt:j.refreshToken,exp:Date.now()+(Number(j.expiresIn)-60)*1000,name:name||j.displayName||''};
  keep();
  try{await refreshSub()}catch(e){}
  try{sessionStorage.setItem('dk_in','1')}catch(e){}
  location.reload();
}
const why=m=>/EMAIL_EXISTS/.test(m)?'Email sudah terdaftar. Silakan masuk.':/WEAK_PASSWORD/.test(m)?'Password minimal 6 karakter.':/INVALID_EMAIL/.test(m)?'Format email salah.':/PASSWORD|EMAIL|CREDENTIAL/.test(m)?'Email atau password salah.':/TOO_MANY/.test(m)?'Terlalu sering dicoba. Tunggu sebentar.':'Gagal terhubung. Cek internet lalu coba lagi.';
const val=id=>($('#'+id)||{}).value||'';

document.addEventListener('change',e=>{if(e.target.name=='pk'){paket=e.target.value;const a=$('#gwa');if(a)a.href=waLink()}});
document.addEventListener('keydown',e=>{if(e.key=='Enter'&&e.target.closest&&e.target.closest('#gate')){const b=$('#gate .main');if(b)b.click()}});
document.addEventListener('click',async e=>{
  if(!e.target.closest)return;
  if(e.target.closest('[data-a="syn"]'))return account();
  if(e.target.closest('#lo'))return lockId()?lockNow():dlg(`<h3>Keluar dari akun?</h3><p class="sm" style="margin:0 0 14px">Catatan tetap tersimpan.</p><div class="bt"><button class="b1" data-a="cl">Batal</button><button class="b2" data-g="keluar">Keluar</button></div>`);
  const b=e.target.closest('[data-g]');if(!b)return;
  const g=b.dataset.g;
  if(g.startsWith('ke-'))return authScreen(g.slice(3));
  if(g=='keluar'){if(active())await sync();return logout()}
  if(g=='tutup'){hide();return}
  if(g=='bayar'){dg.close();return payScreen(true)}
  if(g=='kunci')return lockToggle();
  if(g=='hapus')return dlg(`<h3>Hapus akun?</h3><p class="sm" style="margin:0 0 10px">Akun dan semua catatan di server dihapus permanen.</p><div class="fr"><div style="flex:1"><label>Password</label><input id="hp" type="password"></div></div><div class="bt"><button class="b1" data-a="cl">Batal</button><button class="b2" data-g="hapus2">Hapus</button></div>`);
  if(g=='hapus2'){
    b.disabled=true;
    try{
      const j=await auth('signInWithPassword',{email:C.email,password:val('hp'),returnSecureToken:true});
      C.id=j.idToken;C.exp=Date.now()+60000;
      await api(await url('data/'+C.uid),{method:'DELETE'});
      await auth('delete',{idToken:j.idToken});
      localStorage.removeItem(STORE);localStorage.removeItem(LK());localStorage.removeItem(BK());C={};keep();location.reload();
    }catch(x){b.disabled=false;toast(why(x.message))}
    return}
  if(g=='cek'){b.disabled=true;say('Mengecek...');await check();if(active()){hide();render();soon()}else{payScreen(false);say(C.checked?'Belum aktif. Coba lagi setelah dikonfirmasi penjual.':'Masih belum bisa. Coba lagi nanti.')}return}
  const email=val('ge').trim(),pass=val('gp'),name=val('gn').trim().slice(0,40);
  if(!email||(g!='kirim'&&!pass)||(g=='buat'&&!name))return say('Semua kolom harus diisi.');
  b.disabled=true;say('Sebentar...');
  try{
    if(g=='masuk')await enter(await auth('signInWithPassword',{email,password:pass,returnSecureToken:true}));
    else if(g=='buat')await enter(await auth('signUp',{email,password:pass,returnSecureToken:true}),name);
    else{await auth('sendOobCode',{requestType:'PASSWORD_RESET',email});b.disabled=false;say('Kalau email terdaftar, link sudah dikirim. Cek juga folder Spam.')}
  }catch(x){b.disabled=false;say(why(x.message))}
});
function account(){
  if(C.rt&&Date.now()-(C.checked||0)>5000)check();
  dlg(`<h3>Akun & Langganan</h3><p class="sm" style="margin:0 0 4px">${esc(C.email)}</p><p style="margin:0 0 14px;font-weight:800">${esc(status())}</p>
  ${bio||lockId()?`<div class="bt s" style="margin-bottom:8px"><button class="b1" data-g="kunci">Kunci sidik jari / wajah: ${lockId()?'Nyala':'Mati'}</button></div>`:''}
  <div class="bt"><button class="b1" data-a="cl">Tutup</button><button class="b2" data-g="bayar">Berlangganan</button></div>
  <p class="sm" style="text-align:center;margin:14px 0 0"><a href="privacy.html">Privasi</a> · <button data-g="hapus" style="border:0;background:none;color:inherit;font:inherit;text-decoration:underline">Hapus akun</button></p>`);
}
/* ---------- kunci sidik jari / wajah (opsional, per HP) ---------- */
const LK=()=>'dailykas_lock_'+C.uid;
const lockId=()=>{try{return localStorage.getItem(LK())}catch(e){return null}};
const rnd=()=>crypto.getRandomValues(new Uint8Array(32));
const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u))),unb=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
let bio=false,hid=0;
const verify=()=>navigator.credentials.get({publicKey:{challenge:rnd(),allowCredentials:[{type:'public-key',id:unb(lockId()),transports:['internal']}],userVerification:'required',timeout:60000}});
async function lockToggle(){
  try{
    if(lockId()){await verify();localStorage.removeItem(LK());toast('Kunci dimatikan')}
    else{
      const c=await navigator.credentials.create({publicKey:{challenge:rnd(),rp:{name:'DailyKas'},user:{id:new TextEncoder().encode(C.uid),name:C.email,displayName:C.name||C.email},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'},timeout:60000}});
      localStorage.setItem(LK(),b64(c.rawId));toast('Kunci dinyalakan');
    }
    account();
  }catch(e){toast('Dibatalkan atau tidak dikenali')}
}
async function unlock(quiet){
  try{await verify();const l=$('#lock');if(l)l.remove()}catch(x){const m=$('#lmsg');if(m&&!quiet)m.textContent='Tidak dikenali. Coba lagi.'}
}
function lockNow(auto){
  if(!C.rt||!lockId()||$('#lock'))return;
  try{dg.close()}catch(e){}
  try{document.activeElement.blur()}catch(e){}
  const l=document.createElement('div');l.id='lock';
  l.innerHTML='<img src="icon-192.png" alt=""><h2>DailyKas</h2><button id="ubio">Buka dengan sidik jari / wajah</button><p id="lmsg" role="status"></p><button id="upass">Masuk pakai password</button>';
  document.body.appendChild(l);
  if(auto===true)unlock(true); /* sebagian HP (iPhone) tetap perlu tekan tombol */
}
css.textContent+=`#lock{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;background:#eaf3ff;color:#1d2433;text-align:center;font-family:'Plus Jakarta Sans',system-ui,sans-serif}
#lock img{width:76px;height:76px;border-radius:20px}#lock h2{margin:14px 0 18px;font-size:22px}#lock p{min-height:20px;margin:8px 0;color:#b3261e;font-weight:700;font-size:14px}
#lock button{font:inherit;font-weight:800;cursor:pointer}#ubio{width:100%;max-width:340px;padding:15px;border:0;border-radius:16px;background:#1668e0;color:#fff;font-size:15px}#upass{border:0;background:none;color:#1668e0;font-size:14px}`;
document.addEventListener('click',async e=>{
  if(!e.target.closest)return;
  if(e.target.closest('#ubio'))unlock();
  else if(e.target.closest('#upass'))logout();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)hid=Date.now();else{if(hid&&Date.now()-hid>60000)lockNow(true);hid=0}});
if(window.PublicKeyCredential)PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(v=>{bio=v}).catch(()=>{});
let justIn=false;try{justIn=!!sessionStorage.getItem('dk_in');sessionStorage.removeItem('dk_in')}catch(e){}
if(!justIn)lockNow(true);

paintName();gate();
addEventListener('dk-save',()=>{if(active())soon()});
const wake=()=>{if(document.hidden)return;gate();if(C.rt&&(!C.checked||Date.now()-C.checked>60000||!active()))check().then(soon);else soon()};
document.addEventListener('visibilitychange',wake);addEventListener('online',wake);addEventListener('focus',wake);addEventListener('pagehide',sync);
setInterval(()=>{if(!document.hidden){if(C.rt){C.seen=now();keep();if(Date.now()-(C.checked||0)>30000)check()}gate();sync()}},5000);
if(C.rt)check().then(soon);
setInterval(()=>{if(!document.hidden&&C.rt&&!active())check().then(()=>{if(active()){render();soon()}})},10000);
})();
