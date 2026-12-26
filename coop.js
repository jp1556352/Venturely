'use strict';
const Multiplayer = (() => {
 const params=new URLSearchParams(location.search);
 const active=params.get('coop')==='1' && params.get('practice')!=='1';
 const slot='veTeamRoom',legacy='veTeamCode';
 let room, rev=0, busy=false, polling=false, memberReady=false, loadingLobby=false, roster=[],requests=[],inviteCode=null,me=null;
 const valid=s=>/^[0-9a-f]{32}$/.test(s||'');
 const pendingInvite='vePendingTeamInvite';
 const inviteMatch=location.hash.match(/^#multiplayer\/join\/([0-9a-f]{32})$/i);
 if(inviteMatch&&!active){
  sessionStorage.setItem(pendingInvite,JSON.stringify({code:inviteMatch[1].toLowerCase(),created:Date.now()}));
  history.replaceState(null,'',location.pathname+'#multiplayer');
 }
 function pendingCode(){
  try{const item=JSON.parse(sessionStorage.getItem(pendingInvite)||'null');
   if(item&&valid(item.code)&&Date.now()-item.created<30*60*1000)return item.code;
  }catch{}
  sessionStorage.removeItem(pendingInvite);return null;
 }
 function inviteLink(code){return new URL('./#multiplayer/join/'+code,location.href).href;}
 const uuid=s=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s||'');
 // Only use server replies in this tab's active team. No access list is ever
 // put in sessionStorage, localStorage, a company save or a personal account.
 let access=null;
 function teamAccess(){
  if(!active || !access || !me || me!==access.member || room!==access.room ||
     Date.now()-access.at>=15000 || document.hidden) return [];
  try{
   const current=new URLSearchParams(location.search);
   if(current.get('coop')!=='1'||current.get('practice')==='1'||sessionStorage.getItem(slot)!==room)return [];
  }catch{return [];}
  return [...access.packs];
 }
 function clearTeamAccess(){access=null;}
 function recordAccess(result){
  const old=access?.packs||[];
  const expired=old.length && !teamAccess().length;
  const validRoom=active && uuid(room) && room===result.teamRoom && uuid(result.me) &&
    Array.isArray(result.members) && result.members.some(m=>m.id===result.me);
  if(result.teamRoom && (!validRoom || (me && me!==result.me))){
   clearTeamAccess();
   throw Object.assign(new Error('Team session changed.'),{status:403});
  }
  const ids=validRoom && Array.isArray(result.teamPacks) ? result.teamPacks : [];
  const packs=ExpansionCatalog.packs.filter(pack=>ids.includes(pack.id)).map(pack=>pack.id);
  access=validRoom?{room,member:result.me,packs,at:Date.now()}:null;
  return expired || old.join()!==packs.join();
 }
 function refreshPackView(){
  if(!game || !rev)return;
  sim.syncCatalogue(game);
  show(location.hash.slice(1),'Team expansion access updated. Progress is preserved.');
 }
 const status=s=>{const e=byId('teamStatus');if(e)e.textContent=s;};
 async function rpc(action,extra={}) {
  const api=await import('./js/wix/client.js');
  if(api.loadTokens()?.role!=='member')throw Object.assign(new Error('Sign in to VentureEmpire first.'),{status:401});
  const token=await api.accessToken();
  if(api.loadTokens()?.role!=='member')throw Object.assign(new Error('Sign in to VentureEmpire first.'),{status:401});
  const response=await fetch('https://vclrpbebqwdogtkhhxzi.supabase.co/functions/v1/ve-team-account',{
   method:'POST',headers:{apikey:'sb_publishable_JLjQw6JMK7l5H4HMzb7N3w_7tIJoPOL','Content-Type':'application/json','x-wix-token':token},
   body:JSON.stringify({action,...extra}),signal:AbortSignal.timeout(35000)});
  const result=await response.json();
  if(!response.ok||result.error)throw Object.assign(new Error(result.error||'Team service unavailable.'),{status:response.status});
  return result;
 }
 function openTeam(id) {
  if(!uuid(id))return;
  sessionStorage.setItem(slot,id);
  sessionStorage.removeItem(legacy);
  sessionStorage.removeItem(pendingInvite);
  location.assign('?coop=1#dashboard');
 }
 function deleteControls(id,vote,name='') {
  if(!vote)return `<button type="button" class="secondary-button small-button" data-action="match-delete-start" data-room="${esc(id)}">Delete company</button>`;
  if(vote.voted)return '<p class="muted" role="status">Your anonymous vote has been recorded.</p>';
  return `<section role="status" aria-live="polite" style="border:1px solid currentColor;border-radius:8px;padding:12px;margin:8px 0">
   <strong>${name?esc(name)+' · ':''}Would you like to delete your shared company?</strong>
   <p class="muted">${vote.unanimous?'Every member must vote Yes.':'Any approved member voting Yes will permanently delete the shared company for everyone.'} Your vote is anonymous to teammates.</p>
   <div class="button-row"><button type="button" class="small-button" data-action="match-delete-yes" data-room="${esc(id)}" data-vote="${esc(vote.id)}">Yes</button>
   <button type="button" class="secondary-button small-button" data-action="match-delete-no" data-room="${esc(id)}" data-vote="${esc(vote.id)}">No</button></div></section>`;
 }
 function lobbyTeams(teams){
  return teams.length?teams.map(t=>`<div class="business-save"><div><h3>${esc(t.name||'Shared company')}</h3><p class="muted">${t.approved?'Member':'Use the private invite again to join'}</p></div>${t.approved?`<div class="button-row"><button type="button" class="small-button" data-action="match-open" data-room="${esc(t.id)}">Open company</button>${deleteControls(t.id,t.deleteVote,t.name)}</div>`:''}</div>`).join(''):'<p class="muted">No multiplayer companies yet.</p>';
 }
 function lobbyContent(teams) {
  return `<h2>My multiplayer companies</h2><div id="teamLobbyCards">${lobbyTeams(teams)}</div>
  <button type="button" class="secondary-button small-button" data-action="match-refresh">Refresh teams</button>
        <details><summary class="small-button">Create shared company</summary>
        <form id="matchHost">
        <p>Start in week 1 with £60,000. Each additional teammate adds £15,000 to the shared pot. Your solo company stays separate.</p>
        <label>Company name<input id="teamName" maxlength="37" required placeholder="e.g. Nova"></label>
        <p class="muted">We add -MP automatically. Nova becomes Nova-MP.</p>
        <label>Headquarters<select id="teamCity" required><option value="">Choose a UK city</option>${options(sim.ukCities)}</select></label>
        <label>Industry<select id="industry" required><option value="">Choose an industry</option>${options(industries)}</select></label>
        <p id="industryGuide" class="muted"></p>
        <label>Difficulty<select id="teamDifficulty">${Object.keys(sim.difficulties).map(d=>'<option value="'+esc(d)+'"'+(d==='Standard'?' selected':'')+'>'+esc(d)+' · '+sim.difficulties[d].tax+'% tax</option>').join('')}</select></label><p class="muted">Controls AI, loan rates and local tax.</p>
        <label>What will your company do?<textarea id="teamDescription" required maxlength="240"></textarea></label>
        <button class="small-button">Start team</button><p id="errorMessage" role="alert"></p>
        </form></details>
        <h2>Join or return</h2>
        <form id="matchJoin"><label>Private team code<input required id="joinCode" autocomplete="off" maxlength="40" value="${esc(valid(sessionStorage.getItem(legacy))?sessionStorage.getItem(legacy):'')}"></label>
        <button class="small-button">Join company</button></form>

 <p class="muted">Anyone with the private invite can join immediately after signing in. Only share it with people you trust. Your companies are saved to your account.</p>`;
 }
 async function loadLobby(quiet=false) {
  if(loadingLobby||!byId('teamLobbyData'))return;
  loadingLobby=true;
  const container=byId('teamLobbyData');
  try {
   const data=await rpc('list');
   if(!container.isConnected)return;
   memberReady=true;
   const code=pendingCode();
   if(code&&!busy){
    busy=true;
    try{
     message('notice','Joining shared company…');
     const result=await rpc('join',{code});
     if(result.approved){openTeam(result.id);return;}
     throw Error('Could not join this shared company.');
    }catch(e){if(e.status!==401)sessionStorage.removeItem(pendingInvite);message('notice',e.message,'error');}
    finally{busy=false;}
   }
   const teams=Array.isArray(data.teams)?data.teams:[];
   const cards=byId('teamLobbyCards'),html=lobbyTeams(teams);
   if(cards){if(cards.dataset.lastHtml!==html&&!cards.contains(document.activeElement)){cards.innerHTML=html;cards.dataset.lastHtml=html;}}
   else{container.innerHTML=lobbyContent(teams);byId('teamLobbyCards').dataset.lastHtml=html;}
   const deleted=sessionStorage.getItem('veTeamDeletedNotice');if(deleted){sessionStorage.removeItem('veTeamDeletedNotice');message('notice',deleted);}
  }catch(e){
   if(quiet&&byId('teamLobbyCards')&&e.status!==401)return;
   memberReady=false;
   if(!container.isConnected)return;
   container.innerHTML=e.status===401?(pendingCode()?'<p>Sign in to accept your private multiplayer invite. You will join automatically afterwards.</p><a class="secondary-button" href="#sign-in">Sign in to join</a> <button type="button" class="secondary-button" data-action="match-cancel-invite">Cancel invite</button>':'<p>Sign in to your VentureEmpire account to create or join a multiplayer company.</p><a class="secondary-button" href="#sign-in">Sign in / My Businesses</a>'):'<p role="alert">Could not load your teams. Check your connection and try again.</p><button type="button" data-action="match-refresh">Retry</button>';
  }finally{loadingLobby=false;if(container!==byId('teamLobbyData')&&byId('teamLobbyData'))void loadLobby();}
 }
 if(!active)setInterval(()=>{if(!busy&&!document.hidden&&byId('teamLobbyData'))void loadLobby(true);},4000);
 function teamMembers() {
  const packs=teamAccess();
  const names=ExpansionCatalog.packs.filter(p=>packs.includes(p.id)).map(p=>esc(p.name));
  return `<h2>Team expansions</h2><p>${names.join(' · ') || 'No verified packs shared'}</p>
  <p class="muted">Shared only in this company while an approved member owns the pack. Offline owners still count. Developer access stays in solo play.</p>
  <h2>Team members (${roster.length})</h2><div class="business-saves">${roster.map(m=>`<div class="business-save"><div><h3>${esc(m.name)}${m.id===me?' (you)':''}</h3><p class="muted">Member · joined ${esc(new Date(m.joinedAt).toLocaleDateString('en-GB'))}</p></div></div>`).join('')}</div>
  <p class="muted">New teammates join using the private invite link and add £15,000 to the shared pot.</p>`;
 }
 // Chat is scoped to an active, approved multiplayer company.
 const chatEndpoint='https://vclrpbebqwdogtkhhxzi.supabase.co/functions/v1/ve-team-chat';
 let chatState=null, chatSelected=null, chatStream=null, chatConnecting=false, chatClosed=false, chatLive=false, chatStatus='Connecting…', chatDraft='',chatWorking=false,chatRefreshPending=false,chatReadKey='',chatRetry=1000;
 async function chatRequest(action,extra={},signal){
  const api=await import('./js/wix/client.js');
  if(api.loadTokens()?.role!=='member')throw Object.assign(new Error('Sign in first.'),{status:401});
  const token=await api.accessToken();
  if(api.loadTokens()?.role!=='member')throw Object.assign(new Error('Sign in first.'),{status:401});
  const res=await fetch(chatEndpoint,{method:'POST',headers:{apikey:'sb_publishable_JLjQw6JMK7l5H4HMzb7N3w_7tIJoPOL','Content-Type':'application/json','x-wix-token':token},body:JSON.stringify({room,action,...extra}),signal:signal||AbortSignal.timeout(35000)});
  if(action==='stream'&&res.ok)return res;
  const data=await res.json();
  if(!res.ok||data.error)throw Object.assign(new Error(data.error||'Chat unavailable.'),{status:res.status});
  return data;
 }
 const chatEl=()=>byId('veChat');
 const chatCurrent=()=>chatState?.channels?.find(c=>c.id===chatSelected);
 function chatNote(t){const el=byId('veChatNote');if(el)el.textContent=t;}
 function chatSetStatus(s){chatStatus=s;const el=byId('veChatConnection');if(el)el.textContent=s;}
 function chatReplace(id,html){const el=byId(id);if(el&&el.dataset.lastHtml!==html){el.innerHTML=html;el.dataset.lastHtml=html;}}
 function chatBadge(){
  const n=chatState?.channels?.reduce((total,c)=>total+(c.state==='pending'?1:c.muted?0:Number(c.unread||0)),0)||0;
  const link=byId('teamChatLink');if(link)link.textContent=n?'Team & chat ('+n+')':'Team & chat';
 }
 function chatRender(){
  chatBadge();
  if(!chatEl()||!byId('veChatMessages'))return;
  chatSetStatus(chatStatus);
  const channels=chatState?.channels||[],current=chatCurrent();
  chatReplace('veChatChannels',channels.map(c=>'<button type="button" class="'+(c.id===chatSelected?'small-button':'secondary-button small-button')+'" data-chat="open" data-channel="'+esc(c.id)+'">'+esc(c.title)+(c.state==='pending'?' · invitation':c.state==='left'?' · left':c.unread&&!c.muted?' ('+c.unread+')':'')+(c.muted?' · muted':'')+'</button>').join(' ')||'<p class="muted">Loading your conversations…</p>');
  const allowed=current?.state==='accepted';
  const form=byId('veChatSend');if(form){form.hidden=!allowed;form.style.display=allowed?'':'none';}
  if(!current){chatReplace('veChatControls','<p>Choose a chat or create a group.</p>');chatReplace('veChatMessages','');return;}
  if(current.state==='pending'||current.state==='left'){
   chatReplace('veChatControls',current.state==='pending'?'<p>You have been invited to this group. Accept only if you know the members.</p><button type="button" class="small-button" data-chat="accept">Accept</button> <button type="button" class="secondary-button small-button" data-chat="leave">Decline</button>':'<p>You left this chat.</p><button type="button" class="small-button" data-chat="rejoin">Rejoin team chat</button>');
   chatReplace('veChatMessages','');return;
  }
  const group=current.id!==room, participants=current.members||[];
  const inviteOptions=roster.filter(m=>m.id!==chatState.me&&!chatState.blocked?.includes(m.id)&&!participants.some(p=>p.id===m.id)).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');
  chatReplace('veChatControls','<div class="button-row"><button type="button" class="secondary-button small-button" data-chat="mute">'+(current.muted?'Unmute':'Mute')+'</button><button type="button" class="secondary-button small-button" data-chat="leave">Leave chat</button></div>'+
   (group?'<p class="muted">Group members: '+participants.map(m=>esc(m.name)+(m.state==='pending'?' (invited)':'')).join(', ')+'</p>'+(inviteOptions?'<form id="veChatInvite"><label>Invite approved teammate<select name="target" required><option value="">Choose teammate</option>'+inviteOptions+'</select></label><button class="small-button">Invite</button></form>':''):'<p class="muted">Only approved members of this company can see this chat.</p>'));
  const log=byId('veChatMessages'),atBottom=log.scrollHeight-log.scrollTop-log.clientHeight<70;
  const prevHeight=log.scrollHeight;
  const messages=chatState.selected===chatSelected?chatState.messages||[]:[];
  chatReplace('veChatMessages',messages.length?messages.map(m=>'<article style="padding:8px 0;border-bottom:1px solid rgba(128,128,128,.25);overflow-wrap:anywhere"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>'+esc(m.sender===chatState.me?'You':m.name)+'</strong><small class="muted">'+esc(new Date(m.sent_at).toLocaleString('en-GB',{dateStyle:'short',timeStyle:'short'}))+'</small></div><div style="white-space:pre-wrap">'+esc(m.body)+'</div>'+(m.sender!==chatState.me?'<button type="button" class="secondary-button small-button" data-chat="report" data-message="'+esc(m.id)+'" style="margin-top:4px">Report</button>':'')+'</article>').join(''):'<p class="muted">No messages yet.</p>');
  if(atBottom||!prevHeight)log.scrollTop=log.scrollHeight;
  chatReplace('veChatSafety',roster.filter(m=>m.id!==chatState.me).map(m=>'<div class="business-save"><span>'+esc(m.name)+'</span><button type="button" class="secondary-button small-button" data-chat="'+(chatState.blocked?.includes(m.id)?'unblock':'block')+'" data-member="'+esc(m.id)+'">'+(chatState.blocked?.includes(m.id)?'Unblock':'Block')+'</button></div>').join('')||'<p class="muted">No other team members.</p>');
  if(chatState.selected===chatSelected&&chatState.latest&&!document.hidden&&atBottom&&current.unread){
   const key=chatSelected+':'+chatState.latest;
   if(chatReadKey!==key){
    chatReadKey=key;
    const id=chatState.latest,channel=chatSelected;
    chatRequest('read',{channel,id}).then(()=>{const c=chatState?.channels?.find(c=>c.id===channel);if(c&&chatState.latest===id&&chatSelected===channel){c.unread=0;chatBadge();}}).catch(()=>{chatReadKey='';});
   }
  }
 }
 async function chatSync(){
  if(chatClosed||!room)return;
  if(chatWorking){chatRefreshPending=true;return;}
  chatWorking=true;
  try{
   const desired=chatSelected||room;
   const data=await chatRequest('list',{channel:desired});
   chatState=data;
   if(!chatSelected||!data.channels.some(c=>c.id===chatSelected))chatSelected=data.selected||data.channels[0]?.id||room;
   chatRender();
  }catch(e){chatSetStatus(e.status===401?'Sign in to chat':'Could not load chat · reconnecting');if(e.status===401)chatStop();}
  finally{chatWorking=false;if(chatRefreshPending){chatRefreshPending=false;void chatSync();}}
 }
 async function chatCommand(action,extra={}){
  if(chatWorking){chatNote('Chat is syncing. Try again in a moment.');return false;}
  chatWorking=true;chatNote('');
  try{
   const data=await chatRequest(action,{channel:chatSelected||room,...extra});
   chatState=data;
   if(['create','accept','rejoin'].includes(action)&&data.selected)chatSelected=data.selected;
   if(!data.channels.some(c=>c.id===chatSelected))chatSelected=data.channels[0]?.id||room;
   chatRender();
   chatNote(action==='report'?'Report saved for review.':action==='invite'?'Invitation sent.':action==='block'?'Member blocked. Their messages and invitations are hidden.':'');
   return true;
  }catch(e){chatNote(e.message);return false;}
  finally{chatWorking=false;if(chatRefreshPending){chatRefreshPending=false;void chatSync();}}
 }
 async function chatConnect(){
  if(chatConnecting||chatClosed||!room)return;
  chatConnecting=true;
  const controller=new AbortController();chatStream=controller;let watchdog=setTimeout(()=>controller.abort(),35000);
  try{
   chatSetStatus('Connecting live chat…');
   const response=await chatRequest('stream',{},controller.signal);
   const reader=response.body.getReader(), decoder=new TextDecoder();
   let buffer='';
   while(!controller.signal.aborted){
    const part=await reader.read();if(part.done)break;clearTimeout(watchdog);watchdog=setTimeout(()=>controller.abort(),35000);
    buffer+=decoder.decode(part.value,{stream:true});
    let i;while((i=buffer.indexOf('\n\n'))>=0){
     const event=buffer.slice(0,i);buffer=buffer.slice(i+2);
     if(event.includes('event: ready')){chatLive=true;chatRetry=1000;chatSetStatus('Live');void chatSync();}
     else if(event.includes('event: changed'))void chatSync();
     else if(event.includes('event: unavailable'))chatSetStatus('Live connection unavailable');
    }
   }
  }catch(e){if(e.status===401||e.status===403){chatStop();chatSetStatus('Sign in with an approved team account');}}
  finally{
   clearTimeout(watchdog);chatConnecting=false;chatLive=false;if(chatStream===controller)chatStream=null;
   if(!chatClosed){chatSetStatus('Reconnecting live chat…');const delay=chatRetry;chatRetry=Math.min(15000,chatRetry*2);setTimeout(chatConnect,delay);}
  }
 }
 function chatStop(){chatClosed=true;chatStream?.abort();chatState=null;chatDraft='';chatBadge();}
 function chatMount(){
  const el=chatEl();if(!el)return;
  if(!el.dataset.mounted){
   el.dataset.mounted='1';
   el.innerHTML='<h2>Multiplayer chat</h2><p class="muted" id="veChatConnection" role="status"></p><div id="veChatChannels" style="display:flex;gap:6px;flex-wrap:wrap"></div><details style="margin:12px 0"><summary>Create private group</summary><form id="veChatCreate"><label>Group name<input name="title" maxlength="50" required></label><button class="small-button">Create group</button></form></details><div id="veChatControls"></div><div id="veChatMessages" role="log" aria-live="polite" style="max-height:340px;min-height:100px;overflow:auto;margin:10px 0;padding:8px;border:1px solid rgba(128,128,128,.3);border-radius:8px"></div><form id="veChatSend" hidden><label>Message<textarea name="body" maxlength="500" rows="2" required placeholder="Message your teammates"></textarea></label><button class="small-button">Send</button></form><p id="veChatNote" role="status"></p><details><summary>Privacy and safety</summary><p class="muted">Only chat with people you know. Keep personal details private. You can block members, leave chats or report messages.</p><div id="veChatSafety"></div></details>';
   el.querySelector('[name=body]').value=chatDraft;
   el.addEventListener('input',e=>{if(e.target.name==='body')chatDraft=e.target.value;});
   el.querySelector('#veChatMessages').addEventListener('scroll',()=>{if(chatEl()===el)chatRender();},{passive:true});
   el.addEventListener('submit',async e=>{
    e.preventDefault();e.stopPropagation();
    const f=e.target,d=new FormData(f),btn=f.querySelector('button');btn.disabled=true;
    try{
     if(f.id==='veChatSend'){const body=String(d.get('body')||'').trim();if(body&&await chatCommand('send',{text:body})){chatDraft='';if(chatEl())chatEl().querySelector('[name=body]').value='';const log=byId('veChatMessages');if(log)log.scrollTop=log.scrollHeight;}}
     else if(f.id==='veChatCreate'){if(await chatCommand('create',{text:String(d.get('title')||'')}))f.reset();}
     else if(f.id==='veChatInvite'){if(await chatCommand('invite',{target:String(d.get('target')||'')}))f.reset();}
    }finally{btn.disabled=false;}
   });
   el.addEventListener('click',async e=>{
    const target=e.target.closest('[data-chat]');if(!target)return;e.preventDefault();e.stopPropagation();
    const type=target.dataset.chat;
    if(type==='open'){
     if(chatWorking){chatNote('Chat is syncing. Try again in a moment.');return;}
     chatSelected=target.dataset.channel;chatDraft='';el.querySelector('[name=body]').value='';chatReadKey='';chatRender();await chatSync();return;
    }
    if(type==='leave'&&!confirm('Leave or decline this chat?'))return;
    if(type==='block'&&!confirm('Block this member? Their messages and invitations will be hidden.'))return;
    if(type==='report'&&!confirm('Report this message for review?'))return;
    const extra=type==='report'?{id:Number(target.dataset.message),text:'other'}:type==='mute'?{flag:!chatCurrent()?.muted}:target.dataset.member?{target:target.dataset.member}:{};
    target.disabled=true;try{await chatCommand(type,extra);}finally{target.disabled=false;}
   });
  }
  chatRender();if(!chatState)void chatSync();
 }
 document.addEventListener('visibilitychange',()=>{if(active&&room&&!document.hidden&&!chatClosed){chatRender();void chatSync();}});
 window.addEventListener('pagehide',chatStop);

 window.addEventListener('hashchange',()=>{const m=location.hash.match(/^#multiplayer\/join\/([0-9a-f]{32})$/i);if(m&&!active){sessionStorage.setItem(pendingInvite,JSON.stringify({code:m[1].toLowerCase(),created:Date.now()}));history.replaceState(null,'',location.pathname+'#multiplayer');}});
 function page(){
  if(active){queueMicrotask(chatMount);return `<section class="setup-panel"><h1>Shared company</h1><p>All approved members can manage the company. Anyone with the private invite link can join after signing in. Share it only with people you trust.</p>${inviteCode?`<label>Private invite link<input id="teamLink" readonly value="${esc(inviteLink(inviteCode))}"></label><button class="small-button" data-action="match-copy-link">Copy invite link</button><label>Team invite code<input id="teamCode" readonly value="${esc(inviteCode)}"></label><button class="secondary-button small-button" data-action="match-copy">Copy code</button>`:'<p>Invite code unavailable.</p>'} <a class="secondary-button" href="#dashboard">Back to company</a><div class="button-row"><button type="button" class="secondary-button small-button" data-action="match-delete-start" data-room="${esc(room)}">Delete company</button></div><div id="teamRoster">${teamMembers()}</div><section id="veChat" style="margin-top:24px"></section></section>`;}
  if(PRACTICE)return '<section class="setup-panel"><h1>Multiplayer</h1><a href="?practice=0#multiplayer">Open multiplayer outside practice</a></section>';
  queueMicrotask(loadLobby);
  return '<section class="setup-panel"><h1>Run one company together</h1><p>Share cash, products, staff, locations and the same week with approved teammates.</p><div id="teamLobbyData" aria-live="polite"><p>Checking your account…</p></div></section>';
 }
 async function enter(host){
  if(busy||active||PRACTICE||!memberReady)return;
  busy=true;
  try{
   let company=null;
            if (host) {
                const base = value('teamName').replace(/(?:\s*-mp)+$/i,'').trim();
                const city = value('teamCity'), industry = value('industry');
                const description = value('teamDescription'), difficulty = value('teamDifficulty');
                if (!base || base.length>37) return formError('Enter a company name before -MP.');
                if (!description || !sim.ukCities.includes(city) || !industries.includes(industry) || !Object.hasOwn(sim.difficulties,difficulty))
                    return formError('Complete your company details.');
                company = sim.migrate({name:base+'-MP',industry,description,difficulty,cities:[city],products:[],money:60000,finances:{transactions:[{date:'Week 1',description:'Starting shared company capital',amount:60000}]},
                    strategy:{exchangeRates:sim.strategyAPI.rollExchangeRates()}});
                sim.award(company);
            }

   const code=host?crypto.randomUUID().replaceAll('-',''):value('joinCode').toLowerCase();
   if(!valid(code))return message('notice','Enter the full 32 character team code.','error');
   main.inert=true;
   message('notice','Connecting to your team…');
   const result=await rpc(host?'create':'join',{code,company});
   if(result.approved)openTeam(result.id);
   else {message('notice','Unable to join. Check the private invite.','error');await loadLobby();}
  }catch(e){message('notice',e.message||'Could not connect.','error');if(e.status===401)void loadLobby();}
  finally{main.inert=busy=false;}
 }
 function updateMembers(result){
  const changed=recordAccess(result);
  roster=result.members||[];requests=result.pending||[];inviteCode=result.inviteCode;me=result.me;
  const notice=byId('teamDeleteNotice');if(notice){const html=result.deleteVote?deleteControls(room,result.deleteVote):'';if(notice.dataset.lastHtml!==html){notice.innerHTML=html;notice.dataset.lastHtml=html;}}
  const el=byId('teamRoster');
  if(el&&!el.contains(document.activeElement))el.innerHTML=teamMembers();if(chatEl())chatRender();
  return changed;
 }
 async function action(el){
  const action=el.dataset.action;
  if(action==='match-cancel-invite'){sessionStorage.removeItem(pendingInvite);void loadLobby();return;}
  if(action==='match-refresh'){void loadLobby();return;}
  if(action==='match-open'){if(memberReady)openTeam(el.dataset.room);return;}
  if(['match-delete-start','match-delete-yes','match-delete-no'].includes(action)){
   const target=el.dataset.room;
   if(busy||!uuid(target)||(active&&target!==room))return;
   if(action!=='match-delete-start'&&!uuid(el.dataset.vote))return;
   busy=true;el.disabled=true;
   try{
    const result=await rpc(action.replace('match-delete-','delete_'),{room:target,candidate:el.dataset.vote||null,expected:active?rev:null});
    if(result.deleted){
     if(active){exit('Shared company deleted.');return;}
     message('notice','Shared company deleted.');
    }else if(active){updateMembers(result);if(action!=='match-delete-start')message('notice','Anonymous vote recorded.');}
    else if(action!=='match-delete-start')message('notice','Anonymous vote recorded.');
   }catch(e){if(active&&e.message==='Shared company deleted'){exit('Shared company deleted.');return;}message('notice',e.message,'error');}
   finally{busy=false;el.disabled=false;if(!active){el.blur();void loadLobby();}}
   return;
  }
  if(action==='match-copy'||action==='match-copy-link'){
   const field=byId(action==='match-copy-link'?'teamLink':'teamCode');if(!field)return;
   try{await navigator.clipboard.writeText(field.value);message('notice',action==='match-copy-link'?'Invite link copied.':'Code copied.');}catch{field.select();message('notice','Copy the selected invitation manually.');}
   return;
  }
  if(['match-approve','match-reject'].includes(action)&&active&&!busy&&uuid(el.dataset.member)){
   busy=main.inert=true;
   try{const result=await rpc(action==='match-approve'?'approve':'reject',{room,expected:rev,candidate:el.dataset.member});updateMembers(result);if(byId('teamRoster'))byId('teamRoster').innerHTML=teamMembers();message('notice','Join request updated.');}
   catch(e){message('notice',e.message,'error');}
   finally{main.inert=busy=false;}
  }
 }
 function apply(result,notice){
  const next=sim.migrate(result.company, ExpansionAccess.has);if(!next)throw Error('Invalid company');
  game=next;rev=result.rev;message('saveWarning','');show(location.hash.slice(1),notice);
 }
 function exit(messageText){
  clearTeamAccess();room=null;
  chatStop();sessionStorage.removeItem(slot);sessionStorage.removeItem(legacy);if(messageText==='Shared company deleted.')sessionStorage.setItem('veTeamDeletedNotice',messageText);game=null;rev=0;main.inert=true;main.textContent=messageText;
  location.replace('?practice=0#multiplayer');
 }
 async function poll(){
  if(!room||busy||polling||(rev&&document.hidden))return;
  polling=true;const before=rev;
  try{
   const result=await rpc('fetch',{room,expected:rev||-1});
   if(busy||before!==rev)return;
   const changed=updateMembers(result);
   if(result.company){
    if(!changed&&rev&&(dialog.open||document.activeElement?.matches('input,textarea,select'))){status('Team updated · finish editing to refresh');return;}
    apply(result,rev?'A teammate updated the company.':'');
   }else if(changed)refreshPackView();
   status('Team synced');main.inert=false;
  }catch(e){
   if(e.status===401||e.status===403){exit(e.message==='Shared company deleted'?'Shared company deleted.':'Your multiplayer session needs approval or sign-in.');return;}
   if(!busy&&before===rev){
    const hadPacks=access?.packs.length;
    clearTeamAccess();
    if(hadPacks)refreshPackView();
    status('Unable to sync · retrying');
   }
  }finally{polling=false;}
 }
 async function write(){
  busy=main.inert=true;status('Saving team changes…');
  try{
   const result=await rpc('save',{room,expected:rev,company:game});
   const changed=updateMembers(result);
   if(result.company)apply(result,result.expansionBlocked ?
    'Team expansion access changed. This action was not saved. Your previous progress is safe.' :
    'A teammate saved first. Your action was not applied. Review their changes and try again.');
   else {rev=result.rev;if(changed)refreshPackView();}
   status('Team synced');
  }catch(e){
   if(e.status===401||e.status===403){exit(e.message==='Shared company deleted'?'Shared company deleted.':'Sign in to continue playing.');return;}
   clearTeamAccess();status('Save unconfirmed · reconnecting');message('saveWarning','Check the latest team progress before retrying.','error');rev=0;game=null;main.textContent='Reconnecting…';
  }finally{main.inert=busy=false;}
 }
 async function start(){
  byId('mode').innerHTML='<div class="mode-bar"><span id="teamStatus" role="status">Connecting…</span><a id="teamChatLink" href="#multiplayer">Team &amp; chat</a><a href="?practice=0#multiplayer">Back to multiplayer lobby</a></div><div id="teamDeleteNotice"></div>';
  byId('teamDeleteNotice').addEventListener('click',e=>{const el=e.target.closest('button[data-action]');if(el)void action(el);});
  main.inert=true;
  try{
   room=sessionStorage.getItem(slot);
   if(!uuid(room)){
    const code=sessionStorage.getItem(legacy);
    if(!valid(code))return exit('Open a team from the multiplayer lobby.');
    const result=await rpc('join',{code});
    if(!result.approved)return exit('Unable to join this shared company.');
    room=result.id;sessionStorage.setItem(slot,room);sessionStorage.removeItem(legacy);
   }
   window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue=true;}});
   window.addEventListener('storage',e=>{
    if(e.key===null||e.key==='wix-visitor-7a91fed0-08bf-4a27-be69-041817c0d435'){
     clearTeamAccess();
     try{if(JSON.parse(e.newValue||'null')?.role!=='member')return exit('Signed out.');}
     catch{return exit('Signed out.');}
     void poll();
    }
   });
   window.addEventListener('pagehide',clearTeamAccess);
   window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
   await poll();if(!chatClosed){void chatSync();void chatConnect();}setInterval(poll,4000);
  }catch(e){exit(e.message||'Unable to connect.');}
 }
 return {active,start,page,action,teamAccess,clearTeamAccess,submit:form=>enter(form==='matchHost'),leave(){},guide(){},save(clear){if(clear||busy||!rev)return false;write();return true;}};
})();

