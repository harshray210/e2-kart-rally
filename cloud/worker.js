const CH='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export class Lobby {
 constructor(){this.rooms=new Map();this.clients=new Set();this.n=1}
 send(c,o){try{c.ws.send(JSON.stringify(o))}catch{}}
 all(r,o,x){for(const p of r.players.values())if(p.id!==x&&!p.closed)this.send(p,o)}
 snap(r){return{code:r.code,hostId:r.hostId,trackId:r.trackId,laps:r.laps,phase:r.phase,players:[...r.players.values()].map(p=>({id:p.id,name:p.name,characterIndex:p.ch,isHost:p.id===r.hostId,slot:p.slot,finished:p.fin}))}}
 openList(){return[...this.rooms.values()].filter(r=>r.phase==='lobby'&&r.players.size>0&&r.players.size<8).map(r=>({code:r.code,host:(r.players.get(r.hostId)||{}).name||'Host',trackId:r.trackId,laps:r.laps,count:r.players.size})).sort((a,b)=>b.count-a.count)}
 bcastRooms(){const list=this.openList();for(const c of this.clients)if(!c.closed&&!c.code)this.send(c,{type:'rooms',rooms:list})}
 go(r,force){if(!r.waiting||(!force&&[...r.players.values()].some(p=>!p.closed&&!p.ready)))return;r.waiting=false;clearTimeout(r.gt);this.all(r,{type:'go'})}
 done(r){if([...r.players.values()].every(p=>p.fin))r.phase='lobby'}
 leave(c){clearTimeout(c.dt);const r=this.rooms.get(c.code);c.code=null;if(!r)return;r.players.delete(c.id);if(!r.players.size){clearTimeout(r.gt);this.rooms.delete(r.code);this.bcastRooms();return}if(r.hostId===c.id)r.hostId=r.players.keys().next().value;this.all(r,{type:'room',room:this.snap(r)});this.go(r);this.done(r);this.bcastRooms()}
 free(r,w){const u=new Set([...r.players.values()].map(p=>p.ch));if(!u.has(w))return w;for(let i=0;i<8;i++)if(!u.has(i))return i;return w}
 msg(c,m){
  const t=m.type,ch=Math.max(0,Math.min(7,m.characterIndex|0)),name=String(m.name||'').trim().slice(0,14);
  if(t==='ping')return this.send(c,{type:'pong',ts:m.ts});
  if(t==='resume'){for(const r of this.rooms.values())for(const p of r.players.values())if(m.token&&p.token===m.token){clearTimeout(p.dt);const old=p.ws;p.ws=c.ws;p.closed=false;if(old!==p.ws)try{old.close()}catch{}this.send(p,{type:'joined',resumed:true,youId:p.id,token:p.token,room:this.snap(r),waiting:!!r.waiting});return p}return this.send(c,{type:'expired'})}
  if(t==='listRooms')return this.send(c,{type:'rooms',rooms:this.openList()});
  if(t==='create'||t==='join'||t==='quickJoin'){
   let r;
   if(t==='quickJoin'){const best=this.openList()[0];if(!best)return this.send(c,{type:'error',message:'No open room right now — tap Create Room!'});r=this.rooms.get(best.code)}
   else if(t==='join'){const code=String(m.code||'').trim().toUpperCase();r=this.rooms.get(code);const e=!r?`Room "${code}" not found`:r.players.size>=8?'Room is full (max 8 players)':r.phase==='racing'?'Race already in progress':null;if(e)return this.send(c,{type:'error',message:e})}
   this.leave(c);
   if(!r){let code;do{code=Array.from({length:4},()=>CH[Math.random()*CH.length|0]).join('')}while(this.rooms.has(code));r={code,hostId:c.id,trackId:m.trackId||'palm_cove',laps:[1,3,5].includes(m.laps)?m.laps:3,phase:'lobby',players:new Map()};this.rooms.set(code,r)}
   Object.assign(c,{name:name||'Racer',ch:this.free(r,ch),slot:r.players.size,fin:false,code:r.code});r.players.set(c.id,c);
   this.send(c,{type:'joined',token:c.token,youId:c.id,room:this.snap(r)});this.all(r,{type:'room',room:this.snap(r)},c.id);return this.bcastRooms()
  }
  if(t==='leave'){this.leave(c);return this.send(c,{type:'left'})}
  const r=this.rooms.get(c.code);if(!r)return;const host=c.id===r.hostId,update=()=>this.all(r,{type:'room',room:this.snap(r)});
  if(t==='state')return this.all(r,{type:'state',id:c.id,s:m.s},c.id);
  if(t==='item')return this.all(r,{type:'item',id:c.id,item:m.item,p:m.p,h:m.h},c.id);
  if(t==='pick'){const owner=[...r.players.values()].find(p=>p.id!==c.id&&p.ch===ch);if(owner){this.send(c,{type:'error',message:`Racer already picked by ${owner.name}!`});return this.send(c,{type:'room',room:this.snap(r)})}c.ch=ch;if(name)c.name=name;return update()}
  if(t==='settings'&&host){if(typeof m.trackId==='string')r.trackId=m.trackId;if([1,3,5].includes(m.laps))r.laps=m.laps;update();return this.bcastRooms()}
  if(t==='start'&&host){if(r.phase==='racing')return;r.phase='racing';r.waiting=true;const used=new Set();let s=0;for(const p of r.players.values()){if(used.has(p.ch)){for(let i=0;i<8;i++)if(!used.has(i)){p.ch=i;break}}used.add(p.ch);p.slot=s++;p.fin=false;p.ready=false}clearTimeout(r.gt);r.gt=setTimeout(()=>this.go(r,true),12000);this.all(r,{type:'start',room:this.snap(r)});return this.bcastRooms()}
  if(t==='ready'){c.ready=true;return r.waiting?this.go(r):this.send(c,{type:'go'})}
  if(t==='returnLobby'&&host){r.phase='lobby';for(const p of r.players.values())p.fin=false;this.all(r,{type:'lobby',room:this.snap(r)});return this.bcastRooms()}
  if(t==='finish'){c.fin=true;this.all(r,{type:'finish',id:c.id,time:m.time,bestLap:m.bestLap});this.done(r)}
 }
 fetch(req){
  if((req.headers.get('Upgrade')||'').toLowerCase()!=='websocket')return Response.json({ok:true,rooms:this.rooms.size});
  const [client,ws]=Object.values(new WebSocketPair());ws.accept();
  const token=crypto.randomUUID();let c={ws,token,id:'p'+this.n++ +token.slice(0,4),code:null},seen=Date.now();this.clients.add(c);this.send(c,{type:'rooms',rooms:this.openList()});
  const drop=()=>{clearInterval(beat);this.clients.delete(c);if(c.ws!==ws||c.closed)return;c.closed=true;const me=c,r=this.rooms.get(me.code);if(!r)return;me.dt=setTimeout(()=>this.leave(me),30000);this.go(r)};
  const beat=setInterval(()=>{if(Date.now()-seen>45000){try{ws.close()}catch{}drop()}},10000);
  ws.addEventListener('message',e=>{seen=Date.now();if(typeof e.data!=='string'||e.data.length>4096)return;try{c=this.msg(c,JSON.parse(e.data))||c}catch{}});
  ws.addEventListener('close',()=>{try{ws.close()}catch{}drop()});ws.addEventListener('error',drop);
  return new Response(null,{status:101,webSocket:client});
 }
}
export default{fetch(req,env){return env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(req)}};
