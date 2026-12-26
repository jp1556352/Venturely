'use strict';

const CloudSaves = (() => {
    const COLLECTION = 'VenturelyBusinessSaves';
    const ACTIVE_KEY = 'venturelyWixActiveBusiness';
    let controller = null;
    const modules = () => Promise.all([
        import('./js/wix/member-store.js'), import('./js/wix/items.js'), import('./hosted-login.js'), import('./js/wix/client.js')
    ]).then(([members, items, hosted, client]) => ({...members, ...items, ...hosted, ...client}));

    // The CMS enforces member-author access; no client-side owner field or privileged token.
    function service(api) {
        return {
            async list() {
                const all = [];
                let skip = 0;
                for (;;) {
                    const page = await api.queryItems(COLLECTION, {limit:25, skip, sort:[{field:'savedAt',direction:'desc'}]});
                    all.push(...page.items);
                    if (!page.hasNext || !page.items.length) break;
                    skip += page.items.length;
                }
                return all;
            },
            get: id => api.getItemById(COLLECTION, id),
            fields(company) {
                const json = JSON.stringify(company);
                if (!company || !company.name || !Number.isFinite(Number(company.week))) throw new Error('No valid current business to save.');
                // Keep game state exact rather than interpreting nested Wix field types.
                if (new TextEncoder().encode(json).length > 400000) throw new Error('This company is too large for a cloud save. Your local progress is preserved.');
                return {title:String(company.name),payload:{json},gameWeek:Number(company.week),savedAt:new Date()};
            },
            async create(company) {
                const item = await api.insertItem(COLLECTION, this.fields(company));
                if (!item?._id || !item.savedAt) throw new Error('Wix did not confirm the save.');
                return item;
            },
            async update(active, company) {
                const latest = await this.get(active.id);
                if (!latest || latest.savedAt !== active.stamp) throw new Error('This cloud business changed on another device. Open the latest copy or save your local company as new.');
                const item = await api.patchItemFields(COLLECTION, active.id, this.fields(company));
                if (!item?._id || !item.savedAt) throw new Error('Wix did not confirm the update.');
                return {...latest,...item};
            },
            unpack(item) {
                if (typeof item?.payload?.json !== 'string') throw new Error('This cloud save could not be read.');
                return JSON.parse(item.payload.json);
            }
        };
    }

    function mount(bridge, injected) {
        const {page, link, readLocal, loadLocal, startNew, listBackups, returningFromEmail} = bridge;
        const find = name => page.querySelector('[data-cloud-' + name + ']');
        const status = find('status'), loading = find('loading'), auth = find('auth'), actions = find('actions');
        const list = find('list'), backups = find('backups'), availability = find('availability'), account = find('account');
        let api, data, publicData, member = null, ready = false, busy = false, active = null, dirty = false, pendingNew = false, timer = null;
        let cloudRows = [], blocked = false;
        const setStatus = message => { status.textContent = message; };
        const storeMeta = value => { try { value ? localStorage.setItem(ACTIVE_KEY, JSON.stringify(value)) : localStorage.removeItem(ACTIVE_KEY); } catch {} };
        function setActive(item) {
            active = item ? { id:item._id, stamp:item.savedAt, member:member.id } : null;
            storeMeta(active); blocked = false;
        }
        function restoreActive() {
            try {
                const saved = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null');
                active = saved?.member === member?.id && readLocal() ? saved : null;
                if (active?.pending) { dirty=true; schedule(); }
            } catch { active = null; }
        }
        function render() {
            loading.hidden = ready;
            auth.hidden = !ready || Boolean(member);
            actions.hidden = !member;
            const title = page.querySelector('h1');
            title.textContent = member ? 'My Businesses' : 'Your VentureEmpire account';
            link.textContent = member ? 'My Businesses' : 'Sign in / My Businesses';
            if (!page.hidden) document.title = title.textContent + ' | VentureEmpire';
            if (member) {
                account.textContent = 'Signed in as ' + (member.displayName || member.loginEmail || 'your account');
                availability.textContent = active ? (blocked ? 'Cloud autosave paused. Your local progress is safe.' : 'Cloud autosave is on for your current business.') : 'Save the current company to start cloud autosave, or open an existing business.';
            }
            for (const button of page.querySelectorAll('button')) button.disabled = busy || !ready;
        }
        function card(container, title, info, label, action) {
            const row = document.createElement('article');
            row.className = 'business-save';
            const body = document.createElement('div');
            const h = document.createElement('h3'); h.textContent = title;
            const p = document.createElement('p'); p.className = 'muted'; p.textContent = info;
            body.append(h,p); row.append(body);
            const button = document.createElement('button');
            button.type='button'; button.className='secondary-button'; button.textContent=label;
            button.disabled=busy; button.onclick=action; const controls=document.createElement('div'); controls.className='business-save-actions'; controls.append(button); row.append(controls); container.append(row); return controls;
        }
        function showRows() {
            list.replaceChildren();
            if (!cloudRows.length) { const p=document.createElement('p'); p.className='muted'; p.textContent='No businesses saved yet.'; list.append(p); }
            for (const item of cloudRows) {
                const current = active?.id === item._id;
                const when = item.savedAt ? new Date(item.savedAt).toLocaleString('en-GB') : '';
                const dateLabel = item.gameWeek == null ? 'Week unavailable' : Simulation.weekLabel(item.gameWeek);
                const controls=card(list,item.title || 'Untitled company',dateLabel+(when?' · Saved '+when:'')+(current?' · Current':'')+' · Private',
                    current?'Reload cloud save':'Open business',()=>void run(async()=> {
                        if (dirty && !blocked) await flush();
                        const latest = await data.get(item._id);
                        if (!latest) throw new Error('The business is no longer available.');
                        if (!loadLocal(data.unpack(latest))) throw new Error('Could not switch companies. Your existing local save is preserved.');
                        dirty=false; pendingNew=false; setActive(latest); setStatus('Business opened.'); showRows();
                    }));
                if(publicData) {
                    const visibility=document.createElement('button');
                    visibility.type='button'; visibility.className='secondary-button';
                    visibility.disabled=busy; visibility.textContent=item.publicBusinessId?'Make private':'Publish publicly';
                    visibility.onclick=()=>void run(async()=>{
                        if(!item.publicBusinessId && !window.confirm('Publish this saved business? Anyone can view its fictional company and product names, in-game locations, financial statistics and staff counts. Do not use real names or personal information. This snapshot stays frozen as you play. You can make it private again.')) return;
                        if(!item.publicBusinessId && active?.id===item._id && blocked) throw new Error('Save your current changes online before publishing.');
                        if(dirty && active?.id===item._id && !blocked) await flush();
                        const latest=await data.get(item._id);
                        if(!latest) throw new Error('The business no longer exists.');
                        let updated;
                        try { updated=item.publicBusinessId?await publicData.unpublish(latest):await publicData.publish(latest); }
                        catch(error) { item.publicRecovery=true; showRows(); throw error; }
                        const index=cloudRows.findIndex(r=>r._id===updated._id);
                        if(index>=0) cloudRows[index]=updated;
                        showRows();
                        setStatus(item.publicBusinessId?'Business is private again.':'Snapshot published. Future saves stay private.');
                    });
                    if (!item.publicBusinessId) {
    controls.append(visibility);
} else {
    let snapshots = document.getElementById('publishedSnapshots');

    if (!snapshots) {
        snapshots = document.createElement('section');
        snapshots.id = 'publishedSnapshots';
        list.appendChild(snapshots);

        const heading = document.createElement('h2');
        heading.textContent = 'Published Snapshots';
        snapshots.appendChild(heading);
    }

    const snapshotControls = card(
        snapshots,
        item.title || 'Untitled company',
        'Public · Frozen snapshot · Read only',
        'View public profile',
        () => window.open(
            PublicBusinesses.urlFor(item.publicBusinessId),
            '_blank',
            'noopener,noreferrer'
        )
    );

    visibility.textContent = 'Unpublish snapshot';
    snapshotControls.appendChild(visibility);
}
                    if(!item.publicBusinessId) {
                        const removePublic=document.createElement('button');
                        removePublic.type='button';removePublic.className='secondary-button';
                        removePublic.textContent='Make private';removePublic.disabled=busy;
                        removePublic.onclick=()=>void run(async()=>{
                            const latest=await data.get(item._id);
                            if(!latest) throw new Error('The business no longer exists.');
                            const updated=await publicData.unpublish(latest);
                            const index=cloudRows.findIndex(r=>r._id===updated._id);
                            if(index>=0) cloudRows[index]=updated;
                            showRows();setStatus('Business is private.');
                        });
                        // A private business normally has nothing to remove. This recovery control
                        // is available after a failed publication attempt, not on every private row.
                        if(item.publicRecovery) controls.append(removePublic);
                    }

                }
            }
        }
        function showBackups() {
            backups.replaceChildren();
            const copies = listBackups();
            if (!copies.length) { const p=document.createElement('p');p.className='muted';p.textContent='No device backups yet.';backups.append(p); }
            for(const copy of copies) card(backups,copy.name || 'Company',copy.week == null ? 'Week unavailable' : Simulation.weekLabel(copy.week),'Restore local copy',()=>void run(async()=>{
                if (dirty && member && !blocked) await flush();
                if (!loadLocal(JSON.parse(copy.raw))) throw new Error('The backup could not be loaded. Your current company is safe.');
                setActive(null); dirty=false; pendingNew=false; setStatus('Local backup restored. Save as new to store it online.');
            }));
        }
        async function refresh() {
            if (!member) return;
            const id=member.id;
            const rows=await data.list();
            if (member?.id!==id) return;
            cloudRows=rows; showRows();
        }
        function schedule() {
            clearTimeout(timer);
            if (globalThis.navigator?.onLine === false || !member || blocked || !dirty || busy || (!active && !pendingNew)) return;
            timer=setTimeout(()=>void run(flush),700);
        }
        async function flush() {
            clearTimeout(timer);
            if (!member || (!active && !pendingNew)) return;
            const company=readLocal();
            if (!company) throw new Error('There is no readable local company to save.');
            if (globalThis.navigator?.onLine === false) throw new Error('Reconnect to save online.');
            const id=member.id;
            const target=active;
            dirty=false;
            try {
                const item=active ? await data.update(active,company) : await data.create(company);
                if (member?.id!==id || active!==target) return;
                setActive(item);
                if (dirty) storeMeta({...active,pending:true});
                pendingNew=false; setStatus('Saved online.');
                const index=cloudRows.findIndex(row=>row._id===item._id);
                if(index>=0) cloudRows[index]=item; else cloudRows.unshift(item);
                showRows();
            } catch(error) {
                if (active===target && member?.id===id) {
                    dirty=true;
                    blocked=globalThis.navigator?.onLine !== false;
                }
                throw error;
            }
        }
        async function run(task) {
            if(busy) return;
            busy=true; render();
            try { await task(); }
            catch(error) { setStatus(error?.message || 'Could not complete the request. Your local progress is preserved.'); }
            finally { busy=false; render(); showBackups(); schedule(); }
        }
        find('hosted').onclick=()=>void run(async()=> {
            setStatus('Opening Wix secure sign-in…');
            await api.startHostedLogin();
        });
        find('refresh').onclick=()=>void run(refresh);
        find('save').onclick=()=>void run(async()=>{
            if(!readLocal()) throw new Error('Create a company first.');
            if(blocked && active) throw new Error('Open the latest save or use Save current as new to keep your local changes.');
            if(!active) pendingNew=true;
            await flush();
        });
        find('copy').onclick=()=>void run(async()=> {
            if (!readLocal()) throw new Error('Create a company first.');
            const item=await data.create(readLocal()); dirty=false; pendingNew=false;setActive(item);
            cloudRows.unshift(item); showRows(); setStatus('New cloud business saved.');
        });
        find('new').onclick=()=>void run(async()=>{
            if(dirty && !blocked) await flush();
            if(!startNew()) throw new Error('Could not prepare a safe local backup. The current business is unchanged.');
            setActive(null); pendingNew=true;dirty=false;setStatus('Create your company to start saving online.');
        });
        find('sign-out').onclick=()=>void run(async()=>{
            if(dirty && !blocked) await flush();
            setActive(null);
            await api.logout(location.pathname+'#sign-in');
        });
        globalThis.addEventListener?.('online', () => {
            if (member && dirty && !blocked) schedule();
            if (!api && ready) setStatus('Reopen the app online to reconnect your account and sync linked saves.');
        });
        controller={
            changed(raw) {
                if(!raw){clearTimeout(timer);dirty=false;pendingNew=false;setActive(null);return;}
                if (active && member && active.member===member.id) storeMeta({...active,pending:true});
                else if (!member) {
                    try {
                        const saved=JSON.parse(localStorage.getItem(ACTIVE_KEY));
                        if (saved?.id && saved.member && !navigator.onLine && !api) storeMeta({...saved,pending:true});
                        else if (saved) storeMeta(null);
                    } catch {}
                }
                if(member && (active || pendingNew)){dirty=true;schedule();}
            },
            open(){if(ready){showBackups();if(member&&!busy)void run(refresh);}}
        };
        void (async()=> {
            try{
                api=injected || await modules();
                data=service(api);
                if(typeof PublicBusinesses!=='undefined' && typeof Simulation!=='undefined') publicData=PublicBusinesses.service(api,Simulation);
                const onState=s=>{
                    if(s.loading){ready=false;render();return;}
                    ready=true;
                    const next=s.loggedIn?s.member:null;
                    if(member?.id!==next?.id){
                        clearTimeout(timer);dirty=false;pendingNew=false;blocked=false;cloudRows=[];member=next;
                        if(member){restoreActive();void refresh().catch(e=>setStatus(e.message));}
                        else active=null;
                    }
                    if(s.loggedIn&&!s.member)setStatus('Account profile unavailable. Try signing in again later.');
                    if(s.error)setStatus(s.error);
                    if(returningFromEmail&&!member)setStatus('Continue to secure sign-in to access your Wix account.');
                    render();showBackups();
                };
                api.subscribeMember(onState);
                onState(api.getMemberState());
            }catch(e){ready=true;render();auth.hidden=true;setStatus('Online accounts could not load. You can still play using local saves. '+(e?.message||''));showBackups();}
        })();
    }
    return { mount, service, changed:raw=>controller?.changed(raw), open:()=>controller?.open() };
})();
