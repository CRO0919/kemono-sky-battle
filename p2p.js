// 友だちどうしを直接つなぐ通信(WebRTC)。Claudeの外で公開するページで使う。
// 最初の引き合わせだけ、PeerJSの無料の中継所を使う。合言葉ごとの「受付」を部屋主が開き、
// 来た人に今いる人の一覧を渡す。あとは全員が全員と直接つながる。
// ゲーム側から見える形は、room機能の橋渡し(shell.html)と同じ。
{
const PRE='kemono-sky-battle-v1-',OPT=window.KSB_PEER||{},HEAR=3000;
let peer=null,desk=null,code='',host=false,ver=0,uid='',gen=0;
let mine={},seq={},n=0,dirty=new Set();
const P=new Map();      // 相手の番号 → {conn, d(状態), q(項目ごとの通し番号), at(最後に届いた時刻), v}
const want=new Map();   // つなぎたい相手 → 最初に知った時刻
const now=()=>performance.now(),open=p=>p?.conn?.open;
const send=(c,o)=>{try{if(c.open&&c.dataChannel.bufferedAmount<400000)c.send(JSON.stringify(o))}catch(e){}};
const ids=()=>[...P].filter(([,p])=>open(p)).map(([k])=>k);
const whole=()=>({f:mine,q:seq,w:ids()});
function got(id,p,text){
  let o;try{o=JSON.parse(text)}catch(e){return}
  p.at=now();
  if(Array.isArray(o.w))for(const k of o.w.slice(0,12))if(typeof k==='string'&&k!==peer?.id&&!P.has(k)&&!want.has(k))want.set(k,now());
  if(o.f&&typeof o.f==='object'&&o.q){let ch=false;const d={...p.d};
    for(const k of Object.keys(o.f)){if(!/^[a-zA-Z][0-9a-z]?[a-z]?$/.test(k)||!(o.q[k]>(p.q[k]||0)))continue;p.q[k]=o.q[k];ch=true;if(o.f[k]===null)delete d[k];else d[k]=o.f[k]}
    if(ch){p.d=d;p.v=++ver}}
  if(o.bye)drop(id,p);
}
function drop(id,p){if(P.get(id)===p){P.delete(id);want.delete(id)}try{p.conn.close()}catch(e){}}
function wire(conn){
  const id=conn.peer,p={conn,d:{},q:{},at:now(),v:0};
  conn.on('open',()=>{const old=P.get(id);if(old&&old!==p){if(open(old)&&now()-old.at<1500){p.d=old.d;p.q=old.q;p.v=old.v}try{old.conn.close()}catch(e){}}P.set(id,p);want.delete(id);p.at=now();send(conn,whole())});
  conn.on('data',t=>{if(P.get(id)===p&&typeof t==='string'&&t.length<20000)got(id,p,t)});
  conn.on('close',()=>{if(P.get(id)===p){P.delete(id);want.set(id,now())}});
  conn.on('error',()=>{});
}
const dial=id=>{if(peer?.open&&id!==peer.id)wire(peer.connect(id,{reliable:false,serialization:'raw'}))};
// 合言葉の受付。部屋主だけが開く。前の部屋主の受付が残っている間は、空くまで試し続ける。
function openDesk(){
  if(!host||desk||!peer?.open)return;
  const d=desk=new Peer(PRE+code,OPT);
  d.on('connection',c=>c.on('open',()=>{send(c,{w:[peer.id,...ids()]});setTimeout(()=>{try{c.close()}catch(e){}},3000)}));
  d.on('error',e=>{if(e.type==='unavailable-id'){d.destroy();if(desk===d)desk=null}});
  d.on('disconnected',()=>{if(desk===d&&!d.destroyed)setTimeout(()=>{try{d.reconnect()}catch(e){}},1000)});
}
// 受付へ行って、今いる人の一覧をもらう。
let asking=0,born=0;
function ask(){
  if(host||!peer?.open||now()-asking<1800)return;asking=now();
  const c=peer.connect(PRE+code,{reliable:true,serialization:'raw'});
  c.on('data',t=>{try{for(const k of JSON.parse(t).w)if(k!==peer.id&&!P.has(k)){want.set(k,now());dial(k)}}catch(e){}setTimeout(()=>{try{c.close()}catch(e){}},200)});
  c.on('error',()=>{});
}
function start(){
  const g=++gen,old=peer;born=now();try{old?.destroy()}catch(e){}desk?.destroy();desk=null;const p=peer=new Peer(OPT);
  p.on('open',()=>{if(g===gen){openDesk();ask()}});
  p.on('connection',c=>{if(g===gen)wire(c)});
  p.on('disconnected',()=>{if(g===gen&&!p.destroyed)setTimeout(()=>{try{p.reconnect()}catch(e){}},1000)});
  p.on('error',e=>{if(g===gen&&!['peer-unavailable','network','webrtc','disconnected'].includes(e.type))console.warn('p2p',e.type)});
}
let tick=0;
const beat=()=>{
  if(!peer)return;tick++;const t=now();
  if(tick%2===0)for(const [,p] of P)send(p.conn,tick%8===0?whole():{});
  for(const [id,p] of P)if(t-p.at>12000){drop(id,p);want.set(id,t)}
  if(tick%8===0){
    if(!peer.open&&t-born>7000&&!ids().length)start();
    if(host)openDesk();else if(ids().length===0)ask();
    for(const [id,since] of want){if(P.has(id)||t-since>40000){want.delete(id);continue}if(peer.id<id||t-since>3000)dial(id)}
  }
};
// 画面を裏に回しても、間隔が落ちにくいように別の作業場で時を刻む
try{const w=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)'])));w.onmessage=beat}catch(e){setInterval(beat,250)}
function flush(){if(!dirty.size)return;const f={},q={};for(const k of dirty){f[k]=mine[k]??null;q[k]=seq[k]}dirty.clear();for(const [,p] of P)send(p.conn,{f,q})}
const live=()=>[...P].filter(([,p])=>open(p)&&now()-p.at<HEAR);
const seen=new Map();
window.ksbP2P=getUid=>({
 kind:()=>'p2p',
 status:()=>window.RTCPeerConnection&&window.Peer?1:2,
 uid:getUid,
 // 相手から届いているか、引き合わせ所につながっていれば、自分の通信は生きている
 linked:()=>navigator.onLine!==false&&peer&&(live().length>0||peer.open&&!peer.disconnected)?1:0,
 me:()=>peer?.id||'',
 here:()=>JSON.stringify(live().map(([k])=>k)),
 all:()=>JSON.stringify([{p:'me',me:true,d:mine},...live().map(([k,p])=>({p:k,me:false,d:p.d}))]),
 enter(c,h){host=!!h;if(!host&&desk){desk.destroy();desk=null}if(peer&&code===c){openDesk();return}code=c;start()},
 reset(){seen.clear()},
 changed(){const o=[];for(const [k,p] of P)if(p.v&&seen.get(k)!==p.v){seen.set(k,p.v);o.push({p:k,d:p.d})}return o.length?JSON.stringify(o):''},
 put(j){const o=JSON.parse(j);for(const k in o){if(o[k]===null)delete mine[k];else mine[k]=o[k];seq[k]=++n;dirty.add(k)}flush()},
 clear(){for(const [,p] of P){send(p.conn,{bye:1});const c=p.conn;setTimeout(()=>{try{c.close()}catch(e){}},150)}P.clear();want.clear();seen.clear();const a=peer,b=desk;peer=desk=null;gen++;host=false;code='';mine={};seq={};n=0;dirty.clear();setTimeout(()=>{a?.destroy();b?.destroy()},200)},
});
}

// 記録の引き継ぎ。6けたの番号で2台を直接つなぎ、おたがいの記録を渡し合う。どこにも保存しない。画面を閉じると番号は消える。
{
const PRE='kemono-move-v1-',OPT=window.KSB_PEER||{};let peer=null,st={s:'',code:'',got:''};
const end=()=>{try{peer?.destroy()}catch(e){}peer=null};
const talk=(c,text)=>{c.on('open',()=>{try{c.send(text)}catch(e){}});c.on('data',t=>{if(typeof t==='string'&&t.length<200000){st.got=t;st.s='done';setTimeout(end,4000)}});c.on('error',()=>{})};
window.ksbMove={
 give(text){end();const code=String(Math.floor(Math.random()*900000)+100000);st={s:'open',code,got:''};const p=peer=new Peer(PRE+code,OPT);
  p.on('open',()=>{if(peer===p)st.s='wait'});p.on('connection',c=>talk(c,text));p.on('error',e=>{if(peer!==p)return;if(e.type==='unavailable-id')this.give(text);else if(st.s!=='done')st.s='fail'})},
 take(code,text){end();st={s:'find',code,got:''};const p=peer=new Peer(OPT);
  p.on('open',()=>talk(p.connect(PRE+code,{reliable:true,serialization:'raw'}),text));p.on('error',e=>{if(peer===p&&st.s!=='done')st.s=e.type==='peer-unavailable'?'none':'fail'});
  setTimeout(()=>{if(peer===p&&st.s==='find'){st.s='none';end()}},15000)},
 state:()=>JSON.stringify(st),stop(){end();st={s:'',code:'',got:''}}};
}

// 記録の連携。1度番号でつないだ端末どうしは、同じ長い秘密の番号を持つ。その番号の席を先に取った方へ、ほかの端末がつなぎに行く。
// 記録は端末から端末へ直接送る。どこにも預けないので、両方が開いているときだけ、そろう。
{
const PRE='kemono-link-v1-',OPT=window.KSB_PEER||{};let key='',peer=null,cons=new Set(),mine='',box=[],gen=0,timer=0;
const quit=()=>{clearTimeout(timer);gen++;const p=peer;peer=null;cons.clear();try{p?.destroy()}catch(e){}};
const later=ms=>{clearTimeout(timer);const g=gen;timer=setTimeout(()=>{if(g===gen)seat()},ms+Math.random()*2000)};
const wire=c=>{c.on('open',()=>{cons.add(c);if(mine)try{c.send(mine)}catch(e){}});c.on('data',t=>{if(typeof t==='string'&&t.length<300000&&box.length<20)box.push(t)});c.on('error',()=>{});c.on('close',()=>cons.delete(c))};
function seat(){quit();if(!key)return;const g=gen,p=peer=new Peer(PRE+key,OPT);
 p.on('connection',wire);
 p.on('disconnected',()=>{if(g===gen&&!p.destroyed)setTimeout(()=>{try{if(g===gen)p.reconnect()}catch(e){}},4000)});
 p.on('error',e=>{if(g!==gen)return;if(e.type==='unavailable-id')visit();else if(!cons.size)later(15000)})}
function visit(){quit();if(!key)return;const g=gen,p=peer=new Peer(OPT);
 p.on('open',()=>{if(g!==gen)return;const c=p.connect(PRE+key,{reliable:true,serialization:'raw'});wire(c);c.on('close',()=>{if(g===gen)later(2000)});setTimeout(()=>{if(g===gen&&!c.open)later(1000)},12000)});
 p.on('error',()=>{if(g===gen&&!cons.size)later(8000)})}
window.ksbLink={set(k){if(k===key)return;key=k;mine='';box=[];quit();if(k&&window.Peer&&window.RTCPeerConnection)seat()},
 put(t){mine=t;for(const c of cons)try{c.send(t)}catch(e){}},got(){const b=box;box=[];return JSON.stringify(b)},on:()=>cons.size};
}
