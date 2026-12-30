var sb = supabase.createClient('https://qhpawhbumvrdtfxiwinz.supabase.co','sb_publishable_dM9TW2UePXyeNqCszB7rZg_ZxlqMJaT');
var allData=[],filtered=[],curPage=1,PER=24,perPage=24,viewMode='cards',pf='all',editId=null,iC='',iF='';
var ABBREV={'ads':'afriquedusud','pdg':'galles','nz':'nouvellezelande'};
var impFiles=[],impRes=[],impTabCur='all';

/* ===== UTILITAIRES (perf) ===== */
// Chargement à la demande des grosses librairies : la page s'ouvre sans attendre ~1 Mo de JS
var _LIBS={
  xlsx:{test:function(){return window.XLSX;},js:['js/vendor/xlsx-0.20.3.full.min.js'] /* fichier officiel cdn.sheetjs.com, hébergé ici ; ne pas revenir à 0.18.5 (faille) */},
  leaflet:{test:function(){return window.L&&window.L.map;},css:['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'],js:['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js']}
};
var _libP={};
function loadLib(name){
  var d=_LIBS[name];if(d.test())return Promise.resolve();
  if(_libP[name])return _libP[name];
  (d.css||[]).forEach(function(h){var l=document.createElement('link');l.rel='stylesheet';l.href=h;document.head.appendChild(l);});
  _libP[name]=Promise.all(d.js.map(function(src){return new Promise(function(ok,ko){
    var sc=document.createElement('script');sc.src=src;sc.onload=ok;sc.onerror=function(){delete _libP[name];ko(new Error('Chargement impossible : '+name));};document.head.appendChild(sc);
  });}));
  return _libP[name];
}
function withLib(name,fn){return function(){var a=arguments,t=this;return loadLib(name).then(function(){return fn.apply(t,a);}).catch(function(e){toast('&#10060; '+(e.message||e)+' (connexion ?)');});};}
function debounce(fn,ms){var t;return function(){var a=arguments,c=this;clearTimeout(t);t=setTimeout(function(){fn.apply(c,a);},ms);};}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
// Pagination compacte : 1 … 4 5 [6] 7 8 … 40  (toutes les pages restent accessibles)
function pagHTML(cur,tot,fn){
  if(tot<=1)return'';
  var h='<button class="pgb" aria-label="Page pr&#233;c&#233;dente" onclick="'+fn+'('+(cur-1)+')" '+(cur===1?'disabled':'')+'>&#8249;</button>';
  var set={1:1};set[tot]=1;for(var i=cur-2;i<=cur+2;i++)if(i>=1&&i<=tot)set[i]=1;
  var last=0;Object.keys(set).map(Number).sort(function(a,b){return a-b;}).forEach(function(i){
    if(i-last>1)h+='<span class="pg-gap">&#8230;</span>';
    h+='<button class="pgb'+(i===cur?' on':'')+'" onclick="'+fn+'('+i+')">'+i+'</button>';last=i;
  });
  return h+'<button class="pgb" aria-label="Page suivante" onclick="'+fn+'('+(cur+1)+')" '+(cur===tot?'disabled':'')+'>&#8250;</button>';
}
// Menu « Outils » : ferme le menu puis lance l'action
function menuGo(btn,fn){var d=btn.closest('details');if(d)d.open=false;fn();}
document.addEventListener('click',function(e){document.querySelectorAll('details.menu[open]').forEach(function(d){if(!d.contains(e.target))d.open=false;});});
// Carte de programme (vue cartes France + Club)
// Vignettes (stockage : programmes/vignettes/<nom du scan>.jpg) : grilles, Mur et accueil.
// Pas encore de vignette : le scan d'origine s'affiche à la place. La fiche et le zoom gardent toujours le scan complet.
function vigUrl(u){var i=String(u||'').lastIndexOf('/programmes/');return i<0?u:u.slice(0,i)+'/programmes/vignettes/'+u.slice(i+12).split('?')[0].split('/').pop()+'.jpg';}
function vigImg(u){return'<img src="'+esc(vigUrl(u))+'" data-o="'+esc(u)+'" loading="lazy" decoding="async" alt="" onerror="this.onerror=null;this.src=this.dataset.o">';}
async function storeVig(dataUrl,path){
  try{var b=await shrinkImage(dataUrl,720,0.72);if(b)await sb.storage.from('programmes').upload('vignettes/'+path+'.jpg',b,{contentType:'image/jpeg',upsert:true,cacheControl:'2592000'});}catch(e){}
}
function cardHTML(m,club){
  var img=m.image_couverture?vigImg(m.image_couverture):'<span class="ni">'+(club?'&#127942;':'&#127945;')+'</span>';
  var bp=m.sans_programme?'<span class="bp s">Sans programme</span>':(m.programme?'<span class="bp y">Poss&#233;d&#233;</span>':_recu(m)?'<span class="bp r">En cours de r&#233;ception</span>':'<span class="bp n">Manquant</span>');
  var tag=(club||m.categorie==='club')?'<span class="c-tag">'+(club?'Finale':'Club')+'</span>':'';
  var scan=m.image_couverture?'<span class="c-scan">Scan</span>':'';
  var fav='<button class="c-fav'+(m.favori?' on':'')+'" onclick="event.stopPropagation();toggleFav('+m.id+')" title="Favori" aria-label="Favori">&#9733;</button>';
  var ex='';
  var cv=_coteN(m);
  if(m.etat||m.quantite>1||cv){
    ex='<div class="cx">'+(m.etat?'<span>'+esc(m.etat)+'</span>':'')+(m.quantite>1?'<span class="dbl">&#215;'+m.quantite+' doublon</span>':'')+(cv?'<span class="cote" title="'+(_marcheN(m)?'Cote march&#233;':'Prix d&#8217;achat')+'">'+_eur(cv)+'</span>':'')+'</div>';
  }
  return'<div class="card'+(m.programme?'':' is-miss')+'" onclick="openModal('+m.id+')">'
    +'<div class="ci'+(club?' club':'')+'">'+img+tag+scan+fav+'</div>'
    +'<div class="cb"><div class="cd">'+esc(m.date)+'</div><div class="cm">'+esc(m.match)+'</div>'
    +'<div class="cl">'+(m.lieu?esc(m.lieu):'&#8212;')+'</div>'
    +'<div class="cf">'+bp+(m.score?'<span class="bs">'+esc(m.score)+'</span>':'')+'</div>'+ex+'</div></div>';
}
// Photo prise dans la fiche : redimensionnée (1600 px max, JPEG) puis envoyée dans le stockage Supabase
// au lieu d'être stockée en base64 dans la ligne (ce qui alourdissait chaque chargement de la collection)
function shrinkImage(dataUrl,max,q){
  return new Promise(function(ok){
    var im=new Image();im.onload=function(){
      var r=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement('canvas');
      c.width=Math.round(im.width*r);c.height=Math.round(im.height*r);
      c.getContext('2d').drawImage(im,0,0,c.width,c.height);
      c.toBlob(function(b){ok(b);},'image/jpeg',q||0.85);
    };im.onerror=function(){ok(null);};im.src=dataUrl;
  });
}
async function storeImage(dataUrl,id,kind){
  if(!dataUrl||dataUrl.indexOf('data:')!==0)return dataUrl;
  var blob=await shrinkImage(dataUrl,1600);if(!blob)return dataUrl;
  var path='match_'+id+'_'+kind+'_'+Date.now()+'.jpg';
  var up=await sb.storage.from('programmes').upload(path,blob,{contentType:'image/jpeg',upsert:true});
  if(up.error)throw up.error;
  if(kind==='couv')await storeVig(dataUrl,path);
  return sb.storage.from('programmes').getPublicUrl(path).data.publicUrl;
}

/* CONNEXION — appli privée : rien n'est lu ni modifié sans connexion (règles d'accès côté Supabase).
   Compte unique, créé dans Supabase > Authentication > Users. La page publique est partage.html. */
var _user=null;
var AUTH_REQUIRED=true,_open=false;
function authBtn(){var b=document.getElementById('auth-btn');if(!b)return;b.style.display=AUTH_REQUIRED||_user?'':'none';b.innerHTML=_user?'&#128275;':'&#128274;';b.title=_user?'Connect\u00e9 : '+_user.email:'Se connecter pour modifier';b.style.color=_user?'var(--ok)':'';}
function _hasStoredSession(){try{return !!localStorage.getItem('sb-qhpawhbumvrdtfxiwinz-auth-token');}catch(e){return false;}}
function _clearLocal(){try{localStorage.removeItem('rugby_cache_v1');localStorage.removeItem('rugby_tournees_v1');}catch(e){}}
function unlockApp(){if(_open)return;_open=true;document.body.classList.remove('locked');authBtn();loadAll();}
function lockApp(){
  _clearLocal();
  if(_open){location.reload();return;}   // repart d'une page vide : plus aucune donnée en mémoire
  document.body.classList.add('locked');document.getElementById('gate').classList.add('ready');
  var m=document.getElementById('au-mail');if(m)m.focus();
}
async function authInit(){
  sb.auth.onAuthStateChange(function(ev,ses){
    _user=ses?ses.user:null;authBtn();
    if(ev==='SIGNED_OUT')setTimeout(lockApp,0);
  });
  // Hors connexion : on ouvre la dernière copie locale si l'appareil était déjà connecté
  if(navigator.onLine===false&&_hasStoredSession()){unlockApp();return;}
  var r=null;try{r=await sb.auth.getSession();}catch(e){}
  _user=r&&r.data&&r.data.session?r.data.session.user:null;
  if(_user||(r&&r.error&&r.error.name==='AuthRetryableFetchError'&&_hasStoredSession()))unlockApp();else lockApp();
}
async function needAuth(){
  if(!AUTH_REQUIRED||_user)return true;
  try{var r=await sb.auth.getSession();_user=r.data&&r.data.session?r.data.session.user:null;}catch(e){}
  if(_user){authBtn();return true;}
  openAuth();return false;
}
function closeAuth(){var o=document.getElementById('auth-ov');if(o)o.remove();}
function openAuth(){
  closeAuth();
  if(!_user){toast('&#128274; Session expir&#233;e ou hors connexion : reconnecte-toi une fois en ligne');if(navigator.onLine!==false)setTimeout(lockApp,1200);return;}
  document.body.insertAdjacentHTML('beforeend','<div id="auth-ov" onclick="if(event.target===this)closeAuth()"><div class="auth-box" role="dialog" aria-label="Compte">'
    +'<div class="auth-hd"><b>Compte</b><button class="btn-o" onclick="closeAuth()" aria-label="Fermer">&#10005;</button></div>'
    +'<p>Connect&#233; : <b>'+esc(_user.email)+'</b></p><button class="btn" onclick="authOut()">Se d&#233;connecter</button></div></div>');
}
function _auMsg(t){var m=document.getElementById('au-msg');if(m)m.textContent=t;}
async function authIn(ev){
  if(ev)ev.preventDefault();
  var e=document.getElementById('au-mail').value.trim(),pw=document.getElementById('au-pw'),p=pw.value,b=document.getElementById('au-go');
  if(!e||!p){_auMsg('Email et mot de passe obligatoires.');return false;}
  _auMsg('');b.disabled=true;
  try{
    var r=await sb.auth.signInWithPassword({email:e,password:p});
    if(r.error){_auMsg(/invalid/i.test(r.error.message)?'Email ou mot de passe incorrect.':'Connexion impossible : '+r.error.message);return false;}
    _user=r.data.user;pw.value='';unlockApp();
  }finally{b.disabled=false;}
  return false;
}
async function authOut(){
  // 'local' : déconnecte cet appareil, même si le réseau ne répond pas
  try{await sb.auth.signOut({scope:'local'});}catch(e){}
  _user=null;closeAuth();lockApp();
}
setTimeout(authInit,0);

/* TAB SWITCH */
var _curTab=4;
function switchTab(t){
  var map={0:'col',1:'stats',2:'map',3:'club',4:'home',5:'wall',col:'col',stats:'stats',map:'map',club:'club',home:'home',wall:'wall'};
  var k=map[t]||'home';_curTab=k;
  var disp={col:'flex',club:'flex',stats:'block',map:'block',home:'block',wall:'block'};
  ['col','stats','map','club','home','wall'].forEach(function(v){
    var el=document.getElementById('view-'+v);if(el)el.style.display=(v===k)?disp[v]:'none';
    var tb=document.getElementById('tab-'+v);if(tb)tb.classList.toggle('on',v===k);
  });
  var tb=document.getElementById('tab-'+k);if(tb&&tb.scrollIntoView)tb.scrollIntoView({block:'nearest',inline:'nearest'});
  if(k==='stats')renderStats();
  if(k==='map')renderMapTimeline();
  if(k==='club')applyClubF();
  if(k==='home')renderHome();
  if(k==='wall')renderWall();
}

/* COLLECTION */
var CACHE_KEY='rugby_cache_v1';
function _cacheSave(rows){
  // Copie locale pour un affichage instantané au prochain lancement (images base64 exclues)
  try{localStorage.setItem(CACHE_KEY,JSON.stringify(rows.map(function(m){var o={};for(var k in m){var v=m[k];o[k]=(typeof v==='string'&&v.indexOf('data:')===0)?'':v;}return o;})));}catch(e){}
}
function _cacheRead(){try{return JSON.parse(localStorage.getItem(CACHE_KEY)||'null');}catch(e){return null;}}
function _refreshAll(){buildTeams();updateStats();applyF();if(_isClubView())applyClubF();if(_curTab==='home')renderHome();if(_curTab==='wall')renderWall();}
async function loadAll(){
  var cached=!allData.length&&_cacheRead();
  if(cached&&cached.length){allData=cached;_refreshAll();}
  else if(!allData.length)document.getElementById('grid').innerHTML='<div class="no-res">Chargement&#8230;</div>';
  // Lots de 1000 lignes en parallèle (limite Supabase), jusqu'à ce qu'un lot revienne incomplet
  var rows=[],err=null,from=0,B=1000,N=3;
  while(true){
    var rs=await Promise.all(Array.from({length:N},function(_,i){return sb.from('programmes').select('*').order('id',{ascending:true}).range(from+i*B,from+(i+1)*B-1);}));
    var full=true;
    rs.forEach(function(r){if(r.error)err=r.error;var d=r.data||[];rows=rows.concat(d);if(d.length<B)full=false;});
    if(err||!full)break;from+=N*B;
  }
  // Un accès refusé peut renvoyer 0 ligne sans erreur : ne jamais remplacer la copie locale par du vide
  if(!err&&!rows.length)err={message:'aucune donn\u00e9e re\u00e7ue (acc\u00e8s refus\u00e9 ou session expir\u00e9e)'};
  if(err){
    if(cached&&cached.length){toast('&#9888; Base injoignable : derni&#232;re version enregistr&#233;e affich&#233;e');return;}
    document.getElementById('grid').innerHTML='<div class="err-box">Erreur: '+esc(err.message)+'<br><button class="btn" style="margin-top:10px" onclick="loadAll()">&#8635; Réessayer</button></div>';
    return;
  }
  allData=rows;_cacheSave(rows);
  await loadTournees();
  _refreshAll();
  setTimeout(function(){if(typeof qcBadge==='function')qcBadge();_bkLoad();},300);
}

// Tournées de l'équipe de France (table « tournees », reliée par programmes.tournee_id)
var tournees={};
function tourLabel(id){var t=tournees[id];return t?t.annee+' — '+t.libelle+' ('+t.saison+')':'';}
async function loadTournees(){
  try{
    var r=await sb.from('tournees').select('*').order('annee',{ascending:true});
    if(r.error)throw r.error;
    tournees={};(r.data||[]).forEach(function(t){tournees[t.id]=t;});
    try{localStorage.setItem('rugby_tournees_v1',JSON.stringify(r.data||[]));}catch(e){}
  }catch(e){
    try{(JSON.parse(localStorage.getItem('rugby_tournees_v1')||'[]')).forEach(function(t){tournees[t.id]=t;});}catch(e2){}
  }
  fillTourSelects();
}
function fillTourSelects(){
  var ids=Object.keys(tournees).sort(function(a,b){return tournees[a].annee-tournees[b].annee;});
  var cnt={};allData.forEach(function(m){if(m.tournee_id)cnt[m.tournee_id]=(cnt[m.tournee_id]||0)+1;});
  var f=document.getElementById('f-tour');
  if(f){var fv=f.value;f.length=1;
    var oa=document.createElement('option');oa.value='*';oa.textContent='Tous les matchs de tourn\u00e9e';f.appendChild(oa);
    ['\u00e9t\u00e9','automne'].forEach(function(sa){var o=document.createElement('option');o.value='s:'+sa;o.textContent='Tourn\u00e9es d\u2019'+(sa==='automne'?'automne':'\u00e9t\u00e9');f.appendChild(o);});
    ids.forEach(function(id){var o=document.createElement('option');o.value=id;o.textContent=tourLabel(id)+(cnt[id]?' · '+cnt[id]:'');f.appendChild(o);});
    f.value=fv;}
  var e=document.getElementById('i-tour');
  if(e){var ev=e.value;e.length=1;ids.forEach(function(id){var o=document.createElement('option');o.value=id;o.textContent=tourLabel(id);e.appendChild(o);});e.value=ev;}
}
(function(){try{(JSON.parse(localStorage.getItem('rugby_tournees_v1')||'[]')).forEach(function(t){tournees[t.id]=t;});}catch(e){}})();

function buildTeams(){
  // France dropdown: only teams from France matches (non-club)
  var t={};
  allData.forEach(function(m){
    if(m.categorie==='club')return;
    if(m.domicile)t[m.domicile]=1;
    if(m.exterieur)t[m.exterieur]=1;
  });
  var s=document.getElementById('f-t');var sv=s.value;s.length=1;
  Object.keys(t).sort(function(a,b){return a.localeCompare(b,'fr');}).forEach(function(v){
    var o=document.createElement('option');o.value=v;o.textContent=v;s.appendChild(o);
  });
  // Competition dropdown (France)
  var comps={};
  allData.forEach(function(m){
    if(m.categorie==='club')return;
    if(m.type_match)comps[m.type_match]=1;
  });
  var sco=document.getElementById('f-comp');
  if(sco){
    var scov=sco.value;sco.length=1;
    Object.keys(comps).sort().forEach(function(v){
      var o=document.createElement('option');o.value=v;o.textContent=v;sco.appendChild(o);
    });
    sco.value=scov;
  }
  s.value=sv;
  // Also fill the datalist for the modal input (list + free text)
  var dl=document.getElementById('complist');
  if(dl){
    dl.innerHTML='';
    // Predefined + existing values merged
    var preset=['Test match','Tournoi des 5 Nations','Tournoi des 6 Nations','Coupe du Monde','Championnat des Nations','Tourn\u00e9e','Autumn Nations Cup','Match amical','Coupe FIRA / Europe','Coupe Latine','Jeux Olympiques','Autre'];
    var allComps={};
    preset.forEach(function(p){allComps[p]=1;});
    Object.keys(comps).forEach(function(p){allComps[p]=1;});
    Object.keys(allComps).sort().forEach(function(v){
      var o=document.createElement('option');o.value=v;dl.appendChild(o);
    });
  }
  // Club dropdown: only teams from club finals
  var tc={};
  allData.forEach(function(m){
    if(m.categorie!=='club')return;
    if(m.domicile)tc[m.domicile]=1;
    if(m.exterieur)tc[m.exterieur]=1;
  });
  var sc=document.getElementById('cf-t');
  if(sc){
    var scv=sc.value;sc.length=1;setTimeout(function(){sc.value=scv;},0);
    Object.keys(tc).sort(function(a,b){return a.localeCompare(b,'fr');}).forEach(function(v){
      var o=document.createElement('option');o.value=v;o.textContent=v;sc.appendChild(o);
    });
  }
}

function updateStats(){
  var france=allData.filter(function(m){return m.categorie!=='club';});
  var tot=france.length;
  var p=france.filter(function(m){return m.programme;}).length;
  // « Sans programme » compte comme manquant (l'info peut être fausse)
  var collectionnable=tot;
  var manquants=france.filter(_miss).length;
  document.getElementById('ht').textContent=tot;
  document.getElementById('hp').textContent=p;
  document.getElementById('hpc').textContent=collectionnable?Math.round(p/collectionnable*100)+'%':'0%';
  document.getElementById('hm').textContent=manquants;
}

function nm(s){
  if(!s)return'';s=s.toLowerCase();
  [['é','e'],['è','e'],['ê','e'],['à','a'],['â','a'],['î','i'],['ô','o'],['ù','u'],['û','u'],['ç','c']].forEach(function(p){s=s.split(p[0]).join(p[1]);});
  return s;
}
function dn(d){if(!d)return 0;var p=d.split('/');return p.length===3?+p[2]*10000+ +p[1]*100+ +p[0]:0;}

function changePerPage(v){
  perPage = +v || 24;
  curPage = 1;
  render();
}

/* Statuts, tri et filtres actifs (communs France / Clubs) */
/* Valeurs : « cote » (champ historique) = prix d'achat ; cote_marche = valeur marché (import Mullock / estimation).
   _coteN = valeur retenue partout (cote marché si connue, sinon prix d'achat). */
function _prixN(m){var v=parseFloat(String(m.cote||'').replace(',','.').replace(/[^0-9.]/g,''));return isNaN(v)?0:v;}
function _marcheN(m){var v=parseFloat(m.cote_marche);return isNaN(v)?0:v;}
function _coteN(m){return _marcheN(m)||_prixN(m);}
function _eur(v){return Math.round(v).toLocaleString('fr-FR')+'\u00a0\u20ac';}
// En cours de réception : acheté, pas encore reçu. Ni possédé, ni à chercher.
function _recu(m){return !!m.en_reception&&!m.programme;}
function _miss(m){return !m.programme&&!m.en_reception;}
function _stOk(m,v){
  if(v==='oui')return !!m.programme;
  if(v==='recep')return _recu(m);
  if(v==='non')return _miss(m);                // « sans programme » compte comme manquant
  if(v==='dbl')return !!m.programme&&m.quantite>1;
  if(v==='sans')return !!m.sans_programme;
  if(v==='scan')return !!(m.image_couverture&&String(m.image_couverture).trim());
  if(v==='fav')return !!m.favori;
  return true;
}
var _ST=['all','oui','recep','non','dbl','sans','scan','fav'];
function _stCounts(base,pre){_ST.forEach(function(v){var el=document.getElementById(pre+v);if(el)el.textContent=base.filter(function(m){return _stOk(m,v);}).length;});}
var _etatRank={'Excellent':1,'Tr\u00e8s bon':2,'Bon':3,'Moyen':4,'Mauvais':5};
function _sortBy(list,srt){
  list.sort(function(a,b){
    if(srt==='da')return dn(a.date)-dn(b.date);
    if(srt==='dd')return dn(b.date)-dn(a.date);
    if(srt==='cd')return (_coteN(b)-_coteN(a))||dn(a.date)-dn(b.date);
    if(srt==='et')return ((_etatRank[a.etat]||9)-(_etatRank[b.etat]||9))||dn(a.date)-dn(b.date);
    if(srt==='adv')return (_adversaire(a)||a.match||'').localeCompare(_adversaire(b)||b.match||'','fr')||dn(a.date)-dn(b.date);
    return(a.match||'').localeCompare(b.match||'','fr');
  });
}
var _stLbl={oui:'Poss\u00e9d\u00e9s',recep:'En cours de r\u00e9ception',non:'Manquants',dbl:'Doublons',sans:'Sans programme',scan:'Scann\u00e9s',fav:'Favoris'};
function _actBar(elId,chips,list,clearFn){
  var el=document.getElementById(elId);if(!el)return;
  if(!chips.length){el.classList.remove('on');el.innerHTML='';return;}
  var tot=list.reduce(function(a,m){return a+_coteN(m);},0),nc=list.filter(function(m){return _coteN(m)>0;}).length;
  el.innerHTML='<b>Filtres actifs :</b>'+chips.map(function(c,i){return'<button class="chip" data-i="'+i+'" title="Retirer ce filtre">'+esc(c[0])+' &#215;</button>';}).join('')
    +'<span class="tot"><b>'+list.length+'</b> programme'+(list.length>1?'s':'')+(nc?' &#183; cote totale <b>'+tot.toLocaleString('fr-FR')+' &#8364;</b> ('+nc+' cot\u00e9'+(nc>1?'s':'')+')':'')+'</span>'
    +'<button class="clr" onclick="'+clearFn+'()">Tout effacer</button>';
  el.querySelectorAll('.chip').forEach(function(b){b.onclick=function(){chips[+b.dataset.i][1]();};});
  el.classList.add('on');
}
function _clrVal(id,fn){return function(){var e=document.getElementById(id);if(e)e.value='';fn();};}

function setProg(v){
  pf=v;
  _ST.forEach(function(x){var el=document.getElementById('pb-'+x);if(el)el.className='pb'+(x===v?' p-'+x:'');});
  curPage=1;applyF();
}

function applyF(){
  var s=nm(document.getElementById('f-s').value.trim());
  var t=document.getElementById('f-t').value;
  var y1=+document.getElementById('f-y1').value||1900;
  var y2=+document.getElementById('f-y2').value||2100;
  var l=nm(document.getElementById('f-l').value.trim());
  var e=document.getElementById('f-e').value;
  var srt=document.getElementById('srt').value;
  var comp=(document.getElementById('f-comp')||{}).value||'';
  var tr=(document.getElementById('f-tour')||{}).value||'';
  var base=allData.filter(function(m){
    if(m.categorie==='club')return false;
    var yr=+m.year||0;if(yr<y1||yr>y2)return false;
    if(t&&m.domicile!==t&&m.exterieur!==t)return false;
    if(e&&m.etat!==e)return false;
    if(comp&&m.type_match!==comp)return false;
    if(tr){
      if(!m.tournee_id)return false;
      if(tr.indexOf('s:')===0){var tt=tournees[m.tournee_id];if(!tt||tt.saison!==tr.slice(2))return false;}
      else if(tr!=='*'&&String(m.tournee_id)!==tr)return false;
    }
    if(l&&nm(m.lieu||'').indexOf(l)<0)return false;
    if(s){var h=nm((m.match||'')+' '+(m.date||'')+' '+(m.lieu||'')+' '+(m.score||'')+' '+(m.notes||'')+' '+tourLabel(m.tournee_id));if(h.indexOf(s)<0)return false;}
    return true;
  });
  _stCounts(base,'pn-');
  filtered=base.filter(function(m){return _stOk(m,pf);});
  _sortBy(filtered,srt);
  document.getElementById('cnt').textContent=filtered.length;
  var ch=[],v=function(id){var x=document.getElementById(id);return x?x.value.trim():'';};
  if(pf!=='all')ch.push([_stLbl[pf]||pf,function(){setProg('all');}]);
  if(v('f-s'))ch.push(['\u00ab '+v('f-s')+' \u00bb',_clrVal('f-s',applyF)]);
  if(t)ch.push([t,_clrVal('f-t',applyF)]);
  if(v('f-y1')||v('f-y2'))ch.push([(v('f-y1')||'\u2026')+' \u2192 '+(v('f-y2')||'\u2026'),function(){document.getElementById('f-y1').value='';document.getElementById('f-y2').value='';applyF();}]);
  if(e)ch.push(['\u00c9tat : '+e,_clrVal('f-e',applyF)]);
  if(comp)ch.push([comp,_clrVal('f-comp',applyF)]);
  if(tr){var ts=document.getElementById('f-tour');ch.push([ts&&ts.selectedIndex>=0?ts.options[ts.selectedIndex].text:'Tourn\u00e9e',_clrVal('f-tour',applyF)]);}
  if(l)ch.push(['Lieu : '+v('f-l'),_clrVal('f-l',applyF)]);
  _actBar('f-act',ch,filtered,'resetF');
  render();
}

function resetF(){
  var fc=document.getElementById('f-comp');if(fc)fc.value='';
  var ft=document.getElementById('f-tour');if(ft)ft.value='';
  ['f-s','f-y1','f-y2','f-l'].forEach(function(id){document.getElementById(id).value='';});
  document.getElementById('f-t').value='';document.getElementById('f-e').value='';
  setProg('all');
}

function toggleView(){
  viewMode = viewMode==='cards'?'list':'cards';
  var btn=document.getElementById('viewtoggle');
  if(btn)btn.innerHTML = viewMode==='cards'?'Vue liste':'Vue cartes';
  var g=document.getElementById('grid');
  if(g)g.className = viewMode==='list'?'listview':'grid';
  render();
}

function render(){
  var start=(curPage-1)*perPage,page=filtered.slice(start,start+perPage),g=document.getElementById('grid');
  if(viewMode==='list'){ renderList(page,g); renderPag(); return; }
  if(!filtered.length){g.innerHTML='<div class="no-res">&#127945; Aucun r&#233;sultat</div>';document.getElementById('pag').innerHTML='';return;}
  g.innerHTML=page.map(function(m){return cardHTML(m,false);}).join('');
  renderPag();
}

function renderList(page,g){
  var rows=page.map(function(m){
    var badge=m.sans_programme?'<span style="color:#6B6F80">&#8709;</span>':(m.programme?'<span style="color:var(--ok)">&#10003;</span>':_recu(m)?'<span style="color:#2A52B8" title="En cours de r&#233;ception">&#8987;</span>':'<span style="color:var(--ko)">&#10007;</span>');
    var qty=m.quantite>1?' <span style="color:var(--or);font-size:11px">&#215;'+m.quantite+'</span>':'';
    var scan=m.image_couverture?'&#128247;':'';
    return '<tr onclick="openModal('+m.id+')" style="cursor:pointer;border-bottom:1px solid #ECE7DA">'
      +'<td style="padding:8px 10px;white-space:nowrap;color:var(--gris);font-size:12px">'+(m.date||'')+'</td>'
      +'<td style="padding:8px 10px;color:var(--blanc);font-weight:600;font-size:13px">'+(m.match||'')+qty+'</td>'
      +'<td style="padding:8px 10px;color:var(--gris);font-size:12px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(m.lieu||'')+'</td>'
      +'<td style="padding:8px 10px;color:var(--or2);font-size:12px;white-space:nowrap">'+(m.score||'')+'</td>'
      +'<td style="padding:8px 10px;text-align:center">'+badge+'</td>'
      +'<td style="padding:8px 10px;text-align:center;font-size:13px">'+scan+'</td>'
      +'<td style="padding:8px 10px;color:var(--or);font-size:12px;white-space:nowrap">'+(_coteN(m)?_eur(_coteN(m)):'')+'</td>'
      +'</tr>';
  }).join('');
  g.innerHTML='<table style="width:100%;border-collapse:collapse">'
    +'<thead><tr style="border-bottom:2px solid var(--rouge)">'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Date</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Match</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Lieu</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Score</th>'
    +'<th style="padding:8px 10px;font-size:11px;color:var(--gris);text-transform:uppercase">&#10003;</th>'
    +'<th style="padding:8px 10px;font-size:11px;color:var(--gris)">&#128247;</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Cote</th>'
    +'</tr></thead><tbody>'+rows+'</tbody></table>';
}

function renderPag(){
  var tot=Math.ceil(filtered.length/perPage),pag=document.getElementById('pag');
  if(pag)pag.innerHTML=pagHTML(curPage,tot,'goP');
}

function goP(p){var tot=Math.ceil(filtered.length/perPage);if(p<1||p>tot)return;curPage=p;render();window.scrollTo(0,0);}

/* MODAL */
var _modalList=[], _modalIdx=-1;
var _modalNav=false;
function openModal(id,list){
  editId=id;iC='';iF='';
  // Liste parcourue avec ‹ › : celle passée en paramètre (Accueil, Mur, Chasse) ou la vue courante
  if(list)_modalList=list;
  else if(!_modalNav)_modalList=_isClubView()?clubFiltered:filtered;
  _modalNav=false;
  _modalIdx = _modalList.findIndex(function(m){return m.id===id;});
  updateModalNav();
  if(id===null){
    document.getElementById('m-t').textContent=_isClubView()?'Nouvelle finale':'Nouveau programme';
    document.getElementById('m-s').textContent='';
    document.getElementById('btn-del').style.display='none';
    clearForm();
    showEdit();
  }else{
    var m=allData.filter(function(x){return x.id===id;})[0];if(!m)return;
    document.getElementById('m-t').textContent=m.match||'Programme';
    document.getElementById('m-s').textContent=(m.date||'')+(m.lieu?'  •  '+m.lieu:'');
    document.getElementById('btn-del').style.display='block';
    fillForm(m);
    showView(m);
  }
  document.getElementById('ov').style.display='block';
  document.querySelector('#ov .modal').scrollIntoView({block:'start'});
}
function clearForm(){
  ['i-date','i-score','i-dom','i-ext','i-lieu','i-cote','i-notes','i-cm','i-cmd','i-cmdet'].forEach(function(id){document.getElementById(id).value='';});
  document.getElementById('i-prog').value='0';document.getElementById('i-etat').value='';document.getElementById('i-type').value='';document.getElementById('i-qty').value='0';document.getElementById('i-cms').value='';
  var it=document.getElementById('i-tour');if(it)it.value='';
  setImg('c','');setImg('f','');
}
function fillForm(m){
  document.getElementById('i-date').value=m.date||'';document.getElementById('i-score').value=m.score||'';
  document.getElementById('i-dom').value=m.domicile||'';document.getElementById('i-ext').value=m.exterieur||'';
  document.getElementById('i-lieu').value=m.lieu||'';document.getElementById('i-prog').value=_recu(m)?'3':m.sans_programme?'2':(m.programme?'1':'0');
  document.getElementById('i-etat').value=m.etat||'';document.getElementById('i-type').value=m.type_match||'';document.getElementById('i-cote').value=m.cote||'';
  document.getElementById('i-cm').value=m.cote_marche!=null?m.cote_marche:'';document.getElementById('i-cms').value=m.cote_source||'';
  document.getElementById('i-cmd').value=m.cote_date||'';document.getElementById('i-cmdet').value=m.cote_detail||'';
  document.getElementById('i-qty').value=m.quantite||0;document.getElementById('i-notes').value=m.notes||'';
  var it=document.getElementById('i-tour');if(it)it.value=m.tournee_id?String(m.tournee_id):'';
  iC=m.image_couverture||'';iF=m.image_feuille||'';setImg('c',iC);setImg('f',iF);
  _formBase=readForm();
}
function setImg(t,src){
  var pv=document.getElementById('prev-'+t),ph=document.getElementById('ph-'+t);
  var bx=document.getElementById('box-'+t),dl=document.getElementById('del-'+t);
  if(src){pv.src=src;pv.style.display='block';ph.style.display='none';bx.classList.add('has');dl.style.display='inline-block';}
  else{pv.style.display='none';ph.style.display='block';bx.classList.remove('has');dl.style.display='none';}
}
function loadImg(input,t){
  var f=input.files[0];if(!f)return;
  var rd=new FileReader();
  rd.onload=function(e){if(t==='c'){iC=e.target.result;setImg('c',iC);}else{iF=e.target.result;setImg('f',iF);}};
  rd.readAsDataURL(f);
}
function clearImg(t){if(t==='c'){iC='';setImg('c','');document.getElementById('fc').value='';}else{iF='';setImg('f','');document.getElementById('ff').value='';}}
function closeModal(){document.getElementById('ov').style.display='none';}
function navModal(dir){
  if(_modalIdx<0)return;
  var ni=_modalIdx+dir;
  if(ni<0||ni>=_modalList.length)return;
  _modalNav=true;openModal(_modalList[ni].id);
}
function updateModalNav(){
  var pos=document.getElementById('m-pos');
  var prev=document.getElementById('m-prev');
  var next=document.getElementById('m-next');
  if(_modalIdx>=0&&_modalList.length){
    if(pos)pos.textContent=(_modalIdx+1)+' / '+_modalList.length;
    if(prev)prev.disabled=_modalIdx<=0;
    if(next)next.disabled=_modalIdx>=_modalList.length-1;
  }else{
    if(pos)pos.textContent='';
    if(prev)prev.disabled=true;
    if(next)next.disabled=true;
  }
}
function closeOv(e){if(e.target===document.getElementById('ov'))closeModal();}

// Lecture du formulaire. À l'ouverture d'une fiche on en garde une copie (_formBase) :
// à l'enregistrement, seuls les champs réellement changés partent dans la base,
// pour ne jamais écraser une cote ou un scan importé entre-temps.
var _formBase=null;
function readForm(){
  var g=function(id){return document.getElementById(id).value;};
  var date=g('i-date').trim(),dom=g('i-dom').trim(),ext=g('i-ext').trim(),p=date.split('/'),itv=g('i-tour');
  return {date:date,year:p.length===3?p[2]:'',match:ext?dom+' – '+ext:dom,domicile:dom,exterieur:ext,
    lieu:g('i-lieu').trim(),programme:g('i-prog')==='1',sans_programme:g('i-prog')==='2',en_reception:g('i-prog')==='3',
    score:g('i-score').trim(),etat:g('i-etat'),type_match:g('i-type'),
    cote:g('i-cote').trim(),quantite:+g('i-qty')||0,
    cote_marche:(function(v){v=parseFloat(String(v).replace(',','.').replace(/[^0-9.]/g,''));return isNaN(v)?null:v;})(g('i-cm')),
    cote_source:g('i-cms')||null,cote_date:g('i-cmd')||null,cote_detail:g('i-cmdet').trim()||null,
    notes:g('i-notes').trim(),image_couverture:iC,image_feuille:iF,
    tournee_id:itv?+itv:null};
}
function formChanges(base,cur){
  var ch={};Object.keys(cur).forEach(function(k){if(cur[k]!==base[k])ch[k]=cur[k];});return ch;
}
async function saveRec(){
  if(!(await needAuth()))return;
  var id=editId,cur=readForm();
  if(!cur.date||!cur.domicile){alert('Date et équipe domicile obligatoires.');return;}
  var ch=id===null?cur:formChanges(_formBase||{},cur);
  if(id!==null&&!Object.keys(ch).length){closeModal();toast('Aucune modification');return;}
  var sbtn=document.querySelector('#ov .mact .btn[onclick="saveRec()"]');if(sbtn){sbtn.disabled=true;sbtn.style.opacity=.6;}
  try{
    var rid=id===null?(allData.length?Math.max.apply(null,allData.map(function(m){return m.id;}))+1:1):id;
    if(/^data:/.test(ch.image_couverture||'')||/^data:/.test(ch.image_feuille||''))toast('&#11014; Envoi de la photo&#8230;');
    if('image_couverture' in ch)ch.image_couverture=await storeImage(ch.image_couverture,rid,'couv');
    if('image_feuille' in ch)ch.image_feuille=await storeImage(ch.image_feuille,rid,'fdm');
    var r;
    if(id===null){
      if(_isClubView())ch.categorie='club';
      ch.id=rid;r=await sb.from('programmes').insert(ch).select();
    }else r=await sb.from('programmes').update(ch).eq('id',id).select();
    if(r.error)throw r.error;
    if(!r.data||!r.data.length)throw new Error('rien n’a été enregistré (fiche introuvable ou session expirée)');
    // La base renvoie la fiche complète et à jour : on affiche celle-là
    var idx=allData.findIndex(function(m){return m.id===rid;});
    if(idx>=0)allData[idx]=Object.assign({},allData[idx],r.data[0]);else allData.push(r.data[0]);
    _cacheSave(allData);
    updateStats();applyF();if(_isClubView())applyClubF();_rerenderCur();closeModal();toast('&#10003; Sauvegard&#233;&#160;!');
  }catch(e){toast('&#10060; '+esc(e.message));}
  finally{if(sbtn){sbtn.disabled=false;sbtn.style.opacity='';}}
}
async function deleteRec(){
  if(!(await needAuth()))return;
  if(!confirm('Supprimer ?'))return;
  var r=await sb.from('programmes').delete().eq('id',editId);
  if(r.error){toast('&#10060; '+r.error.message);return;}
  allData=allData.filter(function(m){return m.id!==editId;});
  _cacheSave(allData);
  updateStats();applyF();if(_isClubView())applyClubF();_rerenderCur();closeModal();toast('&#128465; Supprim&#233;');
}

/* STATS */
function renderStats(){
  if(!allData.length)return;
  renderStatsFor(window._statsScope||'france');
}

function setStatsScope(scope){
  window._statsScope=scope;
  renderStatsFor(scope);
}

/* Bloc « Valeur » des stats : payé vs valeur marché (possédés) + coût des manquants */
function _valeurBox(data){
  var own=data.filter(function(m){return m.programme;}),miss=data.filter(function(m){return _miss(m)&&_coteN(m)>0;});
  var paid=own.reduce(function(a,m){return a+_prixN(m);},0),val=own.reduce(function(a,m){return a+_coteN(m);},0),gain=val-paid;
  var nM=own.filter(function(m){return _marcheN(m)&&/adjug/i.test(m.cote_source||'');}).length;
  var nE=own.filter(function(m){return _marcheN(m)&&!/adjug/i.test(m.cote_source||'');}).length,nN=own.length-nM-nE;
  var missVal=miss.reduce(function(a,m){return a+_coteN(m);},0);
  var top=own.filter(function(m){return _marcheN(m)&&_prixN(m);}).map(function(m){return{m:m,d:_marcheN(m)-_prixN(m)};}).sort(function(a,b){return b.d-a.d;}).slice(0,5);
  var k=function(lbl,v,sub,col){return'<div><div class="vb-l">'+lbl+'</div><div class="vb-v"'+(col?' style="color:'+col+'"':'')+'>'+v+'</div><div class="vb-s">'+sub+'</div></div>';};
  var pc=function(n){return own.length?(n/own.length*100).toFixed(1)+'%':'0';};
  var h='<div class="vbox"><div class="vb-k">'
    +k('Ce que tu as pay&#233;',_eur(paid),'Prix d&#8217;achat, '+own.length+' programmes')
    +k('Valeur march&#233;',_eur(val),'Cote march&#233; si connue, sinon prix d&#8217;achat')
    +k('Plus-value',(gain>=0?'+':'&#8722;')+_eur(Math.abs(gain)),paid?((gain>=0?'+':'&#8722;')+Math.abs(Math.round(gain/paid*100))+'&#160;% par rapport au prix pay&#233;'):'',gain>=0?'#9FD3A6':'#F2A7A9')
    +'</div></div>';
  h+='<div class="vb-row"><div class="vb-card"><h4>D&#8217;o&#249; vient la cote march&#233;</h4>'
    +'<div class="vb-bar"><i style="width:'+pc(nM)+';background:var(--vert)"></i><i style="width:'+pc(nE)+';background:#8FA6D9"></i></div>'
    +'<div class="vb-lg"><span><i style="background:var(--vert)"></i>Prix de vente r&#233;alis&#233;s (ench&#232;res, eBay, Delcampe)<b>'+nM+'</b></span>'
    +'<span><i style="background:#8FA6D9"></i>Estim&#233;e depuis les revendeurs (Rugby Relics, Matheson, Love Rugby, Rugbyreplay, Sportspages)<b>'+nE+'</b></span>'
    +'<span><i style="background:var(--bord)"></i>Pas encore de cote march&#233;<b>'+nN+'</b></span></div>'
    +'<div class="vb-s" style="margin-top:10px">Manquants cot&#233;s : <b>'+miss.length+'</b> pour <b>'+_eur(missVal)+'</b> au prix du march&#233;</div>'
    +'<button class="btn-o" style="margin-top:10px" onclick="toggleMarket()">&#128269; Prix du march&#233;</button></div>'
    +'<div class="vb-card"><h4>Plus fortes plus-values</h4>'
    +(top.length?'<table class="vb-t"><thead><tr><th>Match</th><th>Pay&#233;</th><th>March&#233;</th><th>&#201;cart</th></tr></thead><tbody>'
      +top.map(function(x){return'<tr onclick="openModal('+x.m.id+')"><td>'+esc(x.m.match)+' &#183; '+esc(x.m.date)+'</td><td>'+_eur(_prixN(x.m))+'</td><td>'+_eur(_marcheN(x.m))+'</td><td class="up">'+(x.d>=0?'+':'&#8722;')+_eur(Math.abs(x.d))+'</td></tr>';}).join('')+'</tbody></table>'
      :'<div class="vb-s">Aucune cote march&#233; pour l&#8217;instant.</div>')
    +'</div></div>';
  return h;
}
function renderStatsFor(scope){
  var isClub=(scope==='club');
  var data=allData.filter(function(m){return isClub?m.categorie==='club':m.categorie!=='club';});
  var total=data.length;
  var have=data.filter(function(m){return m.programme;}).length;
  var collectionnable=total; // « sans programme » compte comme manquant
  var pct=collectionnable?Math.round(have/collectionnable*100):0;
  var withImg=data.filter(function(m){return m.image_couverture;}).length;

  // Dashboard highlights
  var owned=data.filter(function(m){return m.programme;});
  var ownedSorted=owned.slice().sort(function(a,b){return dn(a.date)-dn(b.date);});
  var oldest=ownedSorted[0], newest=ownedSorted[ownedSorted.length-1];
  // Most expensive owned
  var priced=owned.map(function(m){return {m:m,v:_coteN(m)};}).filter(function(x){return x.v>0;});
  priced.sort(function(a,b){return b.v-a.v;});
  var topPrice=priced[0];

  var decades={};
  data.forEach(function(m){
    var yr=parseInt(m.year)||0;if(!yr)return;
    var dec=Math.floor(yr/10)*10;
    if(!decades[dec])decades[dec]={total:0,have:0};
    decades[dec].total++;if(m.programme)decades[dec].have++;
  });
  // Best & worst decade
  var decArr=Object.keys(decades).map(function(k){var d=decades[k];return{dec:k,pct:d.total?d.have/d.total:0,t:d.total,h:d.have};}).filter(function(d){return d.t>=3;});
  var bestDec=decArr.slice().sort(function(a,b){return b.pct-a.pct;})[0];
  var worstDec=decArr.slice().sort(function(a,b){return a.pct-b.pct;})[0];

  // Opponents (France only)
  var opp={};
  if(!isClub){
    data.forEach(function(m){
      var o=m.domicile==='France'?m.exterieur:m.domicile;
      if(!o||o==='France')return;
      if(!opp[o])opp[o]={total:0,have:0};
      opp[o].total++;if(m.programme)opp[o].have++;
    });
  }
  var topOpp=Object.keys(opp).map(function(k){return{name:k,t:opp[k].total,h:opp[k].have};});
  topOpp.sort(function(a,b){return b.t-a.t;});topOpp=topOpp.slice(0,10);

  var oldThreshold=isClub?1950:1960;
  var oldMiss=data.filter(function(m){return _miss(m)&&(parseInt(m.year)||0)<oldThreshold;});
  oldMiss.sort(function(a,b){return(parseInt(a.year)||0)-(parseInt(b.year)||0);});

  var h='';
  // Scope toggle
  h+='<div style="display:flex;gap:8px;margin-bottom:18px">';
  h+='<button onclick="setStatsScope(\'france\')" style="flex:1;padding:10px;border-radius:8px;cursor:pointer;border:1px solid '+(!isClub?'var(--rouge)':'var(--bord)')+';background:'+(!isClub?'var(--encre)':'var(--carte)')+';color:'+(!isClub?'#fff':'var(--gris)')+';font-family:var(--titre);font-weight:700;letter-spacing:1px;font-size:15px">&#127981; \u00c9quipe de France</button>';
  h+='<button onclick="setStatsScope(\'club\')" style="flex:1;padding:10px;border-radius:8px;cursor:pointer;border:1px solid '+(isClub?'var(--or)':'var(--bord)')+';background:'+(isClub?'var(--encre)':'var(--carte)')+';color:'+(isClub?'#fff':'var(--gris)')+';font-family:var(--titre);font-weight:700;letter-spacing:1px;font-size:15px">&#127942; Finales Clubs</button>';
  h+='</div>';

  // KPI cards
  h+='<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px">';
  h+=scard(have,'var(--ok)','Programmes','en collection');
  h+=scard(pct+'%','var(--or)','Compl&#233;tude','de la collection');
  h+=scard(collectionnable-have,'var(--ko)','Manquants','programmes');
  h+=scard(withImg,'#2A52B8','Scann&#233;s','couvertures en ligne');
  h+='</div>';

  h+=_valeurBox(data);

  // Dashboard highlights cards
  h+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:20px">';
  if(oldest)h+=dcard('&#128336; Plus ancien','#2A52B8',oldest.date,oldest.match,oldest.id);
  if(newest)h+=dcard('&#10024; Plus r&#233;cent','var(--ok)',newest.date,newest.match,newest.id);
  if(topPrice)h+=dcard('&#128176; Plus cot&#233;',topPrice.v>0?'var(--or)':'#888',_eur(topPrice.v),topPrice.m.match,topPrice.m.id);
  if(bestDec)h+=dcard('&#127942; Meilleure d&#233;cennie','var(--ok)',Math.round(bestDec.pct*100)+'%',bestDec.dec+'s ('+bestDec.h+'/'+bestDec.t+')',null);
  if(worstDec)h+=dcard('&#128201; \u00c0 compl&#233;ter','var(--ko)',Math.round(worstDec.pct*100)+'%',worstDec.dec+'s ('+worstDec.h+'/'+worstDec.t+')',null);
  h+='</div>';

  // Decades
  h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px;margin-bottom:20px">';
  h+='<div style="font-size:14px;font-weight:600;color:var(--blanc);margin-bottom:14px">Compl&#233;tude par d&#233;cennie</div>';
  Object.keys(decades).sort().forEach(function(dec){
    var d=decades[dec],p=Math.round(d.have/d.total*100);
    var col=p>=70?'var(--ok)':p>=40?'var(--or)':'var(--ko)';
    h+='<div style="margin-bottom:10px;cursor:pointer" onclick="filterFromStats(\'decade\','+dec+')" title="Voir ces programmes"><div style="display:flex;justify-content:space-between;margin-bottom:4px">';
    h+='<span style="font-size:13px;color:var(--blanc)">'+dec+'s</span>';
    h+='<span style="font-size:13px;color:var(--gris)">'+d.have+'/'+d.total+' <b style="color:'+col+'">'+p+'%</b></span></div>';
    h+='<div style="height:8px;background:rgba(15,27,51,.05);border-radius:4px;overflow:hidden"><div style="height:100%;width:'+p+'%;background:'+col+';border-radius:4px"></div></div></div>';
  });
  h+='</div>';

  // Competition breakdown (France only)
  if(!isClub){
    var comps={};
    data.forEach(function(m){
      var t=m.type_match||'Autre';
      if(!comps[t])comps[t]={total:0,have:0};
      comps[t].total++;if(m.programme)comps[t].have++;
    });
    var compArr=Object.keys(comps).map(function(k){return{name:k,t:comps[k].total,h:comps[k].have};});
    compArr.sort(function(a,b){return b.t-a.t;});
    h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px;margin-bottom:20px">';
    h+='<div style="font-size:14px;font-weight:600;color:var(--blanc);margin-bottom:14px">Compl&#233;tude par comp&#233;tition</div>';
    compArr.forEach(function(o){
      var p=Math.round(o.h/o.t*100);
      var col=p>=70?'var(--ok)':p>=40?'var(--or)':'var(--ko)';
      h+='<div style="margin-bottom:10px;cursor:pointer" onclick="filterFromStats(\'comp\',\''+o.name.replace(/'/g,"\\'")+'\')" title="Voir ces programmes"><div style="display:flex;justify-content:space-between;margin-bottom:4px">';
      h+='<span style="font-size:13px;color:var(--blanc)">'+o.name+'</span>';
      h+='<span style="font-size:13px;color:var(--gris)">'+o.h+'/'+o.t+' <b style="color:'+col+'">'+p+'%</b></span></div>';
      h+='<div style="height:8px;background:rgba(15,27,51,.05);border-radius:4px;overflow:hidden"><div style="height:100%;width:'+p+'%;background:'+col+';border-radius:4px"></div></div></div>';
    });
    h+='</div>';
  }

  // Complétude par adversaire (France) / par club (Club) — tableau complet triable
  (function(){
    var g={},cv=_coteN;
    var per=oppPer(),pd=data.filter(function(m){var y=parseInt(m.year)||0;return (!per.y1||y>=per.y1)&&(!per.y2||y<=per.y2);});
    pd.forEach(function(m){
      var names=isClub?[m.domicile,m.exterieur]:[m.domicile==='France'?m.exterieur:m.domicile];
      names.forEach(function(n){
        n=(n||'').trim();if(!n||(!isClub&&n==='France'))return;
        var o=g[n]=g[n]||{name:n,t:0,h:0,dt:0,dh:0,et:0,eh:0,val:0,nc:0};
        var home=isClub?(m.domicile||'').trim()===n:m.domicile==='France';
        o.t++;if(m.programme)o.h++;
        if(home){o.dt++;if(m.programme)o.dh++;}else{o.et++;if(m.programme)o.eh++;}
        if(_miss(m)){var v=cv(m);if(v)o.val+=v;else o.nc++;}
      });
    });
    var arr=Object.keys(g).map(function(k){var o=g[k];o.m=o.t-o.h;o.p=o.t?o.h/o.t:0;return o;});
    var st=window._oppSort||{k:'t',asc:false};
    arr.sort(function(a,b){var x=a[st.k],y=b[st.k];if(st.k==='name'){x=nm(x);y=nm(y);}return (x<y?-1:x>y?1:0)*(st.asc?1:-1)||b.t-a.t;});
    var tot={m:0,val:0};pd.forEach(function(m){if(_miss(m)){tot.m++;tot.val+=cv(m);}}); // compté par match (une finale de club concerne 2 clubs)
    var th=function(k,l,al){var on=st.k===k;return '<th onclick="setOppSort(\''+k+'\')" style="padding:7px 8px;text-align:'+(al||'right')+';font-size:10px;text-transform:uppercase;letter-spacing:1px;cursor:pointer;white-space:nowrap;color:'+(on?'var(--or)':'var(--gris)')+'">'+l+(on?(st.asc?' &#8593;':' &#8595;'):'')+'</th>';};
    var homeL=isClub?'1er nomm&#233;':'&#192; domicile',awayL=isClub?'2e nomm&#233;':'&#192; l\'ext&#233;rieur';
    h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px;margin-bottom:20px">';
    h+='<div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px;margin-bottom:10px"><div style="font-size:14px;font-weight:600;color:var(--blanc)">Compl&#233;tude par '+(isClub?'club':'adversaire')+'</div>'
      +'<div style="font-size:12px;color:var(--gris)">'+arr.length+' '+(isClub?'clubs':'adversaires')+' &bull; '+tot.m+' manquants &bull; valeur cot&#233;e des manquants : <b style="color:var(--or)">'+Math.round(tot.val).toLocaleString('fr-FR')+' &#8364;</b></div></div>';
    (function(){
      var cut=isClub?[1920,1945]:[1945,1960];
      var pres=[['Tout','',''],['Avant '+cut[0],'',cut[0]-1],['Avant '+cut[1],'',cut[1]-1],[cut[0]+'&#8211;'+(cut[1]-1),cut[0],cut[1]-1],['Depuis '+cut[1],cut[1],'']];
      var chip=function(l,a,b){var on=String(per.y1||'')===String(a)&&String(per.y2||'')===String(b);
        return '<button onclick="setOppPer(\''+a+'\',\''+b+'\')" style="font-family:inherit;font-size:12px;padding:4px 10px;border-radius:14px;cursor:pointer;border:1px solid '+(on?'var(--or)':'var(--bord)')+';background:'+(on?'rgba(232,200,76,.15)':'transparent')+';color:'+(on?'var(--or)':'var(--gris)')+'">'+l+'</button>';};
      h+='<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:10px"><span style="font-size:11px;color:var(--gris);text-transform:uppercase;letter-spacing:1px;margin-right:2px">P&#233;riode</span>';
      pres.forEach(function(p){h+=chip(p[0],p[1],p[2]);});
      var inp='width:58px;font-family:inherit;font-size:12px;padding:4px 6px;border-radius:6px;border:1px solid var(--bord);background:var(--carte2);color:var(--blanc)';
      h+='<span style="font-size:12px;color:var(--gris);margin-left:6px">ou de</span><input id="opp-y1" inputmode="numeric" maxlength="4" placeholder="'+(isClub?'1892':'1906')+'" value="'+(per.y1||'')+'" style="'+inp+'" onchange="setOppPer(this.value,document.getElementById(\'opp-y2\').value)">'
        +'<span style="font-size:12px;color:var(--gris)">&#224;</span><input id="opp-y2" inputmode="numeric" maxlength="4" placeholder="'+(isClub?'2025':'2026')+'" value="'+(per.y2||'')+'" style="'+inp+'" onchange="setOppPer(document.getElementById(\'opp-y1\').value,this.value)"></div>';
    })();
    h+='<div style="overflow-x:auto;max-height:520px;overflow-y:auto;border:1px solid var(--bord);border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead style="position:sticky;top:0;background:#0d1018"><tr>'
      +th('name',isClub?'Club':'Adversaire','left')+th('t','Matchs')+th('h','Poss&#233;d&#233;s')+th('m','Manquants')+th('p','%')
      +'<th style="padding:7px 8px;text-align:right;font-size:10px;text-transform:uppercase;letter-spacing:1px;color:var(--gris);white-space:nowrap">'+homeL+'</th>'
      +'<th style="padding:7px 8px;text-align:right;font-size:10px;text-transform:uppercase;letter-spacing:1px;color:var(--gris);white-space:nowrap">'+awayL+'</th>'
      +th('val','Valeur manq.')+'</tr></thead><tbody>';
    arr.forEach(function(o){
      var p=Math.round(o.p*100),col=p>=70?'var(--ok)':p>=40?'var(--or)':'var(--ko)';
      h+='<tr style="border-top:1px solid #ECE7DA;cursor:pointer" onclick="filterFromStats(\''+(isClub?'club':'opp')+'\',\''+o.name.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+'\',1)" title="Voir ces matchs">'
        +'<td style="padding:6px 8px;color:var(--blanc);font-weight:600">'+o.name+'</td>'
        +'<td style="padding:6px 8px;text-align:right;color:var(--gris)">'+o.t+'</td>'
        +'<td style="padding:6px 8px;text-align:right">'+o.h+'</td>'
        +'<td style="padding:6px 8px;text-align:right;color:'+(o.m?'var(--ko)':'var(--ok)')+';font-weight:700">'+(o.m||'&#10003;')+'</td>'
        +'<td style="padding:6px 8px;text-align:right;min-width:90px"><div style="display:flex;align-items:center;gap:6px;justify-content:flex-end"><div style="width:44px;height:6px;background:rgba(15,27,51,.05);border-radius:3px;overflow:hidden"><div style="height:100%;width:'+p+'%;background:'+col+'"></div></div><b style="color:'+col+'">'+p+'%</b></div></td>'
        +'<td style="padding:6px 8px;text-align:right;color:var(--gris)">'+o.dh+'/'+o.dt+'</td>'
        +'<td style="padding:6px 8px;text-align:right;color:var(--gris)">'+o.eh+'/'+o.et+'</td>'
        +'<td style="padding:6px 8px;text-align:right;color:var(--or);white-space:nowrap">'+(o.val?Math.round(o.val).toLocaleString('fr-FR')+' &#8364;':'')+(o.nc&&o.m?'<span style="color:var(--gris);font-size:11px"> +'+o.nc+' NC</span>':'')+'</td></tr>';
    });
    h+='</tbody></table></div><div style="font-size:11px;color:var(--gris);margin-top:6px">Clique un en-t&#234;te pour trier, une ligne pour voir les matchs (sur la p&#233;riode choisie). NC = manquant sans cote.</div></div>';
  })();

  // Two columns: opponents (France) + old missing
  h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px" class="stats-2col">';
  if(!isClub){
    h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px">';
    h+='<div style="font-size:14px;font-weight:600;color:var(--blanc);margin-bottom:12px">Top adversaires</div>';
    topOpp.forEach(function(o){
      var p=Math.round(o.h/o.t*100);
      h+='<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px solid #ECE7DA;cursor:pointer" onclick="filterFromStats(\'opp\',\''+o.name.replace(/'/g,"\\'")+'\')" title="Voir ces matchs">';
      h+='<span style="font-size:13px;color:var(--blanc)">'+o.name+'</span>';
      h+='<span style="font-size:12px;color:var(--gris)">'+o.h+'/'+o.t+' <span style="color:var(--or)">'+p+'%</span></span></div>';
    });
    h+='</div>';
  }else{
    // For clubs: top clubs by finals appearances
    var clubApp={};
    data.forEach(function(m){
      [m.domicile,m.exterieur].forEach(function(t){
        if(!t)return;
        if(!clubApp[t])clubApp[t]={total:0,have:0};
        clubApp[t].total++;if(m.programme)clubApp[t].have++;
      });
    });
    var topClubs=Object.keys(clubApp).map(function(k){return{name:k,t:clubApp[k].total,h:clubApp[k].have};});
    topClubs.sort(function(a,b){return b.t-a.t;});topClubs=topClubs.slice(0,10);
    h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px">';
    h+='<div style="font-size:14px;font-weight:600;color:var(--blanc);margin-bottom:12px">Clubs les plus pr&#233;sents en finale</div>';
    topClubs.forEach(function(o){
      h+='<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px solid #ECE7DA">';
      h+='<span style="font-size:13px;color:var(--blanc)">'+o.name+'</span>';
      h+='<span style="font-size:12px;color:var(--gris)">'+o.t+' finale'+(o.t>1?'s':'')+'</span></div>';
    });
    h+='</div>';
  }
  h+='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:18px 20px">';
  h+='<div style="font-size:14px;font-weight:600;color:var(--blanc);margin-bottom:12px">Manquants avant '+oldThreshold+'</div>';
  if(!oldMiss.length){
    h+='<div style="font-size:13px;color:var(--ok)">&#10003; Complet avant '+oldThreshold+'&#160;!</div>';
  }else{
    oldMiss.slice(0,12).forEach(function(m){
      h+='<div style="padding:5px 0;border-bottom:1px solid #ECE7DA;cursor:pointer;display:flex;justify-content:space-between" onclick="switchTab('+(isClub?3:0)+');setTimeout(function(){openModal('+m.id+')},150)">';
      h+='<span style="font-size:12px;color:var(--blanc)">'+m.match+'</span>';
      h+='<span style="font-size:11px;color:var(--gris)">'+m.date+'</span></div>';
    });
    if(oldMiss.length>12)h+='<div style="font-size:12px;color:var(--gris);margin-top:8px">... et '+(oldMiss.length-12)+' autres</div>';
  }
  h+='</div></div>';

  // Market box (France only)
  if(!isClub){
    h+='<div id="market-box" style="display:none;background:var(--carte);border:1px solid #B9C6E6;border-radius:10px;padding:18px 20px;margin-bottom:20px">';
    h+='<div style="font-size:14px;font-weight:600;color:#2A52B8;margin-bottom:12px">&#128269; Prix du march&#233;</div>';
    h+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">';
    h+='<a href="https://www.mullockjones.co.uk/past-auctions" target="_blank" style="display:block;background:#F3F6FC;border:1px solid #B9C6E6;border-radius:7px;padding:10px 12px;text-decoration:none"><div style="font-size:12px;font-weight:600;color:#2A52B8">Mullock Jones &#8599;</div></a>';
    h+='<a href="https://www.rugbyrelics.com" target="_blank" style="display:block;background:rgba(93,232,149,.06);border:1px solid rgba(93,232,149,.25);border-radius:7px;padding:10px 12px;text-decoration:none"><div style="font-size:12px;font-weight:600;color:var(--ok)">Rugby Relics &#8599;</div></a>';
    h+='<a href="https://www.ebay.fr/sch/i.html?_nkw=programme+rugby+france" target="_blank" style="display:block;background:rgba(240,208,128,.06);border:1px solid rgba(240,208,128,.25);border-radius:7px;padding:10px 12px;text-decoration:none"><div style="font-size:12px;font-weight:600;color:var(--or2)">eBay France &#8599;</div></a>';
    h+='</div></div>';
  }

  document.getElementById('stats-content').innerHTML=h;
}

function dcard(label,col,big,sub,id){
  var click=id?' onclick="switchTab(0);setTimeout(function(){openModal('+id+')},150)" style="cursor:pointer"':'';
  var s='<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:14px 16px"'+(id?click:'')+'>';
  s+='<div style="font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--gris);margin-bottom:6px">'+label+'</div>';
  s+='<div style="font-family:var(--titre);font-weight:700;font-size:24px;color:'+col+';line-height:1">'+big+'</div>';
  s+='<div style="font-size:12px;color:var(--blanc);margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+sub+'</div>';
  s+='</div>';
  return s;
}

function scard(val,col,title,sub){
  return '<div style="background:var(--carte);border:1px solid var(--bord);border-radius:9px;padding:14px 16px;text-align:center">'
    +'<div style="font-family:var(--titre);font-weight:700;font-size:32px;color:'+col+';line-height:1">'+val+'</div>'
    +'<div style="font-size:13px;font-weight:600;color:var(--blanc);margin-top:2px">'+title+'</div>'
    +'<div style="font-size:11px;color:var(--gris);margin-top:2px">'+sub+'</div></div>';
}

function toggleMarket(){
  var b=document.getElementById('market-box');
  if(b){b.style.display=b.style.display==='none'?'block':'none';}
}

function toast(msg){
  var t=document.getElementById('toast');t.innerHTML=msg;t.classList.add('show');
  setTimeout(function(){t.classList.remove('show');},2500);
}

/* IMPORT */
function openImport(mode){
  window._importMode = mode || 'france';
  document.getElementById('imp').style.display='block';
  // Reset state
  impFiles=[];impRes=[];
  document.getElementById('imp-s2').style.display='none';
  document.getElementById('imp-s3').style.display='none';
  document.getElementById('imp-ptxt').textContent='';
}
function closeImport(){document.getElementById('imp').style.display='none';}

function impNm(s){
  if(!s)return'';s=s.toLowerCase();
  [['é','e'],['è','e'],['ê','e'],['ë','e'],['à','a'],['â','a'],['ä','a'],
   ['î','i'],['ï','i'],['ô','o'],['ö','o'],['ù','u'],['û','u'],['ü','u'],
   ['ç','c'],['œ','oe'],['æ','ae'],["'",''],['–',''],['−',''],
   ['-',''],['_',''],['.',' '],[' ','']].forEach(function(p){s=s.split(p[0]).join(p[1]);});
  s=s.replace(/[^a-z0-9]/g,'');
  Object.keys(ABBREV).forEach(function(k){s=s.split(k).join(ABBREV[k]);});
  return s;
}

function impPf(name){
  var n=name;
  for(var xi=0;xi<3;xi++){var n2=n.replace(/\.(jpe?g|png|pdf)$/i,'');if(n2===n)break;n=n2;}
  n=n.replace(/\.{2,}/g,'').replace(/[)([\]]/g,'-');
  n=n.replace(/^(\d{4})[-_](\d{2})[-_](\d{2})/,function(m,y,mo,d){return y+'-'+mo+'-'+d;});
  n=n.replace(/^(\d{4}-\d{2})-_/,'$1-01_');
  n=n.replace(/^(\d{4}-\d{2})-([A-Za-z])/,'$1-01_$2');
  var m=n.match(/^(\d{4})-(\d{2})-(\d{2})[-_](.+?)[-_](Couv|FdM)/i);
  if(!m)return null;
  return{yr:m[1],teams:m[4],type:m[5].toLowerCase()==='couv'?'couv':'fdm',df:m[3]+'/'+m[2]+'/'+m[1]};
}

function impTm(raw,dom,ext){
  var r=impNm(raw),d=impNm(dom),e=impNm(ext);
  return d.length>1&&e.length>1&&r.indexOf(d)>=0&&r.indexOf(e)>=0;
}

function impGo(fl){
  if(!fl||!fl.length)return;
  impFiles=[];impRes=[];
  document.getElementById('imp-s2').style.display='none';
  document.getElementById('imp-s3').style.display='none';
  var arr=Array.from(fl),tot=arr.length,done=0;
  document.getElementById('imp-pw').style.display='block';
  document.getElementById('imp-ptxt').textContent='Chargement...';
  function nx(i){
    if(i>=arr.length){impOnDone();return;}
    var f=arr[i],rd=new FileReader();
    rd.onload=function(e){
      impFiles.push({name:f.name,file:f,url:e.target.result,p:impPf(f.name)});
      done++;
      document.getElementById('imp-pb').style.width=Math.round(done/tot*100)+'%';
      if(done%30===0||done===tot)document.getElementById('imp-ptxt').textContent='Charg&#233; '+done+'/'+tot+'...';
      setTimeout(function(){nx(i+1);},0);
    };
    rd.onerror=function(){done++;setTimeout(function(){nx(i+1);},0);};
    rd.readAsDataURL(f);
  }
  nx(0);
}

function impOnDone(){
  document.getElementById('imp-ptxt').textContent=impFiles.length+' fichiers. Analyse...';
  setTimeout(impMatch,60);
}

function impMatch(){
  var mode = window._importMode || 'france';
  var sourceData = allData.filter(function(m){ 
    return mode==='club' ? m.categorie==='club' : m.categorie!=='club'; 
  });
  var bd={};
  sourceData.forEach(function(m){if(!bd[m.date])bd[m.date]=[];bd[m.date].push(m);});
  impRes=[];
  impFiles.forEach(function(f){
    var p=f.p;
    if(!p){impRes.push({f:f,m:null,s:'er',r:'Format non reconnu'});return;}
    var cands=bd[p.df]||[],found=null,st='er';
    if(cands.length===1){found=cands[0];st='ok';}
    else if(cands.length>1){
      cands.forEach(function(c){if(!found&&impTm(p.teams,c.domicile,c.exterieur)){found=c;st='ok';}});
      if(!found){found=cands[0];st='wn';}
    }else{
      var yr=sourceData.filter(function(m){return m.year===p.yr;}),best=null,bs=0;
      yr.forEach(function(m){
        var sc=0;
        if(impNm(m.domicile).length>1&&impNm(p.teams).indexOf(impNm(m.domicile))>=0)sc++;
        if(impNm(m.exterieur).length>1&&impNm(p.teams).indexOf(impNm(m.exterieur))>=0)sc++;
        if(sc>bs){bs=sc;best=m;}
      });
      if(best&&bs>=2){found=best;st='wn';}
    }
    impRes.push({f:f,m:found,s:st,t:p?p.type:''});
  });
  document.getElementById('imp-s2').style.display='block';
  impStats('imp-sg');impTable();
}

function impSc(v,c,l){return'<div class="imp-sc"><div class="imp-sv" style="color:'+c+'">'+v+'</div><div class="imp-sl">'+l+'</div></div>';}
function impStats(id){
  var ok=impRes.filter(function(r){return r.s==='ok';}).length;
  var wn=impRes.filter(function(r){return r.s==='wn';}).length;
  var er=impRes.filter(function(r){return r.s==='er';}).length;
  document.getElementById(id).innerHTML=impSc(impRes.length,'#c9a84c','Fichiers')+impSc(ok,'var(--ok)','Exacts')+impSc(wn,'#e0c060','Approx.')+impSc(er,'var(--ko)','Non trouv&#233;s');
}
function impTab(t,el){
  impTabCur=t;
  document.querySelectorAll('.imp-tab').forEach(function(b){b.classList.remove('on');});
  el.classList.add('on');impTable();
}
function impTable(){
  var rows=impRes.filter(function(r){
    if(impTabCur==='ok')return r.s==='ok';
    if(impTabCur==='wn')return r.s==='wn';
    if(impTabCur==='er')return r.s==='er';
    return true;
  });
  document.getElementById('imp-tb').innerHTML=rows.map(function(r){
    var img=r.f&&r.f.url?'<img style="width:32px;height:32px;object-fit:cover;border-radius:4px" src="'+r.f.url+'" alt="">':'';
    var tp=r.t==='couv'?'<span class="bx bx-cv">Couv.</span>':r.t==='fdm'?'<span class="bx bx-fm">FdM</span>':'<span class="bx bx-er">?</span>';
    var mc=r.m?'<b style="font-size:12px">'+r.m.match+'</b><br><span style="font-size:11px;color:var(--gris)">'+r.m.date+'</span>':'<span style="color:var(--ko);font-size:11px">'+(r.r||'Introuvable')+'</span>';
    var st=r.s==='ok'?'<span class="bx bx-ok">Exact</span>':r.s==='wn'?'<span class="bx bx-wn">Approx.</span>':'<span class="bx bx-er">Non trouv&#233;</span>';
    return'<tr><td>'+img+'</td><td style="font-family:monospace;font-size:11px;color:#7A5A00;max-width:200px;word-break:break-all">'+r.f.name+'</td><td>'+tp+'</td><td>'+mc+'</td><td>'+st+'</td></tr>';
  }).join('')||'<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--gris)">Aucun r&#233;sultat</td></tr>';
}

async function impUpload(){
  if(!(await needAuth()))return;
  var todo=impRes.filter(function(r){return r.m&&r.s!=='er';});
  if(!todo.length){alert('Aucun fichier correspondant.');return;}
  document.getElementById('imp-btn-up').disabled=true;
  document.getElementById('imp-s3').style.display='block';
  document.getElementById('imp-gp').style.display='block';
  document.getElementById('imp-gd').style.display='none';
  var tot=todo.length,done=0,errs=0,errLog=[];
  for(var i=0;i<todo.length;i++){
    var r=todo[i];
    var field=r.t==='couv'?'image_couverture':'image_feuille';
    var ext=r.f.name.split('.').pop().toLowerCase();
    var path='match_'+r.m.id+'_'+r.t+'_'+Date.now()+'.'+ext;
    try{
      // Scan allégé seulement s'il est très grand (> 2600 px) : même définition que les scans actuels, qualité JPEG 0,9 (aucune perte visible)
      var body=r.f.file,du=null;
      try{du=await new Promise(function(ok,ko){var fr=new FileReader();fr.onload=function(e){ok(e.target.result);};fr.onerror=ko;fr.readAsDataURL(r.f.file);});
        var sm=await shrinkImage(du,2600,0.9);if(sm&&sm.size<r.f.file.size*0.85){body=sm;path=path.replace(/\.[a-z0-9]+$/i,'.jpg');}}catch(e){}
      var up=await sb.storage.from('programmes').upload(path,body,{contentType:'image/jpeg',upsert:true});
      if(up.error)throw up.error;
      if(r.t==='couv'&&du)await storeVig(du,path);
      var pu=sb.storage.from('programmes').getPublicUrl(path);
      var url=pu.data.publicUrl;
      var upd={};upd[field]=url; // un scan n'implique pas la possession : le statut n'est pas touché
      var ur=await sb.from('programmes').update(upd).eq('id',r.m.id);
      if(ur.error)throw ur.error;
      var idx=allData.findIndex(function(m){return m.id===r.m.id;});
      if(idx>=0)allData[idx][field]=url;
      done++;
    }catch(e){errs++;errLog.push(r.f.name+': '+(e.message||e));if(errLog.length>4)errLog.shift();}
    document.getElementById('imp-gn').textContent=done+errs;
    document.getElementById('imp-gpb').style.width=Math.round((done+errs)/tot*100)+'%';
    document.getElementById('imp-gt').textContent='sur '+tot+(errs?' ('+errs+' erreurs)':'');
    if(errLog.length)document.getElementById('imp-gerr').textContent=errLog.join('\n');
  }
  document.getElementById('imp-s3t').textContent='Upload terminé';
  document.getElementById('imp-gp').style.display='none';
  document.getElementById('imp-gd').style.display='block';
  var nC=impRes.filter(function(r){return r.t==='couv'&&r.s!=='er';}).length;
  var nF=impRes.filter(function(r){return r.t==='fdm'&&r.s!=='er';}).length;
  document.getElementById('imp-sg3').innerHTML=impSc(done,'var(--ok)','Upload&#233;es')+impSc(errs,'var(--ko)','Erreurs')+impSc(nC,'#2A52B8','Couvertures')+impSc(nF,'#d090f0','FdM');
}

document.getElementById('imp-fi').addEventListener('change',function(){impGo(this.files);});
var impDz=document.getElementById('imp-dz');
impDz.addEventListener('dragover',function(e){e.preventDefault();impDz.style.borderColor='var(--or)';});
impDz.addEventListener('dragleave',function(){impDz.style.borderColor='var(--bord)';});
impDz.addEventListener('drop',function(e){e.preventDefault();impDz.style.borderColor='var(--bord)';impGo(e.dataTransfer.files);});

/* LISTENERS */
var applyFDeb=debounce(function(){curPage=1;applyF();},150);
['f-s','f-y1','f-y2','f-l'].forEach(function(id){document.getElementById(id).addEventListener('input',applyFDeb);});
['f-t','f-e'].forEach(function(id){document.getElementById(id).addEventListener('change',function(){curPage=1;applyF();});});

/* START */

/* ZOOM */
function openZoom(src, label){
  if(!src) return;
  document.getElementById('zoom-img').src=src;
  document.getElementById('zoom-lbl').textContent=label||'';
  document.getElementById('zoom-ov').classList.add('open');
}
function closeZoom(){
  document.getElementById('zoom-ov').classList.remove('open');
}
document.addEventListener('keydown',function(e){if(e.key==='Escape')closeZoom();});


/* ===== EXPORTS ===== */
function _isClubView(){var v=document.getElementById('view-club');return !!(v&&v.style.display!=='none');}
function _dkey(m){var p=(m.date||'').split('/');return p.length===3?p[2]+p[1]+p[0]:String(m.year||'');}

function getExportData(filter, scope, y1, y2) {
  if(filter==='current') return scope==='club' ? clubFiltered : filtered;
  var data = allData.filter(function(m) {
    if(scope==='club' ? m.categorie!=='club' : m.categorie==='club') return false;
    var yr=+m.year||0; if(yr<y1||yr>y2) return false;
    if(filter === 'doublons') return m.quantite > 1;
    if(filter === 'collection') return !!m.programme;
    if(filter === 'manquants') return _miss(m);
    return true;
  });
  return data.sort(function(a,b){return _dkey(a)<_dkey(b)?-1:_dkey(a)>_dkey(b)?1:0;});
}

/* Fenêtre de choix d'export (France et Club) */
function openExport(format) {
  var club=_isClubView();
  var y1=(document.getElementById(club?'cf-y1':'f-y1')||{}).value||'';
  var y2=(document.getElementById(club?'cf-y2':'f-y2')||{}).value||'';
  var old=document.getElementById('exp-modal'); if(old) old.remove();
  var inp='width:70px;padding:6px 8px;background:var(--carte2);border:1px solid var(--bord);border-radius:6px;color:var(--blanc);font-size:14px';
  var lab='display:block;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--gris);margin:14px 0 6px';
  var opt=function(v,t,chk){return '<label style="display:block;padding:5px 0;cursor:pointer"><input type="radio" name="exp-what" value="'+v+'"'+(chk?' checked':'')+'> '+t+'</label>';};
  var btn=function(f,t){return '<button onclick="runExport(\''+f+'\')" style="flex:1;padding:9px;border-radius:6px;cursor:pointer;font-weight:700;border:1px solid var(--or);'+(f===format?'background:var(--or);color:#111':'background:none;color:var(--or)')+'">'+t+'</button>';};
  var h='<div id="exp-modal" onclick="if(event.target===this)this.remove()" style="position:fixed;inset:0;background:rgba(15,27,51,.55);z-index:300;display:flex;align-items:center;justify-content:center;padding:16px">'
    +'<div style="background:var(--carte);border:1px solid var(--bord);border-radius:10px;padding:20px;width:100%;max-width:360px;color:var(--blanc)">'
    +'<div style="font-family:var(--titre);font-weight:700;font-size:22px;letter-spacing:2px;color:var(--or)">Exporter &mdash; '+(club?'Club':'France')+'</div>'
    +'<span style="'+lab+'">Contenu</span>'
    +opt('manquants','&#10060; Manquants',true)+opt('doublons','&#215;2 Doublons')+opt('collection','&#9989; Ma collection')+opt('current','&#128269; Vue actuelle (tous mes filtres)')
    +'<span style="'+lab+'">P&#233;riode <span style="text-transform:none;letter-spacing:0">(vide = tout)</span></span>'
    +'<input id="exp-y1" type="text" maxlength="4" placeholder="'+(club?'1892':'1906')+'" value="'+y1+'" style="'+inp+'"> &#8594; '
    +'<input id="exp-y2" type="text" maxlength="4" placeholder="2026" value="'+y2+'" style="'+inp+'">'
    +'<div id="exp-note" style="font-size:11px;color:var(--gris);margin-top:4px;display:none">La vue actuelle utilise la p&#233;riode de la barre de filtres.</div>'
    +'<label style="display:block;margin-top:16px;cursor:pointer;font-size:15px"><input type="checkbox" id="exp-cote" checked> Inclure les cotes</label>'
    +'<div style="display:flex;gap:8px;margin-top:18px">'+btn('xlsx','Excel')+btn('pdf','PDF')+btn('csv','CSV')+'</div>'
    +'</div></div>';
  document.body.insertAdjacentHTML('beforeend',h);
  document.querySelectorAll('input[name="exp-what"]').forEach(function(r){r.onchange=function(){
    var cur=r.value==='current'&&r.checked;
    document.getElementById('exp-y1').disabled=cur;document.getElementById('exp-y2').disabled=cur;
    document.getElementById('exp-note').style.display=cur?'block':'none';
  };});
}

function runExport(format) {
  var scope=_isClubView()?'club':'france';
  var filter=(document.querySelector('input[name="exp-what"]:checked')||{}).value||'manquants';
  var y1=+document.getElementById('exp-y1').value||1800;
  var y2=+document.getElementById('exp-y2').value||2100;
  var withCote=document.getElementById('exp-cote').checked;
  var data=getExportData(filter,scope,y1,y2);
  var names={manquants:'Manquants',doublons:'Doublons',collection:'Ma Collection',current:'Selection'};
  var label=names[filter]+(scope==='club'?' Club':'');
  var periode=(filter!=='current'&&(document.getElementById('exp-y1').value||document.getElementById('exp-y2').value))?(' '+(document.getElementById('exp-y1').value||'...')+'-'+(document.getElementById('exp-y2').value||'...')):'';
  var fname='rugby_'+(label+periode).toLowerCase().replace(/[ .]+/g,'_').replace(/_+$/,'');
  document.getElementById('exp-modal').remove();
  if(!data.length){toast('Aucun programme &#224; exporter');return;}
  if(format==='xlsx') _exportXLSX(data,label+periode,fname,withCote,filter,scope);
  else if(format==='pdf') _exportPDF(data,label+periode,withCote);
  else _exportCSV(data,fname,withCote);
}

function exportXLSX(){ openExport('xlsx'); }
function exportPDF(){ openExport('pdf'); }
function exportCSV(){ openExport('csv'); }

/* Adversaire de la France (pour trier par pays) */
function _adversaire(m){
  var d=m.domicile||'',x=m.exterieur||'';
  if(!d&&!x){var p=(m.match||'').split(/\s+[\u2013\u2014-]\s+/);d=p[0]||'';x=p[1]||'';}
  var isF=function(t){return nm(t).indexOf('france')>=0;};
  if(isF(d)&&!isF(x))return x.trim();
  if(isF(x)&&!isF(d))return d.trim();
  return (d+(x?' / '+x:'')).trim();
}
function _dateCell(s){var p=(s||'').split('/');return p.length===3?new Date(+p[2],+p[1]-1,+p[0],12):(s||'');}

function _exportXLSX(data,label,fname,withCote,filter,scope) {
  var rows = data.map(function(m) {
    var r = {'Date': _dateCell(m.date)};
    if(scope==='club'){r['Domicile']=m.domicile||'';r['Ext\u00e9rieur']=m.exterieur||'';}
    else r['Adversaire']=_adversaire(m);
    r['Match']=m.match||'';r['Lieu']=m.lieu||'';r['Score']=m.score||'';
    if(filter==='doublons') r['Quantit\u00e9']=m.quantite||0; else r['Poss\u00e9d\u00e9']=m.programme?'Oui':_recu(m)?'En cours de r\u00e9ception':(m.sans_programme?'Non (sans programme ?)':'Non');
    if(withCote){r['Prix d\u2019achat (\u20ac)']=_prixN(m)||'';r['Cote march\u00e9 (\u20ac)']=_marcheN(m)||'';r['Source cote']=m.cote_source||'';}
    return r;
  });
  var ws = XLSX.utils.json_to_sheet(rows, {cellDates:true, dateNF:'dd/mm/yyyy'});
  ws['!cols'] = [{wch:12}].concat(scope==='club'?[{wch:22},{wch:22}]:[{wch:20}]).concat([{wch:32},{wch:38},{wch:12},{wch:12}]).concat(withCote?[{wch:14},{wch:16},{wch:26}]:[]);
  ws['!autofilter'] = {ref: ws['!ref']};
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, label.substring(0,31));
  XLSX.writeFile(wb, fname + '.xlsx');
  toast('&#11015; Excel export\u00e9 : ' + rows.length + ' lignes');
}

function _exportCSV(data,fname,withCote){
  var h=['Date','Adversaire','Match','Domicile','Exterieur','Lieu','Programme','Score','Etat'].concat(withCote?['Prix achat','Cote marche','Source cote']:[]).concat(['Quantite','Notes']);
  var rows=data.map(function(m){
    var v=[m.date,_adversaire(m),m.match,m.domicile,m.exterieur,m.lieu,m.programme?'Oui':_recu(m)?'En cours de r\u00e9ception':(m.sans_programme?'Non (sans programme ?)':'Non'),m.score,m.etat].concat(withCote?[_prixN(m)||'',_marcheN(m)||'',m.cote_source]:[]).concat([m.quantite,m.notes]);
    return v.map(function(x){return'"'+String(x||'').replace(/"/g,'""')+'"';}).join(',');
  });
  var blob=new Blob(['﻿'+h.join(',')+String.fromCharCode(10)+rows.join(String.fromCharCode(10))],{type:'text/csv;charset=utf-8;'});
  var u=URL.createObjectURL(blob);var a=document.createElement('a');a.href=u;a.download=fname+'.csv';a.click();URL.revokeObjectURL(u);
  toast('&#11015; CSV exporté : ' + data.length + ' lignes');
}

function _exportPDF(data,label,withCote) {
  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + label + '</title>';
  html += '<style>';
  html += 'body{font-family:Arial,sans-serif;font-size:11px;margin:20px}';
  html += 'h1{font-size:16px;color:#1a3a1a;border-bottom:2px solid #c9a84c;padding-bottom:6px;margin-bottom:12px}';
  html += '.meta{color:#666;margin-bottom:14px;font-size:10px}';
  html += 'table{width:100%;border-collapse:collapse;font-size:10px}';
  html += 'th{background:#1a3a1a;color:#7A5A00;padding:5px 7px;text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:.5px}';
  html += 'tr:nth-child(even){background:#f8f8f0}';
  html += 'td{padding:4px 7px;border-bottom:1px solid #e8e8e0;vertical-align:top}';
  html += '.badge-y{background:#d4edda;color:#155724;padding:1px 5px;border-radius:3px;font-size:9px}';
  html += '.badge-n{background:#f8d7da;color:#721c24;padding:1px 5px;border-radius:3px;font-size:9px}';
  html += '.cote{color:#8b6914;font-weight:bold}';
  html += '.qty{background:#fff3cd;color:#856404;padding:1px 4px;border-radius:3px;font-weight:bold}';
  html += '@media print{body{margin:10px}.no-print{display:none}}';
  html += '</style></head><body>';
  html += '<div class="no-print" style="margin-bottom:12px"><button onclick="window.print()" style="padding:8px 16px;background:#1a3a1a;color:#7A5A00;border:none;border-radius:4px;cursor:pointer;font-size:13px">&#128424; Imprimer / Sauvegarder en PDF</button></div>';
  html += '<h1>&#127945; Ma Collection Rugby &mdash; ' + label + '</h1>';
  html += '<div class="meta">Généré le ' + new Date().toLocaleDateString('fr-FR') + ' &bull; ' + data.length + ' programmes</div>';
  html += '<table><thead><tr><th>Date</th><th>Match</th><th>Lieu</th><th>Score</th><th>Collection</th><th>Qté</th>' + (withCote?'<th>Valeur</th>':'') + '<th>État</th></tr></thead><tbody>';
  data.forEach(function(m) {
    var badge = m.programme ? '<span class="badge-y">✓ Oui</span>' : _recu(m) ? '<span class="badge-y">En cours de réception</span>' : '<span class="badge-n">✗ Non' + (m.sans_programme?' (sans prog. ?)':'') + '</span>';
    var qty = m.quantite > 1 ? '<span class="qty">×' + m.quantite + '</span>' : (m.quantite||0);
    html += '<tr><td>' + (m.date||'') + '</td><td><b>' + (m.match||'') + '</b></td>';
    html += '<td style="color:#666">' + (m.lieu||'').substring(0,40) + '</td><td><b>' + (m.score||'') + '</b></td>';
    html += '<td>' + badge + '</td><td>' + qty + '</td>';
    if(withCote) html += '<td>' + (_coteN(m) ? '<span class="cote">' + _eur(_coteN(m)) + '</span>' : '') + '</td>';
    html += '<td>' + (m.etat||'') + '</td></tr>';
  });
  html += '</tbody></table></body></html>';
  var w = window.open('', '_blank');
  if(!w){toast('Autorise les fenêtres pop-up pour le PDF');return;}
  w.document.write(html);
  w.document.close();
  toast('&#11015; PDF prêt — clique Imprimer dans la nouvelle fenêtre');
}


/* ===== MAP & TIMELINE ===== */
var _mapInit=false, _leafletMap=null;

// Stadium coordinates database
var STADIUMS = {
  'Paris':           [48.8566, 2.3522],
  'Parc des Princes':[48.8414, 2.2530],
  'Stade de France': [48.9244, 2.3601],
  'Colombes':        [48.9175, 2.2517],
  'Twickenham':      [51.4521,-0.3419],
  'Cardiff':         [51.4782,-3.1826],
  'Dublin':          [53.3498,-6.2603],
  'Edinburgh':       [55.9533,-3.1883],
  'Murrayfield':     [55.9463,-3.2419],
  'Lansdowne':       [53.3338,-6.2283],
  'Aviva':           [53.3338,-6.2283],
  'Auckland':        [-36.8485, 174.7633],
  'Wellington':      [-41.2865, 174.7762],
  'Christchurch':    [-43.5321, 172.6362],
  'Sydney':          [-33.8688, 151.2093],
  'Brisbane':        [-27.4698, 153.0251],
  'Melbourne':       [-37.8136, 144.9631],
  'Buenos Aires':    [-34.6037,-58.3816],
  'Johannesburg':    [-26.2041, 28.0473],
  'Cape Town':       [-33.9249, 18.4241],
  'Pretoria':        [-25.7479, 28.2293],
  'Durban':          [-29.8587, 31.0218],
  'Bloemfontein':    [-29.0852, 26.1596],
  'Tokyo':           [35.6762, 139.6503],
  'Rome':            [41.9028, 12.4964],
  'Yokohama':        [35.4437, 139.6380],
  'Toulouse':        [43.6047,  1.4442],
  'Lyon':            [45.7640,  4.8357],
  'Bordeaux':        [44.8378, -0.5792],
  'Marseille':       [43.2965,  5.3698],
  'Nantes':          [47.2184, -1.5536],
  'Lille':           [50.6292,  3.0573],
  'Grenoble':        [45.1885,  5.7245],
  'Bayonne':         [43.4923, -1.4748],
  'Toulon':          [43.1242,  5.9280],
  'Strasbourg':      [48.5734,  7.7521],
  'Montpellier':     [43.6108,  3.8767],
  'Rouen':           [49.4431,  1.0993],
  'Leicester':       [52.6369, -1.1398],
  'London':          [51.5074, -0.1278],
  'Belfast':         [54.5973, -5.9301],
  'Swansea':         [51.6214, -3.9436],
  'Newport':         [51.5842, -2.9977],
  'Denver':          [39.7392,-104.9903],
  'Chicago':         [41.8781,-87.6298],
  'Bucharest':       [44.4268, 26.1025],
  'Frankfurt':       [50.1109,  8.6821],
  'Berlin':          [52.5200, 13.4050],
  'Hannover':        [52.3759,  9.7320],
  'Suva':            [-18.1416, 178.4415],
  'Apia':            [-13.8506,-172.0047],
  'Milan':           [45.4654,  9.1859],
  'Naples':          [40.8518, 14.2681],
  'Padua':           [45.4064, 11.8768],
  'Anvers':          [51.2194,  4.4025],
  'Parme':           [44.8015, 10.3279],
  'Fukuoka':         [33.5904, 130.4017],
  'Oita':            [33.2382, 131.6126],
  'Kumamoto':        [32.8031, 130.7079],
  'Toyota':          [35.0837, 137.1564],
  'Hamilton':        [-37.7870, 175.2793],
  'Dunedin':         [-45.8788, 170.5028],
  'New Plymouth':    [-39.0556, 174.0752],
  'Invercargill':    [-46.4132, 168.3538],
  'Napier':          [-39.4928, 176.9120],
  'Blenheim':        [-41.5138, 173.9614],
  'Córdoba':         [-31.4201,-64.1888],
  'Mendoza':         [-32.8908,-68.8272],
  'Port Elizabeth':  [-33.9608, 25.6022]
};

function getCoords(lieu) {
  if(!lieu) return null;
  var l = lieu;
  for(var k in STADIUMS) {
    if(l.indexOf(k) >= 0) return STADIUMS[k];
  }
  // Country fallbacks
  if(l.indexOf('Angleterre') >= 0 || l.indexOf('England') >= 0) return [52.3555,-1.1743];
  if(l.indexOf('Galles') >= 0 || l.indexOf('Wales') >= 0) return [52.1307,-3.7837];
  if(l.indexOf('Irlande') >= 0 || l.indexOf('Ireland') >= 0) return [53.4129,-8.2439];
  if(l.indexOf('Ecosse') >= 0 || l.indexOf('Scotland') >= 0) return [56.4907,-4.2026];
  if(l.indexOf('France') >= 0) return [46.2276,2.2137];
  if(l.indexOf('Afrique du Sud') >= 0 || l.indexOf('South Africa') >= 0) return [-28.4793,24.6727];
  if(l.indexOf('Australie') >= 0 || l.indexOf('Australia') >= 0) return [-25.2744,133.7751];
  if(l.indexOf('Nouvelle-Z') >= 0 || l.indexOf('New Zealand') >= 0) return [-40.9006,174.8860];
  if(l.indexOf('Argentine') >= 0 || l.indexOf('Argentina') >= 0) return [-38.4161,-63.6167];
  if(l.indexOf('Japon') >= 0 || l.indexOf('Japan') >= 0) return [36.2048,138.2529];
  if(l.indexOf('Italie') >= 0 || l.indexOf('Italy') >= 0) return [41.8719,12.5674];
  if(l.indexOf('Roumanie') >= 0 || l.indexOf('Romania') >= 0) return [45.9432,24.9668];
  if(l.indexOf('Fidji') >= 0 || l.indexOf('Fiji') >= 0) return [-17.7134,178.0650];
  if(l.indexOf('Canada') >= 0) return [56.1304,-106.3468];
  if(l.indexOf('États-Unis') >= 0 || l.indexOf('USA') >= 0) return [37.0902,-95.7129];
  if(l.indexOf('Samoa') >= 0) return [-13.7590,-172.1046];
  if(l.indexOf('Tonga') >= 0) return [-21.1789,-175.1982];
  return null;
}

function setMapScope(scope){
  window._mapScope = scope;
  var el = document.getElementById('map-content');
  if(el) el.dataset.rendered = '';
  renderMapTimeline();
}

function renderMapTimeline() {
  if(!allData.length) return;
  var el = document.getElementById('map-content');
  // Skip rebuild if already rendered (perf)
  if(el.dataset.rendered === '1' && _leafletMap){
    setTimeout(function(){ _leafletMap.invalidateSize(); }, 100);
    return;
  }
  el.dataset.rendered = '1';
  
  var sc=window._mapScope||'france';
  el.innerHTML = '<div style="padding:0">'
    + '<div style="display:flex;gap:8px;padding:12px 16px 0">'
    + '<button onclick="setMapScope(\'france\')" style="flex:1;padding:9px;border-radius:8px;cursor:pointer;border:1px solid '+(sc!=='club'?'var(--rouge)':'var(--bord)')+';background:'+(sc!=='club'?'var(--encre)':'var(--carte)')+';color:'+(sc!=='club'?'#fff':'var(--gris)')+';font-family:var(--titre);font-weight:700;letter-spacing:1px;font-size:14px">&#127981; \u00c9quipe de France</button>'
    + '<button onclick="setMapScope(\'club\')" style="flex:1;padding:9px;border-radius:8px;cursor:pointer;border:1px solid '+(sc==='club'?'var(--or)':'var(--bord)')+';background:'+(sc==='club'?'var(--encre)':'var(--carte)')+';color:'+(sc==='club'?'#fff':'var(--gris)')+';font-family:var(--titre);font-weight:700;letter-spacing:1px;font-size:14px">&#127942; Finales Clubs</button>'
    + '</div>'
    + '<div style="display:flex;border-bottom:1px solid var(--bord);background:#13171d">'
    + '<button class="tab-btn on" id="subtab-map" onclick="showSubTab(\'map\')">&#127758; Carte des stades</button>'
    + '<button class="tab-btn" id="subtab-tl" onclick="showSubTab(\'tl\')">&#128336; Timeline</button>'
    + '</div>'
    + '<div id="subtab-map-content" style="height:calc(100vh - 160px);min-height:500px"><div id="leaflet-map" style="width:100%;height:100%"></div></div>'
    + '<div id="subtab-tl-content" style="display:none;padding:20px 24px;max-width:1100px;margin:0 auto;max-height:calc(100vh - 160px);overflow-y:auto"><div id="tl-inner"></div></div>'
    + '</div>';

  initMap();
  buildTimeline();
}

function showSubTab(t) {
  document.getElementById('subtab-map-content').style.display = t==='map'?'block':'none';
  document.getElementById('subtab-tl-content').style.display = t==='tl'?'block':'none';
  document.getElementById('subtab-map').classList.toggle('on', t==='map');
  document.getElementById('subtab-tl').classList.toggle('on', t==='tl');
  if(t==='map' && _leafletMap) setTimeout(function(){ _leafletMap.invalidateSize(); }, 100);
}

function initMap() {
  if(_leafletMap){ _leafletMap.remove(); _leafletMap=null; }
  var _scope=window._mapScope||'france';
  var _isClub=_scope==='club';
  _leafletMap = L.map('leaflet-map', {zoomControl:true}).setView([46.5, 5], 4);
  // Fond OpenStreetMap (sans clé), assombri en CSS (.tiles-dark) : CARTO exige désormais une clé API
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom:18, className:'tiles-dark'
  }).addTo(_leafletMap);

  // Group matches by location
  var locGroups = {};
  allData.filter(function(m){return _isClub?m.categorie==='club':m.categorie!=='club';}).forEach(function(m) {
    var coords = getCoords(m.lieu || '');
    if(!coords) return;
    var key = coords[0].toFixed(2) + ',' + coords[1].toFixed(2);
    if(!locGroups[key]) locGroups[key] = {coords:coords, lieu:m.lieu, matches:[], have:0, total:0};
    locGroups[key].matches.push(m);
    locGroups[key].total++;
    if(m.programme) locGroups[key].have++;
  });

  // Add circles
  Object.values(locGroups).forEach(function(g) {
    var pct = g.total > 0 ? g.have/g.total : 0;
    var color = pct >= 0.7 ? 'var(--ok)' : pct >= 0.4 ? '#7A5A00' : 'var(--ko)';
    var r = Math.max(6, Math.min(22, 6 + g.total * 0.4));
    
    var circle = L.circleMarker(g.coords, {
      radius: r,
      fillColor: color,
      color: '#fff',
      weight: 1.5,
      opacity: 0.9,
      fillOpacity: 0.75
    }).addTo(_leafletMap);

    var popHtml = '<div style="font-family:sans-serif;min-width:160px">'
      + '<b style="font-size:13px">' + (g.lieu||'').substring(0,50) + '</b><br>'
      + '<span style="color:#666;font-size:12px">' + g.total + ' match' + (g.total>1?'es':'') + ' &bull; '
      + g.have + ' programme' + (g.have>1?'s':'') + ' ('+ Math.round(pct*100) +'%)</span><br>'
      + '<div style="margin-top:6px;max-height:120px;overflow-y:auto">'
      + g.matches.slice(0,8).map(function(m){
          return '<div style="font-size:11px;padding:2px 0;border-bottom:1px solid #eee;color:'+(m.programme?'#1a7a3c':'#c0392b')+'">'
            + (m.programme?'✓':'✗') + ' ' + m.date + ' ' + (m.match||'') + '</div>';
        }).join('')
      + (g.matches.length>8?'<div style="font-size:11px;color:#999">... et '+(g.matches.length-8)+' autres</div>':'')
      + '</div></div>';
    
    circle.bindPopup(popHtml);
    circle.bindTooltip('<b>' + g.total + '</b> match' + (g.total>1?'es':'') + '<br>' + Math.round(pct*100) + '% en collection', {sticky:true});
  });

  // Legend
  var legend = L.control({position:'bottomright'});
  legend.onAdd = function(){
    var d = L.DomUtil.create('div');
    d.style.cssText = 'background:rgba(20,25,30,.9);padding:10px 12px;border-radius:7px;color:#e8e0d0;font-size:12px;border:1px solid rgba(255,255,255,.15)';
    d.innerHTML = '<b style="font-size:13px;color:#7A5A00">&#127758; Légende</b><br>'
      + '<div style="margin-top:6px"><span style="color:var(--ok)">●</span> &ge; 70% en collection</div>'
      + '<div><span style="color:#7A5A00">●</span> 40–70%</div>'
      + '<div><span style="color:var(--ko)">●</span> &lt; 40%</div>'
      + '<div style="margin-top:6px;color:#aaa">Taille = nb de matchs</div>';
    return d;
  };
  legend.addTo(_leafletMap);
}

function buildTimeline() {
  var _scope=window._mapScope||'france';
  var _isClub=_scope==='club';
  // Group by year
  var byYear = {};
  allData.filter(function(m){return _isClub?m.categorie==='club':m.categorie!=='club';}).forEach(function(m) {
    var yr = parseInt(m.year)||0;
    if(!yr) return;
    if(!byYear[yr]) byYear[yr] = {have:[], miss:[]};
    if(m.programme) byYear[yr].have.push(m);
    else byYear[yr].miss.push(m);
  });

  var years = Object.keys(byYear).map(Number).sort(function(a,b){return a-b;});
  var minY = years[0], maxY = years[years.length-1];
  var decades = {};
  years.forEach(function(y){
    var dec = Math.floor(y/10)*10;
    if(!decades[dec]) decades[dec]=[];
    decades[dec].push(y);
  });

  var h = '<div style="margin-bottom:16px">';
  h += '<div style="font-family:var(--titre);font-weight:700;font-size:22px;letter-spacing:2px;color:var(--or);margin-bottom:4px">Timeline de la collection</div>';
  h += '<div style="font-size:13px;color:var(--gris)">'+allData.length+' matchs de '+minY+' à '+maxY+' &bull; Vert = programme en collection &bull; Rouge = manquant</div>';
  h += '</div>';

  // For each decade
  Object.keys(decades).sort().forEach(function(dec) {
    var decYears = decades[dec];
    var totalHave = decYears.reduce(function(s,y){ return s+(byYear[y]?byYear[y].have.length:0); },0);
    var totalAll  = decYears.reduce(function(s,y){ return s+(byYear[y]?(byYear[y].have.length+byYear[y].miss.length):0); },0);
    var pct = totalAll ? Math.round(totalHave/totalAll*100) : 0;
    var col = pct>=70?'var(--ok)':pct>=40?'var(--or)':'var(--ko)';
    
    h += '<div style="margin-bottom:20px">';
    h += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">';
    h += '<span style="font-family:var(--titre);font-weight:700;font-size:18px;letter-spacing:2px;color:var(--blanc)">'+dec+'s</span>';
    h += '<span style="font-size:12px;color:var(--gris)">'+totalHave+'/'+totalAll+' <b style="color:'+col+'">'+pct+'%</b></span>';
    h += '</div>';
    h += '<div style="display:flex;flex-wrap:wrap;gap:3px">';
    
    decYears.forEach(function(yr) {
      var d = byYear[yr];
      if(!d) return;
      // Each year: show dots for each match
      d.have.forEach(function(m) {
        var ttl=(m.date+' '+(m.match||'')+(m.score?' ('+m.score+')':'')).replace(/"/g,'&quot;');
        h += '<div title="'+ttl+'" '
          + 'onclick="switchTab(0);setTimeout(function(){openModal('+m.id+')},150)" '
          + 'style="width:14px;height:14px;border-radius:3px;background:#2d9e5f;cursor:pointer;'
          + 'border:1px solid rgba(45,158,95,.4)" '
          + 'onmouseover="this.style.transform=\'scale(1.4)\'" onmouseout="this.style.transform=\'\'"></div>';
      });
      d.miss.forEach(function(m) {
        h += '<div title="'+m.date+' '+m.match+' (manquant)" '
          + 'onclick="switchTab(0);setTimeout(function(){openModal('+m.id+')},150)" '
          + 'style="width:14px;height:14px;border-radius:3px;background:rgba(184,32,32,.35);cursor:pointer;'
          + 'border:1px solid rgba(184,32,32,.3)" '
          + 'onmouseover="this.style.transform=\'scale(1.4)\'" onmouseout="this.style.transform=\'\'"></div>';
      });
      // Year label every 5 years
      if(yr % 5 === 0) {
        h += '<div style="width:100%;font-size:10px;color:rgba(100,100,100,.7);margin:2px 0 2px 1px">'+yr+'</div>';
      }
    });
    
    h += '</div></div>';
  });

  document.getElementById('tl-inner').innerHTML = h;
}


/* ===== CLUB TAB ===== */
var clubFiltered=[], clubPage=1, clubPf='all', clubPerPage=24, clubViewMode='cards';

function changeClubPerPage(v){
  clubPerPage = +v || 24;
  clubPage = 1;
  renderClub();
}

function setClubProg(v){
  clubPf=v;
  _ST.forEach(function(x){var el=document.getElementById('cpb-'+x);if(el)el.className='pb'+(x===v?' p-'+x:'');});
  clubPage=1;applyClubF();
}

function applyClubF(){
  var s=(document.getElementById('cf-s')||{}).value||'';
  s=nm(s.trim());
  var ct=(document.getElementById('cf-t')||{}).value||'';
  var y1=+(document.getElementById('cf-y1')||{}).value||1800;
  var y2=+(document.getElementById('cf-y2')||{}).value||2100;
  var srt=(document.getElementById('csrt')||{}).value||'da';
  var e=(document.getElementById('cf-e')||{}).value||'',l=nm(((document.getElementById('cf-l')||{}).value||'').trim());
  var base=allData.filter(function(m){
    if(m.categorie!=='club')return false;
    if(ct&&m.domicile!==ct&&m.exterieur!==ct)return false;
    if(e&&m.etat!==e)return false;
    if(l&&nm(m.lieu||'').indexOf(l)<0)return false;
    var yr=+m.year||0;if(yr<y1||yr>y2)return false;
    if(s){var h=nm((m.match||'')+' '+(m.date||'')+' '+(m.lieu||'')+' '+(m.notes||''));if(h.indexOf(s)<0)return false;}
    return true;
  });
  _stCounts(base,'cpn-');
  clubFiltered=base.filter(function(m){return _stOk(m,clubPf);});
  _sortBy(clubFiltered,srt);
  var ccnt=document.getElementById('ccnt');
  if(ccnt)ccnt.textContent=clubFiltered.length;
  var ch=[],v=function(id){var x=document.getElementById(id);return x?x.value.trim():'';};
  if(clubPf!=='all')ch.push([_stLbl[clubPf]||clubPf,function(){setClubProg('all');}]);
  if(v('cf-s'))ch.push(['\u00ab '+v('cf-s')+' \u00bb',_clrVal('cf-s',applyClubF)]);
  if(ct)ch.push([ct,_clrVal('cf-t',applyClubF)]);
  if(v('cf-y1')||v('cf-y2'))ch.push([(v('cf-y1')||'\u2026')+' \u2192 '+(v('cf-y2')||'\u2026'),function(){document.getElementById('cf-y1').value='';document.getElementById('cf-y2').value='';applyClubF();}]);
  if(e)ch.push(['\u00c9tat : '+e,_clrVal('cf-e',applyClubF)]);
  if(l)ch.push(['Lieu : '+v('cf-l'),_clrVal('cf-l',applyClubF)]);
  _actBar('cf-act',ch,clubFiltered,'resetClubF');
  renderClub();
}

function toggleClubView(){
  clubViewMode = clubViewMode==='cards'?'list':'cards';
  var btn=document.getElementById('cviewtoggle');
  if(btn)btn.innerHTML = clubViewMode==='cards'?'Vue liste':'Vue cartes';
  var g=document.getElementById('cgrid');
  if(g)g.className = clubViewMode==='list'?'listview':'grid';
  renderClub();
}

function renderClub(){
  var g=document.getElementById('cgrid');
  if(!g)return;
  if(clubViewMode==='list'){ renderClubList(); return; }
  if(!clubFiltered.length){g.innerHTML='<div class="no-res">&#127942; Aucune finale</div>';document.getElementById('cpag').innerHTML='';return;}
  var start=(clubPage-1)*clubPerPage,page=clubFiltered.slice(start,start+clubPerPage);
  g.innerHTML=page.map(function(m){return cardHTML(m,true);}).join('');
  var pag=document.getElementById('cpag');
  if(pag)pag.innerHTML=pagHTML(clubPage,Math.ceil(clubFiltered.length/clubPerPage),'goClubP');
}


function renderClubList(){
  var g=document.getElementById('cgrid');
  if(!clubFiltered.length){g.innerHTML='<div class="no-res">&#127942; Aucune finale</div>';document.getElementById('cpag').innerHTML='';return;}
  var start=(clubPage-1)*clubPerPage,page=clubFiltered.slice(start,start+clubPerPage);
  var rows=page.map(function(m){
    var badge=m.sans_programme?'<span style="color:#6B6F80">&#8709;</span>':(m.programme?'<span style="color:var(--ok)">&#10003;</span>':_recu(m)?'<span style="color:#2A52B8" title="En cours de r&#233;ception">&#8987;</span>':'<span style="color:var(--ko)">&#10007;</span>');
    var fav=m.favori?'<span style="color:#9A6B00">&#9733;</span>':'';
    var scan=m.image_couverture?'&#128247;':'';
    return '<tr onclick="openModal('+m.id+')" style="cursor:pointer;border-bottom:1px solid #ECE7DA">'
      +'<td style="padding:8px 10px;white-space:nowrap;color:var(--gris);font-size:12px">'+(m.date||'')+'</td>'
      +'<td style="padding:8px 10px;color:var(--blanc);font-weight:600;font-size:13px">'+(m.match||'')+' '+fav+'</td>'
      +'<td style="padding:8px 10px;color:var(--gris);font-size:12px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(m.lieu||'')+'</td>'
      +'<td style="padding:8px 10px;color:var(--or2);font-size:12px;white-space:nowrap">'+(m.score||'')+'</td>'
      +'<td style="padding:8px 10px;text-align:center">'+badge+'</td>'
      +'<td style="padding:8px 10px;text-align:center;font-size:13px">'+scan+'</td>'
      +'<td style="padding:8px 10px;color:var(--or);font-size:12px;white-space:nowrap">'+(_coteN(m)?_eur(_coteN(m)):'')+'</td>'
      +'</tr>';
  }).join('');
  g.innerHTML='<table style="width:100%;border-collapse:collapse">'
    +'<thead><tr style="border-bottom:2px solid var(--or)">'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Date</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Finale</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Lieu</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Score</th>'
    +'<th style="padding:8px 10px;font-size:11px;color:var(--gris)">&#10003;</th>'
    +'<th style="padding:8px 10px;font-size:11px;color:var(--gris)">&#128247;</th>'
    +'<th style="padding:8px 10px;text-align:left;font-size:11px;color:var(--gris);text-transform:uppercase">Cote</th>'
    +'</tr></thead><tbody>'+rows+'</tbody></table>';
  // pagination
  var pag=document.getElementById('cpag');
  if(pag)pag.innerHTML=pagHTML(clubPage,Math.ceil(clubFiltered.length/clubPerPage),'goClubP');
}

function goClubP(p){var tot=Math.ceil(clubFiltered.length/clubPerPage);if(p<1||p>tot)return;clubPage=p;renderClub();window.scrollTo(0,0);}

function resetClubF(){
  ['cf-s','cf-y1','cf-y2','cf-l','cf-e'].forEach(function(id){var el=document.getElementById(id);if(el)el.value='';});
  var ct=document.getElementById('cf-t');if(ct)ct.value='';
  setClubProg('all');
}

// Bind club filters
document.addEventListener('DOMContentLoaded', function(){
  ['cf-s','cf-y1','cf-y2','cf-l'].forEach(function(id){
    var el=document.getElementById(id);
    if(el)el.addEventListener('input',debounce(function(){clubPage=1;applyClubF();},150));
  });
});




/* Keyboard nav in modal */
document.addEventListener('keydown', function(e){
  if(document.getElementById('ov').style.display==='block'){
    if(e.key==='ArrowLeft')navModal(-1);
    if(e.key==='ArrowRight')navModal(1);
    if(e.key==='Escape')closeModal();
  }
});

/* MOBILE UI */
function mobileSearch(v){
  document.getElementById('f-s').value = v;
  applyFDeb();
}
function toggleMobileFilters(){
  var sb = document.querySelector('#view-col .sidebar');
  var ov = document.getElementById('m-overlay');
  if(sb){
    sb.classList.toggle('mobile-open');
    ov.classList.toggle('on');
  }
}

function mobileClubSearch(v){
  var el=document.getElementById('cf-s');
  if(el){el.value=v;applyClubF();}
}
function toggleMobileClubFilters(){
  var sb=document.querySelector('#view-club .sidebar');
  var ov=document.getElementById('mc-overlay');
  if(sb){sb.classList.toggle('mobile-open');ov.classList.toggle('on');}
}




/* Filtrer depuis les stats (clic sur barre) */
function oppPer(){var s=window._statsScope||'france',p=(window._oppPerS||{})[s]||{};return {y1:parseInt(p.y1)||0,y2:parseInt(p.y2)||0};}
function setOppPer(a,b){var s=window._statsScope||'france';window._oppPerS=window._oppPerS||{};window._oppPerS[s]={y1:parseInt(a)||0,y2:parseInt(b)||0};renderStatsFor(s);}
function setOppSort(k){var s=window._oppSort||{k:'t',asc:false};window._oppSort={k:k,asc:s.k===k?!s.asc:(k==='name')};renderStatsFor(window._statsScope||'france');}

function filterFromStats(type, value, usePer){
  var isClub = (window._statsScope==='club');
  var pp=usePer?oppPer():null;
  // Reset filters first
  if(isClub){
    if(typeof resetClubF==='function')resetClubF();
  } else {
    if(typeof resetF==='function')resetF();
  }
  if(type==='comp'){
    // Competition filter (France only)
    var fc=document.getElementById('f-comp');
    if(fc){fc.value=value;}
    switchTab(0);
    setTimeout(function(){var fc2=document.getElementById('f-comp');if(fc2)fc2.value=value;applyF();window.scrollTo(0,0);},100);
  } else if(type==='decade'){
    var y1=+value, y2=+value+9;
    if(isClub){
      switchTab(3);
      setTimeout(function(){
        var e1=document.getElementById('cf-y1'),e2=document.getElementById('cf-y2');
        if(e1)e1.value=y1;if(e2)e2.value=y2;applyClubF();window.scrollTo(0,0);
      },100);
    } else {
      switchTab(0);
      setTimeout(function(){
        var e1=document.getElementById('f-y1'),e2=document.getElementById('f-y2');
        if(e1)e1.value=y1;if(e2)e2.value=y2;applyF();window.scrollTo(0,0);
      },100);
    }
  } else if(type==='club'){
    switchTab(3);
    setTimeout(function(){
      var ct=document.getElementById('cf-t');
      if(ct)ct.value=value;
      if(pp){var a=document.getElementById('cf-y1'),b=document.getElementById('cf-y2');if(a)a.value=pp.y1||'';if(b)b.value=pp.y2||'';}
      applyClubF();window.scrollTo(0,0);
    },100);
  } else if(type==='opp'){
    // Opponent filter (France)
    switchTab(0);
    setTimeout(function(){
      var ft=document.getElementById('f-t');
      if(ft)ft.value=value;
      if(pp){var a=document.getElementById('f-y1'),b=document.getElementById('f-y2');if(a)a.value=pp.y1||'';if(b)b.value=pp.y2||'';}
      applyF();window.scrollTo(0,0);
    },100);
  }
}

/* FAVORIS */
async function toggleFav(id){
  if(!(await needAuth()))return;
  var m=allData.filter(function(x){return x.id===id;})[0];
  if(!m)return;
  var newVal=!m.favori;
  m.favori=newVal;
  // Update UI immediately
  applyF();if(typeof applyClubF==='function')applyClubF();_rerenderCur();if(document.getElementById('hunt').classList.contains('open'))huntSearch();
  try{
    await sb.from('programmes').update({favori:newVal}).eq('id',id);
    toast(newVal?'&#9733; Ajout\u00e9 aux favoris':'Retir\u00e9 des favoris');
  }catch(e){
    m.favori=!newVal;applyF();
    toast('Erreur de sauvegarde');
  }
}


/* SAUVEGARDE */
function backupData(){
  if(!allData.length){toast('Aucune donn\u00e9e \u00e0 sauvegarder');return;}
  var blob=new Blob([JSON.stringify(allData,null,1)],{type:'application/json'});
  var url=URL.createObjectURL(blob);
  var a=document.createElement('a');
  a.href=url;
  var d=new Date();
  a.download='backup_rugby_'+d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'.json';
  document.body.appendChild(a);a.click();document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('&#128190; Sauvegarde t\u00e9l\u00e9charg\u00e9e ('+allData.length+' programmes)');
}

/* Force PWA update */
function forceUpdate(){
  toast('&#8635; Mise &#224; jour en cours...');
  if('serviceWorker' in navigator){
    navigator.serviceWorker.getRegistrations().then(function(regs){
      regs.forEach(function(r){r.update();});
    });
    if('caches' in window){
      caches.keys().then(function(keys){
        return Promise.all(keys.map(function(k){return caches.delete(k);}));
      }).then(function(){
        setTimeout(function(){ location.reload(true); }, 600);
      });
    }else{
      setTimeout(function(){ location.reload(true); }, 600);
    }
  }else{
    location.reload(true);
  }
}

/* PWA - Service Worker */
if('serviceWorker' in navigator){
  window.addEventListener('load', function(){
    navigator.serviceWorker.register('sw.js').catch(function(e){ console.log('SW registration failed', e); });
  });
}


/* ===== RAPPROCHEMENT LISTE VENDEUR ===== */
// Dépose l'Excel/CSV d'un vendeur (ou colle sa liste) : l'appli retrouve les matchs correspondants
// et met en avant ceux qui te manquent, avec ta cote et son prix.
var VD_OPP={ // noms anglais / variantes -> nom utilisé dans la base
  'wales':'galles','pays de galles':'galles','scotland':'ecosse','england':'angleterre','ireland':'irlande',
  'new zealand':'nouvelle zelande','all blacks':'nouvelle zelande','nz':'nouvelle zelande','n z':'nouvelle zelande',
  'south africa':'afrique du sud','springboks':'afrique du sud','sa':'afrique du sud',
  'australia':'australie','wallabies':'australie','italy':'italie','argentina':'argentine','pumas':'argentine',
  'romania':'roumanie','fiji':'fidji','japan':'japon','usa':'etats unis','united states':'etats unis','america':'etats unis',
  'georgia':'georgie','namibia':'namibie','germany':'allemagne','ivory coast':'cote d ivoire',
  'british lions':'lions britanniques','lions':'lions britanniques','british irish lions':'lions britanniques',
  'maori':'n z maori','nz maori':'n z maori','new zealand maori':'n z maori','pacific islanders':'pacific islanders',
  'western samoa':'samoa','tonga':'tonga','samoa':'samoa','canada':'canada','uruguay':'uruguay','barbarians':'barbarians'
};
function vdKey(s){return nm(String(s||'')).replace(/[^a-z0-9]+/g,' ').trim();}
function vdAdvKey(m){return vdKey(_adversaire(m));}
function vdYear(m){return +m.year||+(String(m.date||'').slice(-4))||0;}
function vdDateKey(d){return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();}
function vdMyDateKey(m){var p=String(m.date||'').split('/');return p.length===3?(+p[2])+'-'+(+p[1])+'-'+(+p[0]):'';}

var VD_MONTHS={jan:1,janv:1,janvier:1,january:1,feb:2,fev:2,fevr:2,fevrier:2,february:2,mar:3,mars:3,march:3,apr:4,avr:4,avril:4,april:4,may:5,mai:5,jun:6,juin:6,june:6,jul:7,juil:7,juillet:7,july:7,aug:8,aout:8,august:8,sep:9,sept:9,septembre:9,september:9,oct:10,octobre:10,october:10,nov:11,novembre:11,november:11,dec:12,decembre:12,december:12};
function vdParseDates(txt){
  var out=[],t=nm(txt),m,re;
  re=/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/g;
  while((m=re.exec(t))){var y=+m[3];if(y<100)y+=(y>30?1900:2000);var dd=+m[1],mm=+m[2];if(mm>12&&dd<=12){var x=dd;dd=mm;mm=x;}if(mm<=12&&dd<=31)out.push(new Date(y,mm-1,dd,12));}
  re=/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
  while((m=re.exec(t)))out.push(new Date(+m[1],+m[2]-1,+m[3],12));
  re=/\b(\d{1,2})(?:st|nd|rd|th|er)?\s+([a-z]{3,9})\.?\s+(\d{4})\b/g;
  while((m=re.exec(t))){var mo=VD_MONTHS[m[2]];if(mo)out.push(new Date(+m[3],mo-1,+m[1],12));}
  return out;
}
function vdParseOpps(txt){
  var k=' '+vdKey(txt)+' ',found={};
  Object.keys(VD_OPP).forEach(function(a){if(k.indexOf(' '+a+' ')>=0)found[VD_OPP[a]]=1;});
  (window._vdKnown||[]).forEach(function(a){if(a&&a!=='france'&&k.indexOf(' '+a+' ')>=0)found[a]=1;});
  return Object.keys(found);
}

function vdRowsFromSheet(name,ws){
  var aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  var priceCols={},rows=[];
  aoa.slice(0,6).forEach(function(r){r.forEach(function(v,i){if(typeof v==='string'&&v.length<25&&!/\d/.test(v)&&/price|prix|tarif|cost|£|€|gbp|eur|asking/i.test(v))priceCols[i]=1;});});
  aoa.forEach(function(r,ri){
    var dates=[],years=[],texts=[],price='';
    r.forEach(function(v,i){
      // +12 h : SheetJS décale parfois les dates de quelques secondes vers la veille
      if(v instanceof Date){var z=new Date(v.getTime()+432e5);dates.push(new Date(z.getFullYear(),z.getMonth(),z.getDate(),12));return;}
      if(typeof v==='number'){
        if(priceCols[i]){price=price||String(v);return;}
        if(v>=1880&&v<=2035&&Math.floor(v)===v){years.push(v);return;}
        return;
      }
      var s=String(v).trim();if(!s)return;
      if(priceCols[i]){if(!price)price=s;return;}
      var pm=s.match(/[£€$]\s?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s?[£€$]/);if(pm&&!price)price=pm[0];
      texts.push(s);
    });
    var txt=texts.join(' ');
    dates=dates.concat(vdParseDates(txt));
    (txt.match(/\b(18[89]\d|19\d\d|20[0-3]\d)\b/g)||[]).forEach(function(y){years.push(+y);});
    // Piège connu (fichiers Rugby Spares) : jour/mois justes mais année fausse ; la vraie année est dans une colonne voisine
    if(dates.length&&years.length&&years.indexOf(dates[0].getFullYear())<0){var yy=years[0];dates=dates.map(function(d){return new Date(yy,d.getMonth(),d.getDate(),12);});}
    if(!dates.length&&!years.length)return;
    var opps=vdParseOpps(txt+' '+name);
    rows.push({sheet:name,line:ri+1,raw:(r.filter(function(v){return v!==''&&v!=null;}).map(function(v){return v instanceof Date?v.toLocaleDateString('fr-FR'):v;}).join(' · ')).slice(0,140),dates:dates,years:years,opps:opps,price:price});
  });
  return rows;
}

function vdMatch(rows){
  var byDate={};allData.forEach(function(m){var k=vdMyDateKey(m);if(k)(byDate[k]=byDate[k]||[]).push(m);});
  var res=[],seen={},unrec=0;
  rows.forEach(function(r){
    var hits=[],level='';
    r.dates.forEach(function(d){(byDate[vdDateKey(d)]||[]).forEach(function(m){hits.push(m);});});
    if(hits.length){
      if(r.opps.length){var ok=hits.filter(function(m){return m.categorie==='club'||r.opps.indexOf(vdAdvKey(m))>=0;});
        if(ok.length){hits=ok;level='sur';}else level='verif';}
      else level=hits.length>1?'verif':'sur';
    }else{
      var y=r.dates.length?r.dates[0].getFullYear():r.years[0];
      if(y&&r.opps.length){
        hits=allData.filter(function(m){return m.categorie!=='club'&&vdYear(m)===y&&r.opps.indexOf(vdAdvKey(m))>=0;});
        level=hits.length===1?'probable':'verif';
      }
    }
    if(!hits.length){unrec++;return;}
    hits.forEach(function(m){
      var k=m.id+'|'+r.sheet+'|'+r.line;if(seen[k])return;seen[k]=1;
      res.push({m:m,level:level,row:r,multi:hits.length>1});
    });
  });
  return {res:res,unrec:unrec,total:rows.length};
}

function openVendor(){
  var old=document.getElementById('vd');if(old)old.remove();
  var h='<div id="vd" class="imp" style="display:block;z-index:95"><div class="imp-wrap" style="max-width:960px">'
   +'<div class="imp-hdr"><div class="imp-title">&#128270; Rapprocher une liste vendeur</div><button class="btn-o" onclick="document.getElementById(\'vd\').remove()">&#10005; Fermer</button></div>'
   +'<div class="imp-box" id="vd-in"><h3>1. La liste du vendeur</h3>'
   +'<div class="imp-dz" id="vd-dz">&#128196; D&#233;pose ici son fichier Excel ou CSV (tous les onglets sont lus)<br><span style="font-size:12px;color:var(--gris)">ou clique pour le choisir</span><input type="file" accept=".xlsx,.xls,.xlsm,.csv,.txt,.ods" onchange="vdFile(this.files[0])"></div>'
   +'<div style="margin:12px 0 6px;color:var(--gris);font-size:13px">&hellip;ou colle sa liste (une ligne par programme : date et/ou ann&#233;e + adversaire) :</div>'
   +'<textarea id="vd-txt" rows="5" style="width:100%;background:var(--carte2);border:1px solid var(--bord);border-radius:6px;color:var(--blanc);padding:8px;font-family:inherit;font-size:14px" placeholder="16/03/1991 France v England &#163;12&#10;Wales v France 1975 - 8&#8364;"></textarea>'
   +'<button class="btn-o" style="margin-top:8px" onclick="vdText()">Analyser le texte coll&#233;</button></div>'
   +'<div id="vd-out"></div></div></div>';
  document.body.insertAdjacentHTML('beforeend',h);
  var dz=document.getElementById('vd-dz');
  dz.ondragover=function(e){e.preventDefault();dz.style.borderColor='var(--or)';};
  dz.ondragleave=function(){dz.style.borderColor='';};
  dz.ondrop=function(e){e.preventDefault();dz.style.borderColor='';if(e.dataTransfer.files[0])vdFile(e.dataTransfer.files[0]);};
}
function vdPrep(){var s={};allData.forEach(function(m){if(m.categorie!=='club'){var k=vdAdvKey(m);if(k)s[k]=1;}});window._vdKnown=Object.keys(s);}
function vdFile(f){
  if(!f)return;vdPrep();
  var rd=new FileReader();
  rd.onload=function(e){
    try{
      var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array',cellDates:true});
      var rows=[];wb.SheetNames.forEach(function(n){rows=rows.concat(vdRowsFromSheet(n,wb.Sheets[n]));});
      vdShow(vdMatch(rows),f.name);
    }catch(err){document.getElementById('vd-out').innerHTML='<div class="imp-box" style="color:var(--rouge2)">Fichier illisible : '+esc0(err.message)+'</div>';}
  };
  rd.readAsArrayBuffer(f);
}
function vdText(){
  vdPrep();
  var lines=document.getElementById('vd-txt').value.split(/\n/).filter(function(l){return l.trim();});
  var ws=XLSX.utils.aoa_to_sheet(lines.map(function(l){return [l];}));
  vdShow(vdMatch(vdRowsFromSheet('Texte collé',ws)),'texte collé');
}
var _vdLast=null;
function vdShow(r,src){
  var miss=r.res.filter(function(x){return _miss(x.m);}),own=r.res.filter(function(x){return !_miss(x.m);});
  var lv={sur:0,probable:1,verif:2};
  miss.sort(function(a,b){return lv[a.level]-lv[b.level]||(_dkey(a.m)<_dkey(b.m)?-1:1);});
  _vdLast={miss:miss,own:own,src:src};
  var nb=function(l){return miss.filter(function(x){return x.level===l;}).length;};
  var badge={sur:['var(--ok)','Sûr'],probable:['#2A52B8','Probable'],verif:['#e8c84c','À vérifier']};
  var h='<div class="imp-box"><h3>2. R&#233;sultat &mdash; '+esc0(src)+'</h3>'
   +'<div class="imp-sg"><div class="imp-sc"><div class="imp-sv" style="color:var(--or)">'+miss.length+'</div><div class="imp-sl">Manquants trouv&#233;s</div></div>'
   +'<div class="imp-sc"><div class="imp-sv" style="color:var(--ok)">'+nb('sur')+'</div><div class="imp-sl">S&#251;rs</div></div>'
   +'<div class="imp-sc"><div class="imp-sv" style="color:#e8c84c">'+(nb('probable')+nb('verif'))+'</div><div class="imp-sl">Probables / &#224; v&#233;rifier</div></div>'
   +'<div class="imp-sc"><div class="imp-sv">'+own.length+'</div><div class="imp-sl">D&#233;j&#224; poss&#233;d&#233;s ou en cours de r&#233;ception</div></div></div>'
   +'<div style="font-size:12px;color:var(--gris);margin-bottom:10px">'+r.total+' lignes avec une date ou une ann&#233;e lues, '+r.unrec+' sans correspondance dans ta base. Clique une ligne pour ouvrir la fiche.</div>'
   +(miss.length?'<button class="btn-o" style="margin-bottom:10px" onclick="vdExport()">&#11015; Excel de ces manquants</button>':'')
   +'<div class="imp-tbl" style="max-height:none"><table><thead><tr><th>Confiance</th><th>Date</th><th>Match (ma base)</th><th>Ligne du vendeur</th><th>Prix vendeur</th><th>Ma cote</th></tr></thead><tbody>';
  if(!miss.length)h+='<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--gris)">Aucun de tes manquants dans cette liste.</td></tr>';
  miss.forEach(function(x){
    var b=badge[x.level];
    h+='<tr style="cursor:pointer" onclick="openModal('+x.m.id+')"><td><span style="color:'+b[0]+';font-weight:700">'+b[1]+'</span>'+(x.multi?'<div style="font-size:10px;color:var(--gris)">plusieurs matchs possibles</div>':'')+'</td>'
     +'<td style="white-space:nowrap">'+esc0(x.m.date)+'</td><td><b>'+esc0(x.m.match)+'</b>'+(x.m.sans_programme?' <span style="color:var(--gris);font-size:11px">(sans prog. ?)</span>':'')+'</td>'
     +'<td style="color:var(--gris);font-size:11px">'+esc0(x.row.sheet)+' l.'+x.row.line+' &mdash; '+esc0(x.row.raw)+'</td>'
     +'<td style="white-space:nowrap">'+esc0(x.row.price)+'</td><td style="color:var(--or);white-space:nowrap">'+esc0(_coteN(x.m)?_eur(_coteN(x.m)):'')+'</td></tr>';
  });
  h+='</tbody></table></div></div>';
  document.getElementById('vd-out').innerHTML=h;
  document.getElementById('vd-out').scrollIntoView({behavior:'smooth'});
}
function esc0(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function vdExport(){
  if(!_vdLast)return;
  var L={sur:'Sûr',probable:'Probable',verif:'À vérifier'};
  var rows=_vdLast.miss.map(function(x){return {'Confiance':L[x.level],'Date':_dateCell(x.m.date),'Adversaire':x.m.categorie==='club'?'':_adversaire(x.m),'Match':x.m.match||'','Lieu':x.m.lieu||'','Onglet vendeur':x.row.sheet,'Ligne':x.row.line,'Texte vendeur':x.row.raw,'Prix vendeur':x.row.price,'Ma cote':_coteN(x.m)||''};});
  var ws=XLSX.utils.json_to_sheet(rows,{cellDates:true,dateNF:'dd/mm/yyyy'});
  ws['!cols']=[{wch:11},{wch:12},{wch:18},{wch:30},{wch:30},{wch:16},{wch:6},{wch:50},{wch:12},{wch:10}];
  ws['!autofilter']={ref:ws['!ref']};
  var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Manquants chez le vendeur');
  XLSX.writeFile(wb,'rapprochement_'+_vdLast.src.replace(/\.[a-z]+$/i,'').replace(/[^a-z0-9]+/gi,'_')+'.xlsx');
}

/* ===== CONTROLE QUALITE ===== */
// Liste les anomalies de la base ; les corrections sûres se font en un clic, le reste ouvre la fiche.
var QC_TYPOS=[ // [faute, correction] appliquées aux lieux et noms d'équipes
  ['Lilles','Lille'],['Palmerston Noth','Palmerston North'],['Blenhein','Blenheim'],['Camberra','Canberra'],
  ['Lansdown Park','Lansdowne Park'],['Multirciale','Multiraciale'],['Traansval','Transvaal'],['Grinqualand','Griqualand'],
  ['New Zeland','New Zealand'],['Millenium Stadium','Millennium Stadium']
];
function qcOk(){try{return JSON.parse(localStorage.getItem('rugby_qc_ok')||'{}');}catch(e){return {};}}
function qcSetOk(key){var o=qcOk();o[key]=1;try{localStorage.setItem('rugby_qc_ok',JSON.stringify(o));}catch(e){}openQC();}
function qcKey(s){return nm(String(s||'')).replace(/[^a-z0-9]+/g,' ').trim();}
function qcPast(m){var p=String(m.date||'').split('/');if(p.length!==3)return true;return new Date(+p[2],+p[1]-1,+p[0])<new Date();}

// Scans repérés le 24/12/2026 avec un filigrane de vendeur (Mullock, Rugby Relics, Love Rugby, Delcampe)
var PHOTOS_VENDEURS=["match_9_couv_1797875987919.jpg", "match_19_couv_1797875989186.jpg", "match_36_couv_1797875989710.jpg", "match_40_couv_1797862216958.jpg", "match_52_couv_1797869141063.jpg", "match_55_couv_1797862217584.jpg", "match_56_couv.jpg", "match_63_couv_1797862218392.jpg", "match_71_couv.jpg", "match_76_couv.jpg", "match_86_couv.jpg", "match_100_couv_1797795924374.jpg", "match_102_couv.jpg", "match_117_couv.jpg", "match_121_couv.jpg", "match_128_couv.jpg", "match_130_couv.jpg", "match_131_couv.jpg", "match_133_couv.jpg", "match_140_couv.jpg", "match_148_couv.jpg", "match_156_couv.jpg", "match_166_couv.jpg", "match_171_couv.jpg", "match_181_couv.jpg", "match_183_couv.jpg", "match_185_couv_1797862210508.jpg", "match_210_couv_1797862215798.jpg", "match_221_couv.jpg", "match_225_couv.jpg", "match_237_couv.jpg", "match_238_couv.jpg", "match_244_couv.jpeg", "match_254_couv.jpeg", "match_257_couv.jpg", "match_258_couv_1797795925329.jpg", "match_289_couv.jpeg", "match_323_couv.jpeg", "match_325_couv_1797875990235.jpg", "match_343_couv_1797862212235.jpg", "match_368_couv_1797862216271.jpg", "match_377_couv.jpeg", "match_379_couv.jpeg", "match_443_couv_1797862218727.jpg", "match_459_couv.jpeg", "match_467_couv.jpeg", "match_468_couv.jpeg", "match_469_couv.jpeg", "match_471_couv.jpeg", "match_492_couv.jpeg", "match_502_couv_1797875990988.jpg", "match_503_couv.jpeg", "match_505_couv_1797862208949.jpg", "match_510_couv.jpeg", "match_544_couv.jpeg", "match_545_couv.jpeg", "match_555_couv_1797862210882.jpg", "match_556_couv_1797862212626.jpg", "match_559_couv.jpeg", "match_578_couv.jpeg", "match_585_couv.jpeg", "match_608_couv.jpeg", "match_624_couv.jpeg", "match_674_couv.jpeg", "match_684_couv.jpeg", "match_694_couv.jpeg", "match_704_couv.jpeg", "match_792_couv_1797862219375.jpg", "match_805_couv_1797862216630.jpg", "match_1104_couv_1797867731428.jpg", "match_1105_couv_1797867730965.jpg", "match_1130_couv_1797867730692.jpg", "match_1149_couv_1797869143806.jpg"];
function qcRun(){
  var G=[],ok=qcOk();
  var add=function(id,title,help,items,fix){items=items.filter(function(x){return !ok[id+':'+x.m.id];});if(items.length)G.push({id:id,title:title,help:help,items:items,fix:fix});};
  // 1. Même équipe écrite de plusieurs façons
  var names={};allData.forEach(function(m){[m.domicile,m.exterieur].forEach(function(t){t=(t||'').trim();if(!t)return;var k=qcKey(t)+'|'+(m.categorie==='club'?'c':'f');(names[k]=names[k]||{});names[k][t]=(names[k][t]||0)+1;});});
  var canon={};Object.keys(names).forEach(function(k){var v=names[k],l=Object.keys(v);if(l.length>1){var best=l.sort(function(a,b){return v[b]-v[a];})[0];l.forEach(function(x){if(x!==best)canon[x+'|'+k.split('|')[1]]=best;});}});
  add('nom','Équipe écrite de plusieurs façons','Le nom le plus utilisé dans ta base est appliqué.',
    allData.filter(function(m){var c=m.categorie==='club'?'c':'f';return canon[(m.domicile||'').trim()+'|'+c]||canon[(m.exterieur||'').trim()+'|'+c];}).map(function(m){
      var c=m.categorie==='club'?'c':'f',ch={};
      ['domicile','exterieur'].forEach(function(f){var t=(m[f]||'').trim(),n=canon[t+'|'+c];if(n){ch[f]=n;ch.match=(ch.match||m.match||'').split(t).join(n);}});
      return {m:m,txt:Object.keys(ch).filter(function(f){return f!=='match';}).map(function(f){return '« '+m[f]+' » → « '+ch[f]+' »';}).join(', '),ch:ch};
    }),true);
  // 2. Fautes de frappe connues
  add('typo','Faute de frappe probable','Correction proposée dans le lieu ou le nom des équipes.',
    allData.map(function(m){var ch={},txt=[];['lieu','match','domicile','exterieur'].forEach(function(f){var v=m[f]||'',n=v;QC_TYPOS.forEach(function(t){n=n.split(t[0]).join(t[1]);});if(n!==v){ch[f]=n;if(f==='lieu'||!txt.length)txt.push('« '+v+' » → « '+n+' »');}});return Object.keys(ch).length?{m:m,txt:txt.join(', '),ch:ch}:null;}).filter(Boolean),true);
  // 3. Incohérences statut / quantité
  add('incoh','Statut et quantité incohérents','Ex. : marqué manquant mais quantité 1. Ouvre la fiche pour trancher.',
    allData.filter(function(m){var q=+m.quantite||0;return (_miss(m)&&q>0)||(m.en_reception&&m.programme)||(m.programme&&q===0)||(m.sans_programme&&m.programme);}).map(function(m){var q=+m.quantite||0;
      return {m:m,txt:m.en_reception&&m.programme?'Possédé ET « en cours de réception »':m.sans_programme&&m.programme?'Possédé ET « sans programme »':(!m.programme?'Manquant mais quantité '+q:'Possédé mais quantité 0')};}),false);
  // 4. Doublons de saisie
  var seen={};allData.forEach(function(m){var k=m.date+'|'+qcKey(m.domicile)+'|'+qcKey(m.exterieur);(seen[k]=seen[k]||[]).push(m);});
  add('dbl','Même match saisi deux fois','Même date et mêmes équipes : une des deux fiches est sans doute en trop.',
    [].concat.apply([],Object.keys(seen).filter(function(k){return seen[k].length>1;}).map(function(k){return seen[k].map(function(m){return {m:m,txt:seen[k].length+' fiches identiques (n° '+seen[k].map(function(x){return x.id;}).join(', ')+')'};});})),false);
  // 5. Date invalide
  add('date','Date invalide ou année incohérente','Format attendu : JJ/MM/AAAA.',
    allData.filter(function(m){var p=String(m.date||'').split('/');return p.length!==3||p[2].length!==4||+p[1]<1||+p[1]>12||+p[0]<1||+p[0]>31||(m.year&&String(m.year)!==p[2]);}).map(function(m){return {m:m,txt:'Date « '+(m.date||'')+' », année « '+(m.year||'')+' »'};}),false);
  // 8. Possédé sans scan
  add('noscan','Possédé sans scan de couverture','À scanner pour compléter la collection.',
    allData.filter(function(m){return m.programme&&!(m.image_couverture||'').trim();}).map(function(m){return {m:m,txt:'Pas de couverture'};}),false);
  // 8 ter. Possédé, mais la couverture est la photo d'un vendeur (filigrane) : à remplacer par ton scan
  add('vendeur','Photo de vendeur à remplacer par ton scan','Couverture avec le filigrane d’un vendeur (Mullock, Rugby Relics…) alors que tu as le programme. La ligne disparaît dès que tu mets ton scan.',
    allData.filter(function(m){return m.programme&&PHOTOS_VENDEURS.indexOf(String(m.image_couverture||'').split('?')[0].split('/').pop())>=0;}).map(function(m){return {m:m,txt:'Couverture filigranée'};}),false);
  // 8 bis. Possédé sans cote
  add('nocote','Possédé sans cote','Programme dans ta collection mais sans valeur estimée. Ouvre la fiche pour ajouter la cote.',
    allData.filter(function(m){return m.programme&&!_coteN(m);}).map(function(m){return {m:m,txt:'Pas de cote'};}),false);
  // 9. Champs vides
  add('vide','Informations manquantes','Score (matchs déjà joués), lieu ou équipe non renseignés.',
    allData.map(function(m){var t=[];if(!(m.lieu||'').trim())t.push('lieu');if(!(m.domicile||'').trim()||!(m.exterieur||'').trim())t.push('équipe');if(!(m.score||'').trim()&&qcPast(m))t.push('score');return t.length?{m:m,txt:'Sans '+t.join(', ')}:null;}).filter(Boolean),false);
  return G;
}

function qcBadge(){
  var n=0;try{qcRun().forEach(function(g){n+=g.items.length;});}catch(e){}
  document.querySelectorAll('.qc-n').forEach(function(b){b.textContent=n?n:'';b.style.display=n?'inline-block':'none';});
}

function openQC(){
  var G=qcRun(),open=window._qcOpen||{};
  var old=document.getElementById('qc');var st=old?old.scrollTop:0;if(old)old.remove();
  var total=G.reduce(function(s,g){return s+g.items.length;},0);
  var h='<div id="qc" class="imp" style="display:block;z-index:95"><div class="imp-wrap" style="max-width:900px">'
   +'<div class="imp-hdr"><div class="imp-title">&#129658; Contr&#244;le qualit&#233; &mdash; '+total+' point'+(total>1?'s':'')+' &#224; voir</div><button class="btn-o" onclick="document.getElementById(\'qc\').remove();qcBadge()">&#10005; Fermer</button></div>';
  if(!total)h+='<div class="imp-box" style="text-align:center;color:var(--ok);font-size:16px">&#10003; Aucune anomalie d&#233;tect&#233;e.</div>';
  G.forEach(function(g){
    var isOpen=open[g.id]!==false&&(open[g.id]||g.items.length<=12);
    h+='<div class="imp-box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;cursor:pointer" onclick="qcToggle(\''+g.id+'\','+(!isOpen)+')">'
      +'<h3 style="margin:0">'+(isOpen?'&#9662;':'&#9656;')+' '+g.title+' <span style="color:var(--blanc);font-family:Inter,sans-serif;font-size:14px">('+g.items.length+')</span></h3>'
      +(g.fix?'<button class="btn-o" onclick="event.stopPropagation();qcFixAll(\''+g.id+'\')">&#10003; Tout corriger</button>':'')+'</div>'
      +'<div style="font-size:12px;color:var(--gris);margin:4px 0 '+(isOpen?'10px':'0')+'">'+g.help+'</div>';
    if(isOpen){
      h+='<div class="imp-tbl" style="max-height:none"><table><tbody>';
      g.items.forEach(function(x){
        var m=x.m;
        h+='<tr style="border-top:1px solid #ECE7DA"><td style="padding:6px 8px;white-space:nowrap;color:var(--gris)">'+esc0(m.date)+'</td>'
          +'<td style="padding:6px 8px;cursor:pointer" onclick="openModal('+m.id+')"><b>'+esc0(m.match)+'</b>'+(m.categorie==='club'?' <span style="font-size:10px;color:var(--gris)">CLUB</span>':'')+'<div style="font-size:12px;color:var(--gris)">'+esc0(x.txt)+'</div></td>'
          +'<td style="padding:6px 8px;text-align:right;white-space:nowrap">'
          +(x.ch?'<button class="btn-o" style="padding:4px 8px;font-size:12px" onclick="qcFix(\''+g.id+'\','+m.id+')">Corriger</button> ':'')
          +'<button class="btn-o" style="padding:4px 8px;font-size:12px" onclick="openModal('+m.id+')">Fiche</button> '
          +'<button class="btn-o" style="padding:4px 8px;font-size:12px;color:var(--gris);border-color:var(--bord)" title="Ne plus signaler ce point sur cet appareil" onclick="qcSetOk(\''+g.id+':'+m.id+'\')">C\'est bon</button></td></tr>';
      });
      h+='</tbody></table></div>';
    }
    h+='</div>';
  });
  h+='<div style="font-size:12px;color:var(--gris);text-align:center;margin-top:6px">« C\'est bon » masque un point sur cet appareil. Les corrections sont enregistr&#233;es directement dans ta base (une sauvegarde est faite chaque dimanche).</div></div></div>';
  document.body.insertAdjacentHTML('beforeend',h);
  document.getElementById('qc').scrollTop=st;
  window._qcGroups=G;
}
function qcToggle(id,v){window._qcOpen=window._qcOpen||{};window._qcOpen[id]=v;openQC();}

async function qcApply(item){
  if(!_user&&!(await needAuth()))throw new Error('Connexion requise');
  var r=await sb.from('programmes').update(item.ch).eq('id',item.m.id);
  if(r.error)throw r.error;
  Object.keys(item.ch).forEach(function(k){item.m[k]=item.ch[k];});
}
async function qcFix(gid,id){
  var g=(window._qcGroups||[]).filter(function(x){return x.id===gid;})[0];if(!g)return;
  var it=g.items.filter(function(x){return x.m.id===id;})[0];if(!it||!it.ch)return;
  try{await qcApply(it);toast('&#10003; Corrigé : '+esc0(it.m.match));}catch(e){toast('&#9888; Erreur : '+e.message);}
  qcAfter();
}
async function qcFixAll(gid){
  var g=(window._qcGroups||[]).filter(function(x){return x.id===gid;})[0];if(!g)return;
  var ok=0,ko=0;
  for(var i=0;i<g.items.length;i++){if(!g.items[i].ch)continue;try{await qcApply(g.items[i]);ok++;}catch(e){ko++;}}
  toast('&#10003; '+ok+' correction'+(ok>1?'s':'')+(ko?' — '+ko+' erreur(s)':''));
  qcAfter();
}
function qcAfter(){try{buildTeams();updateStats();applyF();if(typeof applyClubF==='function')applyClubF();}catch(e){}openQC();qcBadge();}

/* ===== LIEN DE PARTAGE ===== */
function shareLink(){
  var url=location.href.split('#')[0].split('?')[0].replace(/index\.html$/,'').replace(/\/?$/,'/')+'partage.html';
  var done=function(){toast('&#128279; Lien de la page publique copié (recherchés + doubles, sans prix)');};
  if(navigator.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){navigator.share({title:'Programmes recherchés & doublons',url:url}).catch(function(){});return;}
  if(navigator.clipboard){navigator.clipboard.writeText(url).then(done,function(){window.open(url,'_blank');});}
  else window.open(url,'_blank');
}

/* ===== SAUVEGARDE COMPLETE ===== */
function _bkLast(){try{return +localStorage.getItem('rugby_last_backup')||0;}catch(e){return 0;}}
// Copie automatique du dimanche : elle dépose sa date dans le stockage (etat/sauvegarde.json) une fois terminée.
// Le bouton ne passe en alerte que si AUCUNE copie (automatique ou manuelle) n'a moins de 9 jours.
var _bkAuto=null;
async function _bkLoad(){
  try{var r=await fetch(sb.storage.from('programmes').getPublicUrl('etat/sauvegarde.json').data.publicUrl+'?t='+Date.now());
    if(r.ok)_bkAuto=await r.json();}catch(e){}
  _bkMark();
}
function _bkMark(){
  var man=_bkLast(),auto=_bkAuto&&Date.parse(_bkAuto.date)||0,last=Math.max(man,auto);
  var due=!last||(Date.now()-last)>9*864e5,fd=function(t){return new Date(t).toLocaleDateString('fr-FR');};
  var ta=auto?'Copie automatique : '+fd(auto)+' ('+_bkAuto.programmes+' programmes, '+_bkAuto.scans+' scans'+(_bkAuto.erreurs?', '+_bkAuto.erreurs+' erreur(s)':'')+')':'Copie automatique : date inconnue';
  var tm=man?'Copie sur ce Mac : '+fd(man):'Copie sur ce Mac : aucune';
  document.querySelectorAll('.bk-btn').forEach(function(b){b.classList.toggle('due',due);b.title=ta+' — '+tm;});
  var el=document.getElementById('bk-info');if(el)el.innerHTML=esc(ta)+'<br>'+esc(tm);
}
async function backupAll(){
  toast('&#128190; Sauvegarde en cours...');
  // Relit toute la base directement (pas seulement ce qui est affiché)
  var rows=[],from=0,step=1000;
  while(true){
    var r=await sb.from('programmes').select('*').order('id',{ascending:true}).range(from,from+step-1);
    if(r.error){toast('&#9888; Erreur sauvegarde : '+r.error.message);return;}
    rows=rows.concat(r.data||[]);
    if(!r.data||r.data.length<step)break;
    from+=step;
  }
  var d=new Date(),stamp=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  // 1) JSON complet (toutes les colonnes, pour restauration)
  var tr=await sb.from('tournees').select('*').order('annee',{ascending:true});
  var tours=(tr&&tr.data)||[];
  var ph=[],pf=0;while(true){var pr=await sb.from('prix_historique').select('*').order('id',{ascending:true}).range(pf,pf+999);if(pr.error||!pr.data)break;ph=ph.concat(pr.data);if(pr.data.length<1000)break;pf+=1000;}
  var payload={app:'programme-rugby-france',table:'programmes',date:d.toISOString(),count:rows.length,rows:rows,tournees:tours,prix_historique:ph};
  var blob=new Blob([JSON.stringify(payload,null,1)],{type:'application/json'});
  var u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='rugby_sauvegarde_'+stamp+'.json';a.click();
  setTimeout(function(){URL.revokeObjectURL(u);},2000);
  // 2) Excel complet lisible (France + Club, toutes colonnes)
  try{
    var cols={};rows.forEach(function(m){Object.keys(m).forEach(function(k){cols[k]=1;});});
    var keys=Object.keys(cols);
    var wb=XLSX.utils.book_new();
    [['France',function(m){return m.categorie!=='club';}],['Club',function(m){return m.categorie==='club';}]].forEach(function(s){
      var sub=rows.filter(s[1]).map(function(m){var o={};keys.forEach(function(k){var v=m[k];o[k]=(v&&typeof v==='object')?JSON.stringify(v):(v==null?'':v);});return o;});
      if(sub.length){var ws=XLSX.utils.json_to_sheet(sub,{header:keys});ws['!autofilter']={ref:ws['!ref']};XLSX.utils.book_append_sheet(wb,ws,s[0]);}
    });
    if(tours.length){var wt=XLSX.utils.json_to_sheet(tours);XLSX.utils.book_append_sheet(wb,wt,'Tourn\u00e9es');}
    if(ph.length){var wp=XLSX.utils.json_to_sheet(ph);wp['!autofilter']={ref:wp['!ref']};XLSX.utils.book_append_sheet(wb,wp,'Prix');}
    setTimeout(function(){XLSX.writeFile(wb,'rugby_sauvegarde_'+stamp+'.xlsx');},600);
  }catch(e){console.warn('Excel sauvegarde',e);}
  try{localStorage.setItem('rugby_last_backup',String(Date.now()));}catch(e){}
  _bkMark();
  toast('&#128190; Sauvegarde téléchargée : '+rows.length+' programmes (JSON + Excel)');
}

/* ===== FICHE VITRINE ===== */
function _status(m){
  if(_recu(m))return{c:'rc',t:'&#8987; En cours<br>de r&#233;ception',bp:'r'};
  if(m.sans_programme)return{c:'sp',t:'&#8709; Sans programme',bp:'s'};
  if(m.programme)return m.quantite>1?{c:'dbl',t:'&#10003; D&#233;j&#224; eu<br>&#215;'+m.quantite+' doublon',bp:'y'}:{c:'ok',t:'&#10003; D&#233;j&#224; eu',bp:'y'};
  return{c:'ko',t:'&#10007; Manquant',bp:'n'};
}
function showView(m){
  var st=_status(m),v=document.getElementById('m-view');
  var hero=m.image_couverture
    ?'<img src="'+esc(m.image_couverture)+'" alt="Couverture du programme" onclick="openZoom(this.src,\'Couverture\')">'
    :'<div class="ph">'+(m.categorie==='club'?'&#127942;':'&#127945;')+'</div>';
  var bpTxt=_recu(m)?'&#8987; En cours de r&#233;ception':m.sans_programme?'&#8709; Sans programme':(m.programme?'&#10003; Dans ma collection':'&#10007; Manquant');
  var f=function(l,val){return val?'<div><span>'+l+'</span>'+esc(val)+'</div>':'';};
  v.innerHTML='<div class="mv-hero">'+hero+'<div class="mv-st"><span class="bp '+st.bp+'">'+bpTxt+'</span></div></div>'
    +'<div class="mv-tabs"><button id="mvt-1" class="on" onclick="mvTab(1)">Fiche</button><button id="mvt-2" onclick="mvTab(2,'+m.id+')">Historique des prix</button></div>'
    +'<div class="mv-b mv-h" id="mv-p2" style="display:none"></div>'
    +'<div class="mv-b" id="mv-p1">'
    +(m.score?'<div class="mv-score">'+esc(m.score)+'</div>':'')
    +'<div class="mv-facts">'+f('Date',m.date)+f('Lieu',m.lieu)+f('Comp&#233;tition',m.type_match)+f('Tourn&#233;e',tourLabel(m.tournee_id))+f('&#201;tat',m.etat)
    +(m.quantite>1?'<div><span>Quantit&#233;</span>&#215;'+m.quantite+' (doublon)</div>':'')+'</div>'
    +_valeurFiche(m)
    +(m.notes?'<div class="mv-notes">'+esc(m.notes)+'</div>':'')
    +'<div class="mv-num" id="mv-num"><h4>Version num&#233;rique <small>livrets PDF</small></h4><div id="num-list" class="num-empty">Chargement&#8230;</div>'
    +'<label class="num-add">+ Ajouter un PDF<input type="file" accept="application/pdf" multiple style="display:none" onchange="numUpload(this,'+m.id+')"></label></div>'
    +(m.image_feuille?'<button class="mv-fdm" onclick="openZoom(\''+esc(m.image_feuille)+'\',\'Feuille de match\')"><img src="'+esc(m.image_feuille)+'" alt="">Feuille de match</button>':'')
    +'<div class="mact" style="justify-content:space-between">'
    +'<button class="btn-o" onclick="toggleFav('+m.id+');setTimeout(function(){showView(allData.filter(function(x){return x.id==='+m.id+';})[0]);},50)">'+(m.favori?'&#9733; Favori':'&#9734; Ajouter aux favoris')+'</button>'
    +'<button class="btn" onclick="showEdit()">&#9998; Modifier</button></div>'
    +'<div class="mv-hint">&#8592; Glisse pour passer au match suivant &#8594;</div>'
    +'</div>';
  v.style.display='block';document.getElementById('m-edit').style.display='none';
  numList(m.id);
}
/* ===== VALEUR (fiche) ===== */
function _fmtD(d){if(!d)return'';var p=String(d).split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:d;}
function _valeurFiche(m){
  var pa=_prixN(m),cm=_marcheN(m),h='<div class="mv-val"><h4>Valeur</h4><div class="mv-vt">';
  if(m.programme)h+='<div class="vt"><span>Prix d&#8217;achat</span><b>'+(pa?_eur(pa):'&#8212;')+'</b><small>Ce que tu as pay&#233;</small></div>';
  h+='<div class="vt cm"><span>Cote march&#233;</span><b>'+(cm?_eur(cm):'&#8212;')+'</b><small>'
    +(cm&&m.programme&&pa?((cm-pa>=0?'+':'&#8722;')+_eur(Math.abs(cm-pa))+' par rapport &#224; ton prix d&#8217;achat'):(cm?'':(pa&&!m.programme?'Ancienne cote : '+_eur(pa):'Pas encore de cote march&#233;')))+'</small></div></div>';
  if(cm)h+='<div class="mv-src"><span class="tag">'+esc(m.cote_source||'')+'</span>'+esc(m.cote_detail||'')+(m.cote_date?' &#183; mise &#224; jour le '+_fmtD(m.cote_date):'')+'</div>';
  h+='<button class="mv-lnk" onclick="mvTab(2,'+m.id+')">Voir l&#8217;historique des prix &#8594;</button></div>';
  return h;
}
function mvTab(n,id){
  var p1=document.getElementById('mv-p1'),p2=document.getElementById('mv-p2');if(!p1||!p2)return;
  p1.style.display=n===1?'block':'none';p2.style.display=n===2?'block':'none';
  document.getElementById('mvt-1').className=n===1?'on':'';document.getElementById('mvt-2').className=n===2?'on':'';
  if(n===2&&id!=null)prixHist(id);
}
async function prixHist(id){
  var el=document.getElementById('mv-p2');if(!el)return;
  el.innerHTML='<div class="num-empty">Chargement&#8230;</div>';
  var r=await sb.from('prix_historique').select('*').eq('programme_id',id).order('date_vente',{ascending:false,nullsFirst:false});
  if(r.error){el.innerHTML='<div class="num-empty">Erreur : '+esc(r.error.message)+'</div>';return;}
  var m=allData.filter(function(x){return x.id===id;})[0]||{},L=r.data||[];
  var eur=function(x){return x.prix_eur!=null?+x.prix_eur:(x.devise==='EUR'?+x.prix:Math.round(x.prix*1.17));};
  var adj=L.filter(function(x){return x.type==='adjuge';}),dem=L.filter(function(x){return x.type==='demande';});
  var cm=_marcheN(m),pa=_prixN(m);
  var mn=adj.length?Math.min.apply(null,adj.map(eur)):0,mx=adj.length?Math.max.apply(null,adj.map(eur)):0;
  var lastD=dem[0];
  var k=function(lbl,v,sub,cls){return'<div class="hk'+(cls?' '+cls:'')+'"><span>'+lbl+'</span><b>'+v+'</b><small>'+sub+'</small></div>';};
  var h='<div class="hks">'+k('Cote march&#233;',cm?_eur(cm):'&#8212;',m.cote_detail?esc(m.cote_detail):'Pas encore calcul&#233;e','cm')
    +(m.programme?k('Prix d&#8217;achat',pa?_eur(pa):'&#8212;',m.etat?'Ton exemplaire, &#233;tat '+esc(m.etat).toLowerCase():'Ton exemplaire'):'')
    +k('Fourchette adjug&#233;e',adj.length?(mn===mx?_eur(mn):Math.round(mn)+' &#8211; '+_eur(mx)):'&#8212;',adj.length?adj.length+' vente'+(adj.length>1?'s':'')+' aux ench&#232;res, hors frais':'Aucune vente relev&#233;e')
    +k('Prix demand&#233; revendeur',lastD?_eur(eur(lastD)):'&#8212;',lastD?esc(lastD.source)+(lastD.devise==='GBP'?', '+lastD.prix+'&#160;&#163;':''):'Aucun relev&#233;','dm')+'</div>';
  if(!L.length){el.innerHTML=h+'<div class="num-empty" style="margin-top:14px">Aucun prix relev&#233; pour ce programme. Les prix arrivent par import (ventes Mullock, sites revendeurs).</div>';return;}
  h+=_prixChart(L,eur,cm);
  h+='<div class="ht-w"><table class="ht"><thead><tr><th>Date</th><th>Source</th><th>Type</th><th class="r">Prix</th><th class="r">&#8776; &#8364;</th><th>Compt&#233; dans la cote</th></tr></thead><tbody>'
    +L.map(function(x){var cur=x.devise==='GBP'?'&#163;':(x.devise==='EUR'?'&#8364;':esc(x.devise));
      var src=esc(x.source)+(x.vente?' &#183; '+esc(x.vente):'');if(x.lien)src='<a href="'+esc(x.lien)+'" target="_blank" rel="noopener">'+src+'</a>';
      var lot=x.type==='lot',typ=x.type==='adjuge'?'Adjug&#233;':(x.type==='demande'?'Prix demand&#233;':(lot?'Prix de lot'+(x.nb_lot?' ('+x.nb_lot+' progr.)':''):'Mon achat'));
      return'<tr'+(lot?' class="hl"':'')+'><td>'+(x.date_vente?_fmtD(x.date_vente):'<span class="mut">Date inconnue</span>')+'</td><td>'+src+'</td><td class="'+(x.type==='adjuge'?'ta':(lot?'tl':'td'))+'">'+typ+'</td>'
        +'<td class="r">'+(+x.prix).toLocaleString('fr-FR')+'&#160;'+cur+'</td><td class="r">'+_eur(eur(x))+'</td><td>'+(x.type==='adjuge'?'Oui':'<span class="mut">'+(lot?'Non (prix du lot entier)':'Non (revendeur)')+'</span>')+'</td></tr>';}).join('')
    +'</tbody></table></div>'
    +'<div class="hnote">Les prix sont ajout&#233;s par import (ventes Mullock, Sportsmem, eBay et Delcampe, relev&#233;s Rugby Relics, Matheson, Love Rugby, Rugbyreplay, Sportspages et eBay). La cote march&#233; = m&#233;diane des prix adjug&#233;s en euros, hors frais ; sans vente aux ench&#232;res, elle est estim&#233;e depuis les prix des revendeurs ramen&#233;s au niveau des ench&#232;res. Un prix de lot est celui d&#8217;un lot de plusieurs programmes : il est montr&#233; pour info, sans compter dans la cote.</div>';
  el.innerHTML=h;
}
function _prixChart(L,eur,cm){
  var pts=L.filter(function(x){return x.date_vente&&x.type!=='lot';}).map(function(x){return{t:new Date(x.date_vente).getTime(),v:eur(x),a:x.type==='adjuge',x:x};});
  if(!pts.length)return'';
  var W=640,H=260,l=52,r=20,tp=18,b=34,tmin=Math.min.apply(null,pts.map(function(p){return p.t;})),tmax=Math.max.apply(null,pts.map(function(p){return p.t;}));
  var y0=new Date(tmin).getFullYear(),y1=new Date(tmax).getFullYear()+1;tmin=new Date(y0,0,1).getTime();tmax=new Date(y1,0,1).getTime();
  var vmax=Math.max(cm||0,Math.max.apply(null,pts.map(function(p){return p.v;})))*1.12||10;
  var X=function(t){return l+(t-tmin)/(tmax-tmin)*(W-l-r);},Y=function(v){return H-b-(v/vmax)*(H-b-tp);};
  var s='<svg class="hc" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="&#201;volution des prix relev&#233;s">';
  for(var i=0;i<=3;i++){var v=vmax/3*i;s+='<line x1="'+l+'" x2="'+(W-r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="'+(i?'#EFEBE1':'#D8D1BF')+'"/><text x="'+(l-8)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+Math.round(v)+' &#8364;</text>';}
  var step=Math.max(1,Math.ceil((y1-y0)/8));
  for(var y=y0;y<=y1;y+=step){var x=X(new Date(y,0,1).getTime());s+='<text x="'+x+'" y="'+(H-12)+'" text-anchor="middle">'+y+'</text>';}
  if(cm)s+='<line x1="'+l+'" x2="'+(W-r)+'" y1="'+Y(cm)+'" y2="'+Y(cm)+'" stroke="var(--vert)" stroke-width="2" stroke-dasharray="6 5"/><text x="'+(W-r-4)+'" y="'+(Y(cm)-6)+'" text-anchor="end" fill="var(--vert)" font-weight="600">Cote '+Math.round(cm)+' &#8364;</text>';
  pts.forEach(function(p){var x=X(p.t),y=Y(p.v),tt='<title>'+_fmtD(p.x.date_vente)+' &#183; '+esc(p.x.source)+' &#183; '+Math.round(p.v)+' &#8364;</title>';
    s+=p.a?'<circle cx="'+x+'" cy="'+y+'" r="6" fill="var(--vert)">'+tt+'</circle>':'<rect x="'+(x-5)+'" y="'+(y-5)+'" width="10" height="10" transform="rotate(45 '+x+' '+y+')" fill="#fff" stroke="#B45309" stroke-width="2.5">'+tt+'</rect>';});
  s+='</svg>';
  return'<div class="hcw"><div class="hcl"><span><i class="d"></i>Adjug&#233;</span><span><i class="q"></i>Prix demand&#233;</span><span><i class="l"></i>Cote march&#233;</span></div>'+s+'</div>';
}
/* ===== VERSION NUMÉRIQUE (livrets PDF dans le stockage Supabase : programmes/numerique/match_<id>__<nom>.pdf) ===== */
var NUM_DIR='numerique';
function _numPfx(id){return 'match_'+id+'__';}
function _numSize(b){return b>1048576?(b/1048576).toFixed(1).replace('.',',')+' Mo':Math.max(1,Math.round(b/1024))+' Ko';}
async function numList(id){
  var el=document.getElementById('num-list');if(!el)return;
  try{
    var r=await sb.storage.from('programmes').list(NUM_DIR,{search:_numPfx(id),limit:50,sortBy:{column:'name',order:'asc'}});
    if(r.error)throw r.error;
    if(editId!==id)return;
    var files=(r.data||[]).filter(function(f){return f.name.indexOf(_numPfx(id))===0;});
    var cur=allData.find(function(x){return x.id===id;});
    if(cur)cur._numN=files.length;
    if(!files.length){el.className='num-empty';el.innerHTML='Aucun PDF pour ce programme.';return;}
    el.className='';
    var ic='<svg class="num-ic" viewBox="0 0 36 44" aria-hidden="true"><path d="M2 2H24L34 12V42H2Z" fill="#F5F2EA" stroke="#1F3F8F" stroke-width="2"/><path d="M24 2V12H34" fill="none" stroke="#1F3F8F" stroke-width="2"/><text x="18" y="33" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1F3F8F">PDF</text></svg>';
    el.innerHTML=files.map(function(f){
      var path=NUM_DIR+'/'+f.name,url=sb.storage.from('programmes').getPublicUrl(path).data.publicUrl,nom=f.name.slice(_numPfx(id).length);
      var sz=f.metadata&&f.metadata.size?_numSize(f.metadata.size):'';
      return'<div class="num-row">'+ic+'<div class="num-n"><b>'+esc(nom)+'</b><span>'+(/_imprimeur/i.test(nom)?'Version imprimeur':'Livret')+(sz?' &#183; '+sz:'')+'</span></div>'
        +'<a href="'+esc(url)+'" target="_blank" rel="noopener">Ouvrir</a>'
        +'<a href="'+esc(url)+'?download='+encodeURIComponent(nom)+'">T&#233;l&#233;charger</a>'
        +'<button class="lk del" onclick="numDel('+id+',\''+esc(f.name).replace(/'/g,'\\\'')+'\')">Retirer</button></div>';
    }).join('');
  }catch(e){el.className='num-empty';el.innerHTML='Liste indisponible ('+esc(e.message||e)+').';}
}
async function numUpload(input,id){
  if(!(await needAuth()))return;
  var files=Array.from(input.files||[]);input.value='';if(!files.length)return;
  for(var i=0;i<files.length;i++){
    var f=files[i];
    if(!/\.pdf$/i.test(f.name)&&f.type!=='application/pdf'){toast('&#10060; '+esc(f.name)+' n’est pas un PDF');continue;}
    var nom=f.name.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9._-]+/g,'_');
    toast('Envoi de '+esc(nom)+' ('+_numSize(f.size)+')…');
    var r=await sb.storage.from('programmes').upload(NUM_DIR+'/'+_numPfx(id)+nom,f,{contentType:'application/pdf',upsert:true});
    if(r.error){toast('&#10060; '+esc(nom)+' : '+esc(r.error.message||r.error)+(f.size>50*1048576?' (fichier trop lourd ?)':''));continue;}
    toast('PDF ajouté : '+esc(nom));
  }
  numList(id);
}
async function numDel(id,name){
  if(!(await needAuth()))return;
  if(!confirm('Retirer ce PDF du programme ?\n'+name.slice(_numPfx(id).length)))return;
  var r=await sb.storage.from('programmes').remove([NUM_DIR+'/'+name]);
  if(r.error){toast('&#10060; '+esc(r.error.message||r.error));return;}
  toast('PDF retiré');numList(id);
}
function showEdit(){document.getElementById('m-view').style.display='none';document.getElementById('m-edit').style.display='block';}
// Balayage gauche/droite sur téléphone pour passer d'une fiche à l'autre
(function(){
  var ov=document.getElementById('ov'),x0=null,y0=0;
  ov.addEventListener('touchstart',function(e){if(document.getElementById('m-view').style.display==='none'){x0=null;return;}x0=e.touches[0].clientX;y0=e.touches[0].clientY;},{passive:true});
  ov.addEventListener('touchend',function(e){if(x0===null)return;var dx=e.changedTouches[0].clientX-x0,dy=e.changedTouches[0].clientY-y0;x0=null;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)navModal(dx<0?1:-1);},{passive:true});
})();
function _rerenderCur(){if(_curTab==='home')renderHome();if(_curTab==='wall')renderWall();}

/* ===== ACCUEIL ===== */
function _decOf(m){var y=+m.year||+(String(m.date||'').slice(-4))||0;return y?Math.floor(y/10)*10:0;}
function _byDate(a,b){return dn(a.date)-dn(b.date);}
function _goDecade(d){switchTab(0);document.getElementById('f-y1').value=d;document.getElementById('f-y2').value=d+9;setProg('non');window.scrollTo(0,0);}
function _goProg(v){switchTab(0);resetF();setProg(v);window.scrollTo(0,0);}
function renderHome(){
  var el=document.getElementById('home-content');if(!el)return;
  if(!allData.length){el.innerHTML='<div class="no-res">Chargement&#8230;</div>';return;}
  var fr=allData.filter(function(m){return m.categorie!=='club';}),cl=allData.filter(function(m){return m.categorie==='club';});
  var own=fr.filter(function(m){return m.programme;}),miss=fr.filter(_miss),recep=fr.filter(_recu).length;
  var pctR=fr.length?own.length/fr.length*100:0,pct=pctR.toFixed(1).replace('.',',');
  var sans=fr.filter(function(m){return m.sans_programme;}).length;
  var dbl=fr.reduce(function(s,m){return s+(m.programme&&m.quantite>1?m.quantite-1:0);},0);
  var scans=fr.filter(function(m){return m.image_couverture;}).length;
  var cot=miss.filter(function(m){return _coteN(m)>0;}).sort(function(a,b){return _coteN(b)-_coteN(a);});
  var cotTot=cot.reduce(function(a,m){return a+_coteN(m);},0);
  var clOwn=cl.filter(function(m){return m.programme;}).length,clPct=cl.length?clOwn/cl.length*100:0;
  var bz=cl.filter(function(m){return /b[eé]ziers/i.test(m.match||'');}),bzOwn=bz.filter(function(m){return m.programme;}).length;
  var D={};fr.forEach(function(m){var d=_decOf(m);if(!d)return;D[d]=D[d]||{t:0,o:0,miss:[]};D[d].t++;if(m.programme)D[d].o++;else if(_miss(m))D[d].miss.push(m);});
  var decs=Object.keys(D).map(Number).sort(function(a,b){return a-b;});
  var decHTML=decs.map(function(d){var x=D[d],p=x.t?Math.round(x.o/x.t*1000)/10:0;
    return'<button class="dec" onclick="_goDecade('+d+')" title="Voir les manquants des ann&#233;es '+d+'"><span class="y">'+d+'s</span><span class="b"><div class="'+(p===100?'full':'')+'" style="width:'+p+'%"></div></span><span class="n">'+x.o+' / '+x.t+'</span></button>';}).join('');
  var near=[];decs.forEach(function(d){var x=D[d];if(x.miss.length>=1&&x.miss.length<=3)x.miss.forEach(function(m){near.push(m);});});
  near.sort(_byDate);
  var row=function(m,list){return'<button onclick="_openFrom('+m.id+',\''+list+'\')"><span>'+esc(m.match)+'</span><span class="d">'+esc(m.date)+'</span></button>';};
  var rowC=function(m){var lieu=(m.lieu||'').split(',');lieu=lieu.length>2?lieu[lieu.length-2].trim():(lieu[0]||'').trim();
    return'<button onclick="_openFrom('+m.id+',\'cot\')"><span class="t"><b>'+esc(m.match)+'</b><span class="d">'+esc(m.date)+(lieu?' &#183; '+esc(lieu):'')+'</span></span><span class="c">'+_coteN(m).toLocaleString('fr-FR')+' &#8364;</span></button>';};
  var recent=allData.filter(function(m){return m.programme&&m.image_couverture;}).sort(function(a,b){return b.id-a.id;}).slice(0,12);
  window._homeLists={near:near,cot:cot,recent:recent};
  el.innerHTML=
    '<div class="h-top">'
    +'<div class="h-hero"><div class="h-lbl">XV de France &#8212; progression</div>'
    +'<div class="h-big">'+own.length+' <small>/ '+fr.length+' programmes</small><em>'+pct+' %</em></div>'
    +'<div class="h-bar" role="img" aria-label="'+pct+' % de la collection France"><div style="width:'+pctR+'%"></div></div>'
    +'<div class="h-sub">Encore <b>'+miss.length+'</b> programmes &#224; trouver'+(sans?', dont '+sans+' not&#233;s &#171; sans programme &#187;':'')+'.'+(recep?' <b>'+recep+'</b> en cours de r&#233;ception.':'')+'</div></div>'
    +(cl.length?'<button class="h-club" onclick="switchTab(3)"><div class="h-lbl">Finales de club</div><div class="h-big">'+clOwn+' <small>/ '+cl.length+'</small></div>'
      +'<div class="h-bar"><div style="width:'+clPct+'%"></div></div><div class="h-sub">B&#233;ziers : <b>'+bzOwn+'</b> finale'+(bzOwn>1?'s':'')+' poss&#233;d&#233;e'+(bzOwn>1?'s':'')+' sur '+bz.length+' jou&#233;es.</div></button>':'')
    +'</div>'
    +'<div class="h-tiles">'
    +'<button class="h-tile" onclick="_goProg(\'non\')"><div class="v" style="color:var(--rouge)">'+miss.length+'</div><div class="l">Manquants</div><div class="s">voir la liste</div></button>'
    +'<button class="h-tile" onclick="_goProg(\'dbl\')"><div class="v" style="color:var(--vert)">'+dbl+'</div><div class="l">Doublons &#224; &#233;changer</div><div class="s">exemplaires en trop</div></button>'
    +'<button class="h-tile" onclick="switchTab(5)"><div class="v">'+scans+'</div><div class="l">Couvertures scann&#233;es</div><div class="s">poss&#233;d&#233;s ou non</div></button>'
    +'<button class="h-tile" onclick="_goProg(\'non\');document.getElementById(\'srt\').value=\'cd\';applyF()"><div class="v">'+cotTot.toLocaleString('fr-FR')+' &#8364;</div><div class="l">Cote des manquants</div><div class="s">'+cot.length+' programmes cot&#233;s</div></button>'
    +'</div>'
    +'<div class="h-grid"><div>'
    +'<div class="h-card"><h3>Progression par d&#233;cennie</h3><div class="sub">Clique une d&#233;cennie pour voir ses manquants</div>'+decHTML+'</div>'
    +'</div><div>'
    +'<div class="h-card"><h3>Les plus chers &#224; trouver</h3><div class="lst">'
    +(cot.length?cot.slice(0,6).map(rowC).join(''):'<div class="h-empty">Aucun manquant cot&#233;.</div>')+'</div></div>'
    +'<div class="h-card"><h3>Presque compl&#232;tes</h3><div class="sub">D&#233;cennies o&#249; il ne manque que 1 &#224; 3 programmes</div><div class="lst">'
    +(near.length?near.slice(0,12).map(function(m){return row(m,'near');}).join(''):'<div class="h-empty">Aucune d&#233;cennie dans ce cas.</div>')+'</div></div>'
    +'</div></div>'
    +(recent.length?'<div class="h-card"><h3>Derni&#232;res entr&#233;es</h3><div class="thumbs">'+recent.map(function(m){return'<button onclick="_openFrom('+m.id+',\'recent\')">'+vigImg(m.image_couverture)+'<span>'+esc(m.date)+'<br>'+esc(_adversaire(m)||m.match)+'</span></button>';}).join('')+'</div></div>':'');
}
function _openFrom(id,list){openModal(id,(window._homeLists||{})[list]||null);}

/* ===== MUR DE COUVERTURES ===== */
var _wallScope='france';
function setWallScope(s){_wallScope=s;renderWall();}
function renderWall(){
  var el=document.getElementById('wall-content');if(!el)return;
  if(!allData.length){el.innerHTML='<div class="no-res">Chargement&#8230;</div>';return;}
  var list=allData.filter(function(m){return m.image_couverture&&((_wallScope==='club')===(m.categorie==='club'));}).sort(_byDate);
  window._wallList=list;
  var G={};list.forEach(function(m){var d=_decOf(m);(G[d]=G[d]||[]).push(m);});
  var bar='<div class="w-bar"><div class="seg"><button class="'+(_wallScope!=='club'?'on':'')+'" onclick="setWallScope(\'france\')">&#127981; France</button><button class="'+(_wallScope==='club'?'on':'')+'" onclick="setWallScope(\'club\')">&#127942; Clubs</button></div>'
    +'<span style="color:var(--gris);font-size:14px">'+list.length+' couvertures</span></div>';
  if(!list.length){el.innerHTML=bar+'<div class="no-res">Aucune couverture scann&#233;e pour l\'instant.<br>Utilise &#171; Outils &#8250; Import scans &#187; pour en ajouter.</div>';return;}
  el.innerHTML=bar+Object.keys(G).map(Number).sort(function(a,b){return a-b;}).map(function(d){
    return'<div class="w-dec">'+(d?d+'s':'Sans date')+' <small>'+G[d].length+' programme'+(G[d].length>1?'s':'')+'</small></div><div class="w-grid">'
      +G[d].map(function(m){return'<button onclick="openModal('+m.id+',window._wallList)" title="'+esc(m.match)+'">'+vigImg(m.image_couverture)+'<span><b>'+esc(m.date)+'</b>'+esc(_wallScope==='club'?m.match:(_adversaire(m)||m.match))+'</span></button>';}).join('')+'</div>';
  }).join('');
}

/* ===== MODE CHASSE ===== */
function openHunt(){var h=document.getElementById('hunt');h.classList.add('open');var q=document.getElementById('hunt-q');q.value='';huntSearch();setTimeout(function(){q.focus();},50);}
function closeHunt(){document.getElementById('hunt').classList.remove('open');}
function _huntKey(s){return nm(String(s||'')).replace(/[^a-z0-9]+/g,' ').trim();}
function huntSearch(){
  var q=_huntKey(document.getElementById('hunt-q').value),out=document.getElementById('hunt-res'),mode=window._huntMode||'all';
  var cnt=document.getElementById('hunt-cnt');if(cnt){var fr=allData.filter(function(m){return m.categorie!=='club';});cnt.textContent=fr.filter(function(m){return m.programme;}).length+' / '+fr.length;}
  var keep=function(m){
    if(mode==='non')return _miss(m);
    if(mode==='cote')return _coteN(m)>0;
    if(mode==='bez')return /b[eé]ziers|asbh/i.test((m.match||'')+' '+(m.lieu||''));
    return true;
  };
  if(!q&&mode==='all'){out.innerHTML='<div class="hunt-help">Tape un adversaire, une ann&#233;e, un stade ou une date.<br>Exemples : <b>galles 1954</b>, <b>87 australie</b>, <b>colombes</b>.<br><br><span style="color:var(--ok);font-weight:600">Je l&#8217;ai</span> &#183; <span style="color:var(--ko);font-weight:600">Manquant</span></div>';return;}
  var toks=q?q.split(' '):[];
  var res=allData.filter(function(m){
    if(!keep(m))return false;
    var y=String(m.year||String(m.date||'').slice(-4));
    var h=' '+_huntKey([m.match,m.date,m.lieu,m.type_match,m.domicile,m.exterieur,y,m.categorie==='club'?'club finale':''].join(' '))+' ';
    return toks.every(function(t){
      if(/^\d{2}$/.test(t))return y.slice(-2)===t;
      return h.indexOf(t)>=0;
    });
  });
  if(mode==='cote')res.sort(function(a,b){return _coteN(b)-_coteN(a);});else res.sort(_byDate);
  window._huntList=res;
  if(!res.length){out.innerHTML='<div class="hunt-help">Aucun match trouv&#233;'+(q?' pour &#171; '+esc(document.getElementById('hunt-q').value)+' &#187;':'')+'.</div>';return;}
  var po=res.filter(function(m){return m.programme;}).length,rc=res.filter(_recu).length,mq=res.length-po-rc;
  out.innerHTML='<div class="hunt-sum"><b>'+res.length+' match'+(res.length>1?'s':'')+'</b> &#183; '+po+' poss&#233;d&#233;'+(po>1?'s':'')+(rc?' &#183; '+rc+' en cours de r&#233;ception':'')+' &#183; '+mq+' manquant'+(mq>1?'s':'')+(res.length>60?' &#183; 60 premiers affich&#233;s':'')+'</div>'
    +res.slice(0,60).map(function(m){
      var st=_recu(m)?{c:'rc',t:'En cours de r&#233;ception'}:m.sans_programme?{c:'sp',t:'Sans programme'}:(m.programme?{c:'ok',t:'Je l&#8217;ai'+(m.quantite>1?' &#215;'+m.quantite:'')}:{c:'ko',t:'Manquant'+(_coteN(m)?' &#183; '+_coteN(m)+' &#8364;':'')});
      return'<button class="hr" onclick="openModal('+m.id+',window._huntList)"><span class="st '+st.c+'">'+st.t+'</span><span class="tx"><b>'+esc(m.match)+'</b><span>'+esc(m.date)+(m.lieu?' &#183; '+esc(m.lieu):'')+(m.categorie==='club'?' &#183; Finale club':'')+'</span></span></button>';}).join('');
}
function huntChip(b){window._huntMode=b.dataset.h;document.querySelectorAll('.hunt-chips button').forEach(function(x){x.classList.toggle('on',x===b);});huntSearch();}
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&document.getElementById('hunt').classList.contains('open')&&document.getElementById('ov').style.display!=='block')closeHunt();},true);

/* Librairies chargées à la demande */
runExport=withLib('xlsx',runExport);
vdFile=withLib('xlsx',vdFile);
vdText=withLib('xlsx',vdText);
vdExport=withLib('xlsx',vdExport);
backupAll=withLib('xlsx',backupAll);
initMap=withLib('leaflet',initMap);

switchTab(4);
// Le chargement démarre dans unlockApp(), une fois la connexion vérifiée
