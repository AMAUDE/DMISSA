'use strict';
/* ====== constantes ====== */
/* Valeurs par défaut ; chaque localité peut les remplacer dans data/<localité>/config.json (rubrique « categories »).
   Ordre des valeurs : code 0, code 1, puis « non renseigné » (code 2). */
const CFG_DEFAUT={
  categories:{
    type:{titre:'Type de plan',valeurs:[{libelle:'Normal',couleur:'#2e9e6b',source:'NORMAL'},{libelle:'Régularisation',couleur:'#f0a030',source:'REGULARISATION'},{libelle:'Non renseigné',couleur:'#9aa5b1'}]},
    direction:{titre:'Direction source',note:"DU : Direction de l'Urbanisme · DTC : Direction de la Topographie et de la Cartographie",valeurs:[{libelle:'DU',couleur:'#1f6fd1',source:'DU'},{libelle:'DTC',couleur:'#8e44ad',source:'DTC'},{libelle:'Non renseigné',couleur:'#9aa5b1'}]},
    conformite:{titre:'Conformité du plan',note:'Selon le champ « classe » de la couche',valeurs:[{libelle:'Non conforme',couleur:'#d9342b',source:'non_conforme'},{libelle:'Conforme',couleur:'#2e9e6b',source:'conforme'},{libelle:'Non renseigné',couleur:'#9aa5b1'}]}
  },
  couches:[]
};
let CFG=CFG_DEFAUT,TYPE_LAB,TYPE_COL,SRC_LAB,SRC_COL,CONF_LAB,CONF_COL;
function appliquerConfig(c){
  const cat={...CFG_DEFAUT.categories};
  for(const k of Object.keys(cat)){
    const u=c&&c.categories&&c.categories[k];if(!u)continue;
    const d=cat[k],vals=d.valeurs.map((v,i)=>({...v,...((u.valeurs||[])[i]||{})}));
    cat[k]={...d,...u,valeurs:vals};
  }
  CFG={categories:cat,couches:Array.isArray(c&&c.couches)?c.couches:[]};
  const lab=k=>cat[k].valeurs.map(v=>v.libelle),col=k=>cat[k].valeurs.map(v=>v.couleur);
  TYPE_LAB=lab('type');TYPE_COL=col('type');SRC_LAB=lab('direction');SRC_COL=col('direction');CONF_LAB=lab('conformite');CONF_COL=col('conformite');
}
appliquerConfig(null);
const COL_A='#1f6fd1', COL_B='#f0a030', RED='#d9342b';
const ZCOL=['#1f6fd1','#f0a030','#8e44ad','#14919b'], ZLET=['A','B','C','D'];
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

/* ====== état ====== */
const S={mode:'overview',q:'',types:new Set([0,1,2]),arr:'all',srcs:new Set([0,1,2]),confs:new Set([0,1,2]),sel:null,zone:null,counts:{}};
let plans=[],byId={},zones=[],map,loaded=false;
let LOC=null,PFX='',DOSSIER='';

/* ====== utilisateur (collaboration) ====== */
function user(){return localStorage.getItem('dmissa_user')||''}
function askUser(){
  const n=prompt('Votre nom (affiché dans vos commentaires) :',user());
  if(n&&n.trim()){localStorage.setItem('dmissa_user',n.trim());}
  return user();
}
function showUser(){}


/* ====== localités ====== */
async function chargerLocalites(forcee){
  const cfg=await fetch('data/localites.json?v='+Date.now()).then(r=>r.json());
  const liste=cfg.localites||[];
  if(!liste.length)throw new Error('Aucune localité dans data/localites.json');
  const demandee=forcee||new URLSearchParams(location.search).get('loc');
  const choisie=liste.find(l=>l.id===demandee)||liste.find(l=>l.id===cfg.defaut)||liste[0];
  return {liste,choisie};
}
function afficherLocalites(liste,choisie){
  document.title='Plans de lotissement · '+choisie.nom;
  const sub=$('#locsub');if(sub)sub.textContent='Plans de Lotissement · '+choisie.nom;
  const sel=$('#loc');if(!sel)return;
  sel.innerHTML=liste.map(l=>`<option value="${esc(l.id)}"${l.id===choisie.id?' selected':''}>${esc(l.nom)}</option>`).join('');
  $('#locsel').hidden=liste.length<2;
  sel.onchange=()=>changerLocalite(sel.value);
}

/* ====== données ====== */
/* Change de localité sans recharger la page : on vide l'état, la carte, puis on relance le chargement. */
function changerLocalite(id){
  try{const u=new URL(location.href);u.searchParams.set('loc',id);history.replaceState(null,'',u.toString())}catch{}
  if(map){map.remove();map=null}
  loaded=false;plans=[];byId={};zones=[];cmtTarget=null;
  for(const k of Object.keys(COUCHES_VIS))delete COUCHES_VIS[k];
  Object.assign(S,{mode:'overview',q:'',types:new Set([0,1,2]),arr:'all',srcs:new Set([0,1,2]),confs:new Set([0,1,2]),sel:null,zone:null});
  $('#side').innerHTML='';$('#legend').innerHTML='';$('#couches').hidden=true;$('#couches').innerHTML='';hint('');
  const ld=$('#loader');ld.textContent='Chargement de '+(id||'')+'…';ld.style.display='';
  boot(id);
}
async function boot(forcee){
  let liste;
  try{({liste,choisie:LOC}=await chargerLocalites(forcee));}
  catch(e){$('#loader').textContent='Impossible de charger la liste des localités.';console.error(e);return}
  PFX=LOC.commentaires_sans_prefixe?'':LOC.id+'/';
  afficherLocalites(liste,LOC);
  const D='data/'+encodeURIComponent(LOC.dossier||LOC.id)+'/', v='?v='+Date.now();
  let p,z,l,c;
  try{[p,z,l,c]=await Promise.all([fetch(D+'plans.json'+v).then(r=>r.json()),fetch(D+'zones.geojson'+v).then(r=>r.json()),fetch(D+'lots.geojson'+v).then(r=>r.json()),fetch(D+'config.json'+v).then(r=>r.ok?r.json():null).catch(()=>null)]);}
  catch(e){$('#loader').textContent='Données introuvables pour '+LOC.nom+'.';console.error(e);return}
  appliquerConfig(c);DOSSIER=D;
  const code=(k,v)=>{const n=norm(v).trim(),i=CFG.categories[k].valeurs.slice(0,2).findIndex(x=>x.source!=null&&norm(x.source).trim()===n);return i<0?2:i};
  plans=p.map(x=>({...x,t:code('type',x.type),s:code('direction',x.source),a:x.arrete?1:0,cf:code('conformite',x.conformite),k:norm(x.nom+' '+(x.barcode||''))}));
  plans.forEach(x=>byId[x.id]=x);
  zones=z.features.filter(f=>f.geometry).map(f=>({id:f.properties.id,plans:f.properties.plans||[],conflit:!!f.properties.conflit,bbox:bboxOf(f.geometry)}));
  initMap(l,z);
}
function bboxOf(g){let a=[1e9,1e9,-1e9,-1e9];const w=c=>{if(typeof c[0]==='number'){a=[Math.min(a[0],c[0]),Math.min(a[1],c[1]),Math.max(a[2],c[0]),Math.max(a[3],c[1])]}else c.forEach(w)};w(g.coordinates);return a}
function allBbox(list){return list.reduce((a,p)=>[Math.min(a[0],p.bbox[0]),Math.min(a[1],p.bbox[1]),Math.max(a[2],p.bbox[2]),Math.max(a[3],p.bbox[3])],[1e9,1e9,-1e9,-1e9])}

/* ====== carte ====== */
/* Sources d'imagerie (tuiles raster). Chaque fond de carte empile une ou plusieurs couches. */
const ESRI='https://server.arcgisonline.com/ArcGIS/rest/services/';
const TUILES={
  esri_gris:{tiles:[ESRI+'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],maxzoom:16,attr:'Esri, HERE, Garmin, © OpenStreetMap'},
  esri_rues:{tiles:[ESRI+'World_Street_Map/MapServer/tile/{z}/{y}/{x}'],maxzoom:19,attr:'Esri, HERE, Garmin, © OpenStreetMap'},
  osm:{tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],maxzoom:19,attr:'© contributeurs OpenStreetMap'},
  esri_sat:{tiles:[ESRI+'World_Imagery/MapServer/tile/{z}/{y}/{x}'],maxzoom:19,attr:'Esri, Maxar, Earthstar Geographics'},
  esri_ref:{tiles:[ESRI+'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],maxzoom:19,attr:'Esri'},
  esri_routes:{tiles:[ESRI+'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],maxzoom:19,attr:'Esri'}
};
const FONDS=[
  {id:'plan',nom:'Plan clair',groupe:'Plans',couches:['esri_gris']},
  {id:'rues',nom:'Rues',groupe:'Plans',couches:['esri_rues']},
  {id:'osm',nom:'OpenStreetMap',groupe:'Plans',couches:['osm']},
  {id:'sat',nom:'Satellite',groupe:'Imagerie',couches:['esri_sat']},
  {id:'hyb',nom:'Hybride',groupe:'Imagerie',couches:['esri_sat','esri_routes','esri_ref']}
];
let FOND='plan',OPAC=0.6;
function initMap(lots,zonesGJ){
  const b=allBbox(plans);
  map=new maplibregl.Map({container:'map',bounds:[[b[0],b[1]],[b[2],b[3]]],fitBoundsOptions:{padding:40},
    style:{version:8,glyphs:'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',sources:{
      ...Object.fromEntries(Object.entries(TUILES).map(([k,t])=>[k,{type:'raster',tiles:t.tiles,tileSize:256,maxzoom:t.maxzoom,attribution:t.attr}]))},
      layers:Object.keys(TUILES).map(k=>({id:k,type:'raster',source:k,layout:{visibility:couchesFond().includes(k)?'visible':'none'}}))}});
  map.addControl(new maplibregl.NavigationControl({showCompass:false,visualizePitch:false}),'top-right');
  map.addControl(new CtrlVueEnsemble(),'top-right');
  try{map.addControl(new maplibregl.FullscreenControl({container:$('#mapwrap')}),'top-right')}catch{}
  map.addControl(new maplibregl.ScaleControl({unit:'metric'}),'bottom-right');
  map.once('style.load',()=>{
    map.addSource('lots',{type:'geojson',data:lots,tolerance:0.4,buffer:16});
    map.addSource('zones',{type:'geojson',data:zonesGJ});
    map.addSource('labels',{type:'geojson',data:{type:'FeatureCollection',features:plans.map(p=>({type:'Feature',properties:{p:p.id,nom:p.nom},geometry:{type:'Point',coordinates:[(p.bbox[0]+p.bbox[2])/2,(p.bbox[1]+p.bbox[3])/2]}}))}});
    map.addLayer({id:'lots-fill',type:'fill',source:'lots',paint:{'fill-color':'#999','fill-opacity':OPAC}});
    map.addLayer({id:'lots-line',type:'line',source:'lots',minzoom:14.5,paint:{'line-color':'#ffffff','line-width':0.6,'line-opacity':0.9}});
    map.addLayer({id:'chev-lots',type:'fill',source:'lots',minzoom:14,layout:{visibility:'none'},paint:{'fill-color':RED,'fill-opacity':0.75}});
    map.addLayer({id:'chev-lots-line',type:'line',source:'lots',minzoom:14,layout:{visibility:'none'},paint:{'line-color':'#fff','line-width':0.7}});
    map.addLayer({id:'zones-fill',type:'fill',source:'zones',layout:{visibility:'none'},paint:{'fill-color':RED,'fill-opacity':0.28}});
    map.addLayer({id:'zones-line',type:'line',source:'zones',layout:{visibility:'none'},paint:{'line-color':RED,'line-width':2,'line-dasharray':[2,1.5]}});
    map.addLayer({id:'zone-sel',type:'line',source:'zones',layout:{visibility:'none'},filter:['==',['get','id'],-1],paint:{'line-color':'#111','line-width':3}});
    map.addLayer({id:'labels',type:'symbol',source:'labels',minzoom:11.5,layout:{'text-field':['get','nom'],'text-font':['Open Sans Semibold'],'text-size':12,'text-max-width':9,'text-padding':4},paint:{'text-color':'#0f2a43','text-halo-color':'#fff','text-halo-width':1.6}});
    ajouterCouches();
    map.on('click','lots-fill',onLotClick);map.on('click','chev-lots',onLotClick);
    map.on('click','zones-fill',e=>{const f=e.features[0];if(S.mode==='chev')selectZone(f.properties.id)});
    ['lots-fill','chev-lots','zones-fill'].forEach(l=>{map.on('mouseenter',l,()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave',l,()=>map.getCanvas().style.cursor='')});
    map.on('zoomend',zoomHint);
    loaded=true;$('#loader').style.display='none';setMode('overview');pollCounts();
  });
}
function onLotClick(e){
  const f=e.features[0],p=byId[f.properties.p];if(!p)return;
  const lot=[f.properties.i?'Îlot '+esc(f.properties.i):'',f.properties.l?'Lot '+esc(f.properties.l):'',f.properties.u?esc(f.properties.u):''].filter(Boolean).join(' · ');
  const btn=S.mode==='chev'?'':`<button class="lnk" onclick="selectPlan(${p.id})">Isoler ce lotissement →</button>`;
  infobulle(e.lngLat,esc(p.nom),`<div>${lot||'<span class="k">Entité sans numéro</span>'}</div><div style="margin-top:6px">${planTags(p)}</div>${btn}`);
}
function couchesFond(){return (FONDS.find(f=>f.id===FOND)||FONDS[0]).couches}
function construireFonds(){
  const grp=[...new Set(FONDS.map(f=>f.groupe))];
  $('#basemap').innerHTML=grp.map(g=>`<div class="fg">${esc(g)}</div>`+FONDS.filter(f=>f.groupe===g).map(f=>`<button type="button" role="radio" data-b="${f.id}" aria-checked="${f.id===FOND}" class="${f.id===FOND?'on':''}"><span class="sw sw-${f.id}"></span>${esc(f.nom)}</button>`).join('')).join('');
}
construireFonds();
function appliquerFond(){
  document.querySelectorAll('#basemap button').forEach(x=>{const on=x.dataset.b===FOND;x.classList.toggle('on',on);x.setAttribute('aria-checked',on)});
  if(!map)return;const on=couchesFond();
  Object.keys(TUILES).forEach(k=>map.setLayoutProperty(k,'visibility',on.includes(k)?'visible':'none'));
}
$('#basemap').onclick=e=>{const b=e.target.closest('button');if(!b)return;FOND=b.dataset.b;appliquerFond()};
$('#basemap').onkeydown=e=>{if(!/Arrow(Left|Right|Up|Down)/.test(e.key))return;const bs=[...document.querySelectorAll('#basemap button')],i=bs.findIndex(x=>x.dataset.b===FOND);
  const n=bs[(i+(/Right|Down/.test(e.key)?1:bs.length-1))%bs.length];FOND=n.dataset.b;appliquerFond();n.focus();e.preventDefault()};
$('#op').oninput=e=>{OPAC=e.target.value/100;$('#opv').textContent=e.target.value+' %';if(map&&map.getLayer('lots-fill'))map.setPaintProperty('lots-fill','fill-opacity',OPAC)};
/* panneaux repliables (Carte, Légende) */
const REPLIE={mapctl:innerWidth<800,legend:innerWidth<800};
function bindReplier(el){const b=el.querySelector('.ph');if(!b)return;el.classList.toggle('ferme',REPLIE[el.id]);b.setAttribute('aria-expanded',!REPLIE[el.id]);
  b.onclick=()=>{REPLIE[el.id]=!REPLIE[el.id];el.classList.toggle('ferme',REPLIE[el.id]);b.setAttribute('aria-expanded',!REPLIE[el.id])}}
bindReplier($('#mapctl'));
/* bouton « vue d'ensemble » : recadre sur toute la localité */
class CtrlVueEnsemble{
  onAdd(m){this._m=m;const d=document.createElement('div');d.className='maplibregl-ctrl maplibregl-ctrl-group ctrl-home';
    d.innerHTML='<button type="button" title="Vue d\'ensemble de la localité" aria-label="Vue d\'ensemble de la localité"><svg class="ico" viewBox="0 0 24 24"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg></button>';
    d.querySelector('button').onclick=()=>{const b=allBbox(plans);m.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:60,duration:700})};this._c=d;return d}
  onRemove(){this._c.remove()}
}
/* info-bulle de la carte */
function infobulle(lngLat,titre,corps){
  return new maplibregl.Popup({closeButton:true,maxWidth:'300px',offset:6}).setLngLat(lngLat).setHTML(`<div class="pp"><div class="pt">${titre}</div><div class="pc">${corps}</div></div>`).addTo(map);
}

/* ====== couches supplémentaires (rubrique « couches » de config.json) ====== */
const COUCHES_VIS={};
function couchesDef(){return CFG.couches.filter(c=>c&&c.id&&c.fichier)}
function ajouterCouches(){
  const defs=couchesDef();
  defs.forEach(c=>{
    const id='x-'+c.id,col=c.couleur||'#14919b',vis=c.visible!==false;COUCHES_VIS[c.id]=vis;
    const lay=vis?'visible':'none';
    map.addSource(id,{type:'geojson',data:DOSSIER+encodeURIComponent(c.fichier)+'?v='+Date.now()});
    const t=c.type||'polygone',ids=[];
    if(t==='point'){map.addLayer({id:id+'-pt',type:'circle',source:id,layout:{visibility:lay},paint:{'circle-color':col,'circle-radius':c.taille||5,'circle-stroke-color':'#fff','circle-stroke-width':1}},'labels');ids.push(id+'-pt')}
    else if(t==='ligne'){map.addLayer({id:id+'-ln',type:'line',source:id,layout:{visibility:lay},paint:{'line-color':col,'line-width':c.epaisseur||2}},'labels');ids.push(id+'-ln')}
    else{map.addLayer({id:id+'-fl',type:'fill',source:id,layout:{visibility:lay},paint:{'fill-color':col,'fill-opacity':c.opacite??0.25}},'labels');
         map.addLayer({id:id+'-ln',type:'line',source:id,layout:{visibility:lay},paint:{'line-color':col,'line-width':c.epaisseur||1.5}},'labels');ids.push(id+'-fl',id+'-ln')}
    if(c.champ_etiquette){map.addLayer({id:id+'-lb',type:'symbol',source:id,minzoom:c.zoom_etiquette||13,layout:{visibility:lay,'text-field':['to-string',['get',c.champ_etiquette]],'text-font':['Open Sans Semibold'],'text-size':11},paint:{'text-color':col,'text-halo-color':'#fff','text-halo-width':1.4}});ids.push(id+'-lb')}
    c._ids=ids;
    const clic=ids.find(x=>!x.endsWith('-lb'));
    map.on('click',clic,e=>{const f=e.features[0],pr=f.properties||{};
      const champs=(c.champs_info&&c.champs_info.length?c.champs_info:Object.keys(pr).slice(0,8));
      const lignes=champs.filter(k=>pr[k]!=null&&pr[k]!=='').map(k=>`<div><span class="k">${esc(k)}</span> : ${esc(pr[k])}</div>`).join('');
      infobulle(e.lngLat,esc(c.nom||c.id),lignes||'<span class="k">Aucune information</span>')});
    map.on('mouseenter',clic,()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave',clic,()=>map.getCanvas().style.cursor='');
  });
  const box=$('#couches');if(!box)return;
  box.hidden=!defs.length;
  box.innerHTML='<div class="lbl">Couches</div>'+defs.map(c=>`<label><input type="checkbox" data-c="${esc(c.id)}"${COUCHES_VIS[c.id]?' checked':''}><i style="background:${esc(c.couleur||'#14919b')}"></i>${esc(c.nom||c.id)}</label>`).join('');
  box.onchange=e=>{const id=e.target.dataset.c,c=defs.find(x=>x.id===id);if(!c)return;COUCHES_VIS[id]=e.target.checked;
    c._ids.forEach(l=>map.setLayoutProperty(l,'visibility',e.target.checked?'visible':'none'));legend()};
}
function legendeCouches(){
  const on=couchesDef().filter(c=>COUCHES_VIS[c.id]);if(!on.length)return '';
  return '<b>Couches</b>'+on.map(c=>`<div><i style="background:${esc(c.couleur||'#14919b')}"></i>${esc(c.nom||c.id)}</div>`).join('');
}

/* ====== filtrage ====== */
function matches(p,ignoreQ){
  if(!ignoreQ&&S.q&&!p.k.includes(norm(S.q)))return false;
  if(S.mode==='direction')return S.srcs.has(p.s);
  if(S.mode==='conf')return S.confs.has(p.cf);
  if(!S.types.has(p.t))return false;
  if(S.arr==='avec'&&!p.a)return false;
  if(S.arr==='sans'&&p.a)return false;
  return true;
}
function visibleIds(){
  if(S.sel)return [S.sel];
  return plans.filter(p=>matches(p,true)&&(!S.q||matches(p))).map(p=>p.id);
}
function applyMap(){
  if(!loaded)return;
  const ids=visibleIds();
  const flt=ids.length?['in',['get','p'],['literal',ids]]:['==',1,0];
  const dir=S.mode==='direction',cnf=S.mode==='conf';
  map.setFilter('lots-fill',flt);map.setFilter('labels',flt);
  map.setPaintProperty('lots-fill','fill-color',cnf?['match',['get','c'],1,CONF_COL[1],0,CONF_COL[0],CONF_COL[2]]:dir?['match',['get','s'],0,SRC_COL[0],1,SRC_COL[1],SRC_COL[2]]:['match',['get','t'],0,TYPE_COL[0],1,TYPE_COL[1],TYPE_COL[2]]);
  const chev=S.mode==='chev';
  const vis=(l,v)=>map.setLayoutProperty(l,'visibility',v?'visible':'none');
  vis('lots-fill',!chev);vis('lots-line',!chev);vis('chev-lots',chev);vis('chev-lots-line',chev);vis('zones-fill',chev);vis('zones-line',chev);vis('zone-sel',chev);
  if(chev){
    if(S.zone){
      const z=zones.find(x=>x.id===S.zone),tag='|'+S.zone+'|',inz=['in',tag,['coalesce',['get','z'],'']];
      const zp=z.plans.length?z.plans:[-1];
      map.setFilter('chev-lots',['in',['get','p'],['literal',zp]]);map.setFilter('chev-lots-line',['in',['get','p'],['literal',zp]]);
      map.setPaintProperty('chev-lots','fill-color',['match',['get','p'],...z.plans.flatMap((id,i)=>[id,ZCOL[i]]),'#999']);
      map.setPaintProperty('chev-lots','fill-opacity',['case',inz,0.85,0.15]);
      map.setFilter('zone-sel',['==',['get','id'],S.zone]);
      map.setFilter('zones-fill',['!=',['get','id'],S.zone]);map.setFilter('zones-line',['!=',['get','id'],S.zone]);
      map.setFilter('labels',['in',['get','p'],['literal',zp]]);
    }else{
      map.setFilter('chev-lots',['has','z']);map.setFilter('chev-lots-line',['has','z']);
      map.setPaintProperty('chev-lots','fill-color',RED);map.setPaintProperty('chev-lots','fill-opacity',0.75);
      map.setFilter('zone-sel',['==',['get','id'],-1]);map.setFilter('zones-fill',null);map.setFilter('zones-line',null);
      map.setFilter('labels',['in',['get','p'],['literal',[...new Set(zones.flatMap(z=>z.plans)),-1]]]);
    }
  }
  legend();
}
function legend(){
  const row=(c,t)=>`<div><i style="background:${c}"></i>${t}</div>`;let h='';
  if(S.mode==='overview')h='<b>'+esc(CFG.categories.type.titre)+'</b>'+TYPE_LAB.map((t,i)=>row(TYPE_COL[i],t)).join('');
  else if(S.mode==='conf')h='<b>'+esc(CFG.categories.conformite.titre)+'</b>'+[1,0,2].filter(i=>i<2||plans.some(p=>p.cf===2)).map(i=>row(CONF_COL[i],CONF_LAB[i])).join('')+(CFG.categories.conformite.note?'<div class="note">'+esc(CFG.categories.conformite.note)+'</div>':'');
  else if(S.mode==='direction')h='<b>'+esc(CFG.categories.direction.titre)+'</b>'+SRC_LAB.map((t,i)=>row(SRC_COL[i],t)).join('');
  else h='<b>Chevauchement</b>'+row(RED,'Zone de chevauchement')+(S.zone?ZCOL.map((c,i)=>row(c,'Lotissement '+ZLET[i])).join('')+'<div class="note">Zoomez pour voir les lots</div>':'<div class="note">Zoomez pour voir les lots en conflit</div>');
    const lg=$('#legend');
  lg.innerHTML=`<button class="ph" aria-expanded="true"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>Légende<svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="pb">${h}${legendeCouches()}</div>`;
  bindReplier(lg);
}
function hint(t){const h=$('#hint');if(!t){h.style.display='none';return}h.textContent=t;h.style.display='block'}

/* ====== navigation ====== */
function setMode(m){
  S.mode=m;S.sel=null;S.zone=null;
  document.querySelectorAll('.maplibregl-popup').forEach(x=>x.remove());
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.mode===m));
  hint('');renderSide();applyMap();
  if(map)map.fitBounds([[allBbox(plans)[0],allBbox(plans)[1]],[allBbox(plans)[2],allBbox(plans)[3]]],{padding:40});
}
$('#tabs').onclick=e=>{const b=e.target.closest('button');if(b)setMode(b.dataset.mode)};
function selectPlan(id){
  S.sel=id;const p=byId[id];renderSide();applyMap();
  map.fitBounds([[p.bbox[0],p.bbox[1]],[p.bbox[2],p.bbox[3]]],{padding:70,maxZoom:18.5,duration:900});
  hint('Lotissement isolé : '+p.nom);
}
function clearSel(){S.sel=null;S.q='';renderSide();applyMap();hint('');const b=allBbox(plans);map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:40})}
function selectZone(id){
  S.zone=id;const z=zones.find(x=>x.id===id);renderSide();applyMap();
  map.fitBounds([[z.bbox[0],z.bbox[1]],[z.bbox[2],z.bbox[3]]],{padding:90,maxZoom:17.5,duration:900});
  hint(map.getZoom()<14?'Zoomez pour voir les lots qui se chevauchent':'');
}
function zoomHint(){if(S.mode==='chev'&&S.zone)hint(map.getZoom()<14?'Zoomez pour voir les lots qui se chevauchent':'')}
function clearZone(){S.zone=null;renderSide();applyMap();hint('');const b=allBbox(plans);map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:40})}
window.selectPlan=selectPlan;

/* ====== panneau latéral ====== */
/* texte sombre sur les couleurs claires (contraste WCAG) */
function encre(c){const m=/^#?([0-9a-f]{6})$/i.exec(String(c||''));if(!m)return '#fff';const n=parseInt(m[1],16),f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};
  const L=.2126*f(n>>16&255)+.7152*f(n>>8&255)+.0722*f(n&255);return L>.3?'#0f2a43':'#fff'}
const tag=(t,c)=>`<span class="tag" style="background:${c};color:${encre(c)}">${esc(t)}</span>`;
const confTag=p=>tag(CONF_LAB[p.cf],CONF_COL[p.cf]);
const planTags=p=>(S.mode==='conf'?confTag(p):'')+tag(TYPE_LAB[p.t],TYPE_COL[p.t])+tag(SRC_LAB[p.s],SRC_COL[p.s])+(p.a?tag('Arrêté','#0f2a43'):'<span class="tag out">Sans arrêté</span>');
function renderSide(){
  const el=$('#side'),st=el.scrollTop,ae=document.activeElement;
  let sel=null;if(ae&&el.contains(ae)&&ae.tagName==='BUTTON'&&ae.parentElement&&ae.parentElement.id){const d=Object.entries(ae.dataset)[0];if(d)sel=`#${ae.parentElement.id} [data-${d[0]}="${d[1]}"]`}
  queueMicrotask(()=>{el.scrollTop=st;if(sel){const n=el.querySelector(sel);if(n)n.focus()}});
  if(S.mode==='overview')el.innerHTML=overviewHTML();
  else if(S.mode==='direction')el.innerHTML=directionHTML();
  else if(S.mode==='conf')el.innerHTML=confHTML();
  else el.innerHTML=chevHTML();
  bindSide();refreshList();if(S.sel)loadComments(PFX+'plan:'+S.sel);if(S.zone)loadComments(PFX+'zone:'+S.zone);
}
function counts(f){const c=[0,0,0];plans.filter(f).forEach(p=>c[0]++);return c[0]}
function filtresActifs(){return S.mode==='direction'?S.srcs.size<3:S.mode==='conf'?S.confs.size<3:(S.types.size<3||S.arr!=='all')}
const resetBtn=()=>filtresActifs()?'<button class="lnk" id="reset">↺ Réinitialiser</button>':'';
function overviewHTML(){
  const nT=[0,1,2].map(i=>plans.filter(p=>p.t===i).length), nA=plans.filter(p=>p.a).length;
  return `
  <div class="sec"><div class="kpis"><div class="kpi"><b>${plans.length}</b><span>lotissements</span></div><div class="kpi"><b>${nA}</b><span>avec n° d'arrêté</span></div><div class="kpi"><b>${plans.length-nA}</b><span>sans n° d'arrêté</span></div></div></div>
  <div class="sec"><h3>Rechercher un lotissement</h3><input type="search" id="q" placeholder="Nom du lotissement ou code-barre…" value="${esc(S.q)}" autocomplete="off"></div>
  <div class="sec"><div class="sech"><h3>${esc(CFG.categories.type.titre)}</h3>${resetBtn()}</div><div class="chips" id="fTypes">${[0,1,2].map(i=>`<button class="chip ${S.types.has(i)?'on':''}" aria-pressed="${S.types.has(i)}" data-t="${i}"><i style="background:${TYPE_COL[i]}"></i>${TYPE_LAB[i]} <b>${nT[i]}</b></button>`).join('')}</div></div>
  <div class="sec"><h3>Numéro d'arrêté</h3><div class="chips" id="fArr">${[['all','Tous'],['avec','Avec n° d\'arrêté'],['sans','Sans n° d\'arrêté']].map(([k,t])=>`<button class="chip ${S.arr===k?'on':''}" aria-pressed="${S.arr===k}" data-a="${k}">${t}</button>`).join('')}</div></div>
  ${S.sel?detailHTML():''}
  <div class="sec"><h3 id="lh">Lotissements</h3><div class="list" id="list"></div></div>`;
}
function directionHTML(){
  const n=[0,1,2].map(i=>plans.filter(p=>p.s===i).length);
  const tot=plans.length;
  const tbl=[0,1,2].map(i=>`<tr><td><i class="dot" style="background:${SRC_COL[i]};display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px"></i>${SRC_LAB[i]}</td>${[0,1,2].map(t=>`<td>${plans.filter(p=>p.s===i&&p.t===t).length}</td>`).join('')}<td><b>${n[i]}</b></td></tr>`).join('');
  return `
  <div class="sec"><h3>${esc(CFG.categories.direction.titre)}</h3>
    <div class="kpis">${[0,1,2].map(i=>`<div class="kpi"><b style="color:${SRC_COL[i]}">${n[i]}</b><span>${SRC_LAB[i]}</span></div>`).join('')}</div>
    <div class="bar">${[0,1,2].map(i=>`<div style="width:${n[i]/tot*100}%;background:${SRC_COL[i]}"></div>`).join('')}</div>
    ${CFG.categories.direction.note?`<div style="font-size:12px;color:var(--mut)">${esc(CFG.categories.direction.note)}</div>`:''}</div>
  <div class="sec"><div class="sech"><h3>Filtrer par direction</h3>${resetBtn()}</div><div class="chips" id="fSrc">${[0,1,2].map(i=>`<button class="chip ${S.srcs.has(i)?'on':''}" aria-pressed="${S.srcs.has(i)}" data-s="${i}"><i style="background:${SRC_COL[i]}"></i>${SRC_LAB[i]} <b>${n[i]}</b></button>`).join('')}</div></div>
  <div class="sec"><h3>${esc(CFG.categories.direction.titre)} × ${esc(CFG.categories.type.titre)}</h3><table><tr><th></th>${TYPE_LAB.map(t=>`<th>${esc(t)}</th>`).join('')}<th>Total</th></tr>${tbl}</table></div>
  <div class="sec"><h3>Rechercher</h3><input type="search" id="q" placeholder="Nom du lotissement…" value="${esc(S.q)}" autocomplete="off"></div>
  ${S.sel?detailHTML():''}
  <div class="sec"><h3 id="lh">Lotissements</h3><div class="list" id="list"></div></div>`;
}
function confHTML(){
  const n=[0,1,2].map(i=>plans.filter(p=>p.cf===i).length),tot=plans.length,pct=v=>Math.round(v/tot*100);
  const showNR=n[2]>0, idx=showNR?[1,0,2]:[1,0];
  const row=(lab,f)=>`<tr><td>${lab}</td>${idx.map(i=>`<td>${plans.filter(p=>f(p)&&p.cf===i).length}</td>`).join('')}<td><b>${plans.filter(f).length}</b></td></tr>`;
  const head=`<tr><th></th>${idx.map(i=>`<th>${esc(CONF_LAB[i])}</th>`).join('')}<th>Total</th></tr>`;
  return `
  <div class="sec"><h3>${esc(CFG.categories.conformite.titre)}</h3>
    <div class="kpis"><div class="kpi"><b>${tot}</b><span>lotissements</span></div><div class="kpi"><b style="color:${CONF_COL[1]}">${n[1]}</b><span>${esc(CONF_LAB[1])}</span></div><div class="kpi"><b style="color:${CONF_COL[0]}">${n[0]}</b><span>${esc(CONF_LAB[0])}</span></div></div>
    <div class="bar">${idx.map(i=>`<div style="width:${n[i]/tot*100}%;background:${CONF_COL[i]}"></div>`).join('')}</div>
    <div style="font-size:12px;color:var(--mut)">${esc(CONF_LAB[1])} : ${pct(n[1])} % · ${esc(CONF_LAB[0])} : ${pct(n[0])} %.${CFG.categories.conformite.note?' '+esc(CFG.categories.conformite.note)+'.':''}</div></div>
  <div class="sec"><div class="sech"><h3>Filtrer par conformité</h3>${resetBtn()}</div><div class="chips" id="fConf">${idx.map(i=>`<button class="chip ${S.confs.has(i)?'on':''}" aria-pressed="${S.confs.has(i)}" data-c="${i}"><i style="background:${CONF_COL[i]}"></i>${CONF_LAB[i]} <b>${n[i]}</b></button>`).join('')}</div></div>
  <div class="sec"><h3>${esc(CFG.categories.conformite.titre)} × ${esc(CFG.categories.direction.titre)}</h3><table>${head}${[0,1,2].map(s=>row(SRC_LAB[s],p=>p.s===s)).join('')}</table></div>
  <div class="sec"><h3>${esc(CFG.categories.conformite.titre)} × ${esc(CFG.categories.type.titre)}</h3><table>${head}${[0,1,2].map(s=>row(TYPE_LAB[s],p=>p.t===s)).join('')}</table></div>
  <div class="sec"><h3>Rechercher</h3><input type="search" id="q" placeholder="Nom du lotissement…" value="${esc(S.q)}" autocomplete="off"></div>
  ${S.sel?detailHTML():''}
  <div class="sec"><h3 id="lh">Lotissements</h3><div class="list" id="list"></div></div>`;
}
function chevPairs(){
  const m={};zones.forEach(z=>{if(z.plans.length<2)return;const a=byId[z.plans[0]],b=byId[z.plans[1]];const k=[SRC_LAB[a.s],SRC_LAB[b.s]].sort().join(' ↔ ');m[k]=(m[k]||0)+1});return Object.entries(m).sort((x,y)=>y[1]-x[1]);
}
const zoneName=z=>z.plans.length?z.plans.slice(0,2).map(i=>byId[i].nom).join(' ↔ ')+(z.plans.length>2?' (+'+(z.plans.length-2)+')':''):'Zone n° '+z.id;
function chevHTML(){
  const ids=new Set(zones.flatMap(z=>z.plans));
  const cnt={};zones.forEach(z=>z.plans.forEach(i=>cnt[i]=(cnt[i]||0)+1));
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,6);
  if(S.zone){
    const z=zones.find(x=>x.id===S.zone);
    const box=(p,c,l)=>`<div class="card2"><div style="display:flex;align-items:center;gap:8px"><span class="pill" style="background:${c}">${l}</span><h2 style="margin:0">${esc(p.nom)}</h2></div>
      <div class="kv" style="margin-top:8px"><span>Code-barre</span><b>${esc(p.barcode||'—')}</b><span>Direction</span><b>${esc(SRC_LAB[p.s])}</b><span>Type</span><b>${esc(TYPE_LAB[p.t])}</b><span>N° d'arrêté</span><b>${p.arrete?esc(p.arrete):'—'}</b><span>Autres zones</span><b>${(cnt[p.id]||1)-1}</b></div>
      <div style="margin-top:8px"><button class="btn sec2" onclick="goPlan(${p.id})">Voir ce lotissement</button></div></div>`;
    return `<div class="sec"><button class="btn sec2" onclick="clearZone()">← Toutes les zones</button></div>
      <div class="sec"><h3>Zone de chevauchement n° ${z.id}</h3>${z.plans.length?z.plans.map((id,i)=>box(byId[id],ZCOL[i],ZLET[i])).join(''):'<div class="empty">Aucun lotissement de l’assemblage dans cette zone.</div>'}
      <div style="font-size:12.5px;color:var(--mut)">${z.conflit?'Les lots en couleur sont ceux qui se superposent ; les autres lots des lotissements concernés apparaissent en transparence.':'Zone identifiée : aucun lot ne se superpose dans l’assemblage actuel ; les lots des lotissements concernés sont affichés en transparence.'}</div></div>
      <div class="sec"><h3>Discussion sur cette zone</h3><div id="cmt"></div></div>`;
  }
  return `<div class="sec"><div class="kpis" style="grid-template-columns:repeat(2,1fr)"><div class="kpi"><b>${zones.length}</b><span>zones</span></div><div class="kpi"><b>${ids.size}</b><span>lotissements concernés</span></div></div></div>
  <div class="sec"><h3>Zones de chevauchement</h3><div class="list" id="list"></div></div>`;
}
window.goPlan=id=>{S.mode='overview';S.confs=new Set([0,1,2]);document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.mode==='overview'));S.zone=null;S.types=new Set([0,1,2]);S.arr='all';selectPlan(id)};
function detailHTML(){
  const p=byId[S.sel];
  const arr=p.arrete?p.arrete.split(/\s*;\s*/).map(a=>`<div>${esc(a)}</div>`).join(''):`<span style="color:var(--mut)">${p.appr?esc(p.appr):'Non renseigné'}</span>`;
  return `<div class="card2"><h2>${esc(p.nom)}</h2><div style="margin-bottom:8px" class="m">${planTags(p)}</div>
  <div class="kv"><span>Code-barre</span><b>${esc(p.barcode||'—')}</b><span>Type</span><b>${TYPE_LAB[p.t]}</b><span>Conformité</span><b style="color:${CONF_COL[p.cf]}">${CONF_LAB[p.cf]}</b><span>Direction</span><b>${SRC_LAB[p.s]}</b><span>N° d'arrêté</span><div>${arr}</div></div>
  <div style="margin-top:10px"><button class="btn sec2" onclick="clearSel()">✕ Afficher tous les lotissements</button></div></div>
  <div class="sec"><h3>Commentaires</h3><div id="cmt"></div></div>`;
}
function bindSide(){
  const q=$('#q');if(q){q.oninput=()=>{S.q=q.value;if(S.sel){S.sel=null;renderSide();$('#q').focus();$('#q').setSelectionRange(S.q.length,S.q.length);}refreshList();applyMap()};
    q.onkeydown=e=>{if(e.key==='Enter'){const r=plans.filter(p=>matches(p));if(r.length>=1)selectPlan(r[0].id)}}}
  const rs=$('#reset');if(rs)rs.onclick=()=>{S.types=new Set([0,1,2]);S.arr='all';S.srcs=new Set([0,1,2]);S.confs=new Set([0,1,2]);renderSide();applyMap()};
  const ft=$('#fTypes');if(ft)ft.onclick=e=>{const b=e.target.closest('button');if(!b)return;const t=+b.dataset.t;S.types.has(t)?S.types.delete(t):S.types.add(t);renderSide();applyMap()};
  const fa=$('#fArr');if(fa)fa.onclick=e=>{const b=e.target.closest('button');if(!b)return;S.arr=b.dataset.a;renderSide();applyMap()};
  const fc=$('#fConf');if(fc)fc.onclick=e=>{const b=e.target.closest('button');if(!b)return;const t=+b.dataset.c;S.confs.has(t)?S.confs.delete(t):S.confs.add(t);renderSide();applyMap()};
  const fs=$('#fSrc');if(fs)fs.onclick=e=>{const b=e.target.closest('button');if(!b)return;const t=+b.dataset.s;S.srcs.has(t)?S.srcs.delete(t):S.srcs.add(t);renderSide();applyMap()};
}
function refreshList(){
  const el=$('#list');if(!el)return;
  if(S.mode==='chev'){
    el.innerHTML=zones.map(z=>{const n=S.counts[PFX+'zone:'+z.id];return `<div class="item" data-z="${z.id}"><div class="n">${esc(zoneName(z))}${n?`<span class="badge">💬${n}</span>`:''}</div><div class="m">${z.plans.slice(0,3).map(i=>tag(SRC_LAB[byId[i].s],SRC_COL[byId[i].s])).join('')}<span class="tag out">Zone ${z.id}</span>${z.conflit?tag('Lots superposés',RED):''}</div></div>`}).join('');
    el.onclick=e=>{const i=e.target.closest('.item');if(i)selectZone(+i.dataset.z)};return;
  }
  const r=plans.filter(p=>matches(p));
  const lh=$('#lh');if(lh)lh.textContent=r.length+' lotissement'+(r.length>1?'s':'')+(S.q?' trouvé'+(r.length>1?'s':''):'');
  el.innerHTML=r.length?r.map(p=>{const n=S.counts[PFX+'plan:'+p.id];return `<div class="item ${S.sel===p.id?'sel':''}" data-p="${p.id}"><div class="n">${esc(p.nom)}${n?`<span class="badge">💬${n}</span>`:''}</div><div class="m">${planTags(p)}</div></div>`}).join(''):'<div class="empty">Aucun lotissement ne correspond.</div>';
  el.onclick=e=>{const i=e.target.closest('.item');if(i)selectPlan(+i.dataset.p)};
}


/* ====== API commentaires : serveur si disponible, sinon stockage local (hébergement statique) ====== */
let SERVER=null;
async function detectServer(){
  if(SERVER!==null)return SERVER;
  try{const r=await fetch('api/comments/counts');SERVER=r.ok&&(r.headers.get('content-type')||'').includes('json');}catch{SERVER=false}
  return SERVER;
}
const LS_KEY='dmissa_comments';
const lsAll=()=>{try{return JSON.parse(localStorage.getItem(LS_KEY)||'[]')}catch{return[]}};
async function apiList(target){
  if(await detectServer())return fetch('api/comments?target='+encodeURIComponent(target)).then(r=>r.json()).catch(()=>[]);
  return lsAll().filter(c=>c.target===target).sort((a,b)=>b.id-a.id);
}
async function apiAdd(target,author,text){
  if(await detectServer())return fetch('api/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target,author,text})});
  const all=lsAll();all.push({id:Date.now(),target,author,text,created:new Date().toISOString()});localStorage.setItem(LS_KEY,JSON.stringify(all));
}
async function apiCounts(){
  if(await detectServer())return fetch('api/comments/counts').then(r=>r.json()).catch(()=>S.counts);
  const o={};lsAll().forEach(c=>o[c.target]=(o[c.target]||0)+1);return o;
}

/* ====== commentaires (collaboratif) ====== */
let cmtTarget=null;
async function loadComments(target){
  cmtTarget=target;const box=$('#cmt');if(!box)return;
  const list=await apiList(target);
  if(cmtTarget!==target||!$('#cmt'))return;
  const keep=box.querySelector('textarea')?.value||'';
  box.innerHTML=`<textarea id="ct" rows="2" placeholder="Ajouter un commentaire, une correction, une question…">${esc(keep)}</textarea><div style="margin:6px 0 10px"><button class="btn" id="cs">Publier</button></div>`+
   (list.length?list.map(c=>`<div class="cmt"><b>${esc(c.author)}</b><small>${new Date(c.created).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})}</small><div>${esc(c.text)}</div></div>`).join(''):'<div class="empty">Aucun commentaire pour le moment.</div>');
  $('#cs').onclick=async()=>{const t=$('#ct').value.trim();if(!t)return;const a=user()||askUser();if(!a)return;
    await apiAdd(target,a,t);$('#ct').value='';loadComments(target);pollCounts()};
}
async function pollCounts(){
  S.counts=await apiCounts();
  if(!document.activeElement||document.activeElement.id!=='q')refreshList();
}
setInterval(()=>{if(LOC)pollCounts();if(cmtTarget&&document.activeElement?.id!=='ct')loadComments(cmtTarget)},15000);

boot();
