'use strict';

const CareerMode = (() => {
    const skills = ['Leadership','Communication','Finance','Marketing','Negotiation','Product development','Procurement','Strategy','Operations'];
    const roles = ['Retail','Marketing','Finance','HR','Manufacturing','Logistics','Procurement','Product development','Technology','Administration','Customer service'];
    const focus = [1,3,2,0,8,7,6,5,5,8,1];
    const firms = ['Harbour','Atlas','Summit'];
    const conditions = ['Flexible · stable','Fast paced · growing','Long hours · restructuring'];
    const pay = [21000,24500,28500,34000,40500,47000,56000,68000,82000,100000,130000];
    const award = (c,name) => { if (!c.badges.includes(name)) c.badges.push(name); };
    function fresh() {
        return {version:1, week:1, savings:1500, experience:0, level:0, job:null, application:null,
            skills:skills.map(()=>0), badges:[], training:null, fees:0, tax:0, income:0, expenses:0,
            report:'Choose a vacancy to begin.', department:null, company:null};
    }
    function vacancy(item,role,firm,level) {
        const digital=item.group==='Digital products';
        const skill=role===4 && digital?5:focus[role];
        const title=role===4 && digital?'Digital production':roles[role];
        const salary=Math.round((pay[level]+Number(item.id.slice(-3))*10+role*180)*[1,1.08,1.15][firm]/100)*100;
        return {title,employer:firms[firm]+' · '+item.name,role,firm,level,skill,salary,required:Math.min(3,Math.floor(level/3))};
    }
    function act(c,action,arg,engine) {
        const a=c.application, j=c.job, d=c.department;
        if (action==='apply' && !c.company && !a) {
            const item=engine.careers.find(x=>x.id===arg.id);
            if (!item || !roles[arg.role] || !firms[arg.firm]) return false;
            const position=vacancy(item,arg.role,arg.firm,c.level);
            if ((j?.employer===position.employer && j.role===position.role) || c.skills[position.skill]<position.required) return false;
            c.application={...position,stage:'interview'};
        } else if (action==='answer' && a?.stage==='interview') {
            if (arg!==a.skill) {
                c.application=null;
                c.report='Interview unsuccessful. Give an example related to the advertised skill.';
            } else a.stage='offer';
        } else if (action==='negotiate' && a?.stage==='offer') {
            a.salary=Math.round(a.salary*(1.02+Math.min(0.08,c.skills[4]*0.02)));
            a.stage='final';
        } else if (action==='accept' && ['offer','final'].includes(a?.stage)) {
            c.job={...a,worked:0,attendance:0,points:0,targets:0};
            c.application=null;
            c.department=null;
            award(c,'First Job');
        } else if (action==='cancel' && a) c.application=null;
        else if (action==='train' && skills[arg] && !c.training && c.savings>=400 && !c.company) {
            c.savings-=400;
            c.fees+=400;
            c.training={skill:arg,left:2};
        } else if (action==='hire' && d && d.budget>=1000 && d.staff<8) {
            d.budget-=1000;
            d.staff++;
        } else if (action==='budget' && d && [0,250,500].includes(arg)) d.allocate=arg;
        else if (action==='target' && d && [70,85].includes(arg)) d.target=arg;
        else if (action==='found' && j && c.savings>=10000 && !c.training && !c.company && arg.trim()) {
            const company=engine.migrate({name:arg.trim().slice(0,40),industry:'Technology',products:[],money:10000,
                reputation:Math.min(10,Math.floor(c.experience/4))});
            if (!engine.launch(company,{name:'Smart speaker',description:'Connected audio',category:'Electronics',price:49,unitCost:20,developmentCost:2000})) return false;
            c.company=company;
            c.savings-=10000;
            c.application=c.job=c.department=null;
            award(c,'From Employee to Entrepreneur');
            c.report='You left employment. Your new company trades on its own clock.';
        } else if (action==='trade' && c.company && [39,49,59].includes(arg)) {
            const g=c.company, product=g.products[0];
            product.price=arg;
            if (product.stock<40) engine.manufacture(g,product,40-product.stock);
            engine.advance(g);
        } else if (action==='week' && !c.company && ['work','stretch','leave'].includes(arg)) {
            c.week++;
            c.expenses+=260;
            c.savings-=260;
            const notes=[];
            if (j) {
                const present=arg!=='leave';
                const gross=present?Math.round(j.salary/52):0;
                const tax=Math.round(gross*.2);
                c.income+=gross;
                c.tax+=tax;
                c.savings+=gross-tax;
                c.experience+=Number(present);
                j.worked++;
                j.attendance+=Number(present);
                const spend=d?Math.min(d.allocate,d.budget):0;
                if (d) {
                    d.budget-=spend;
                    d.performance=Math.min(100,50+5*d.staff+spend/20+2*c.skills[0]);
                }
                const score=present?Math.min(100,70-5*j.firm+5*c.skills[j.skill]+
                    (arg==='stretch'?(c.training?-10:12):0)+(d?(d.performance>=d.target?8:-15):0)):0;
                j.points+=score;
                j.targets+=Number(score>=70);
                notes.push('Productivity '+score+'/100. Gross £'+gross+', tax £'+tax+'.');
                if (j.worked===4) {
                    const average=j.points/4;
                    notes.push('Review · attendance '+j.attendance+'/4 · objectives '+j.targets+'/4 · average '+average+'.');
                    if (j.firm===2 && average<65) {
                        c.job=c.department=null;
                        notes.push('Your role was lost in restructuring.');
                    } else if (average>=70 && j.targets>=3 && j.attendance>=3) {
                        if (c.level<10 && c.skills[j.skill]>=Math.floor((c.level+1)/3)) {
                            c.level++;
                            c.application=null;
                            j.salary=Math.max(j.salary+1500,pay[c.level]+(j.firm===1?2500:0));
                            award(c,'First Promotion');
                            if (c.level===6) award(c,'Department Manager');
                            if (c.level===9) award(c,'Executive Director');
                            if (c.level===10) award(c,'CEO');
                            notes.push('Promoted to '+engine.strategyAPI.careerLevels[c.level]+'.');
                        } else {
                            j.salary=Math.round(j.salary*(j.firm===1?1.05:1.02));
                            notes.push('Pay rise awarded.');
                        }
                    }
                    if (d) d.budget=Math.min(6000,d.budget+2000);
                    j.worked=j.attendance=j.points=j.targets=0;
                }
            }
            if (c.training && --c.training.left===0) {
                c.skills[c.training.skill]++;
                notes.push(skills[c.training.skill]+' qualification earned.');
                award(c,'Qualified Professional');
                c.training=null;
            }
            c.report=notes.join(' ') || 'Living costs deducted.';
        } else return false;
        if (c.level>=6 && c.job && !c.department) c.department={budget:4000,staff:2,target:70,allocate:250,performance:0};
        return true;
    }

    let generation=0, unsubscribe;
    function close() { generation++; unsubscribe?.(); unsubscribe=null; }
    async function open(root) {
        const token=++generation;
        document.title='Career Mode | VentureEmpire';
        root.innerHTML='<section class="content-panel"><h1>Career Mode</h1><p role="status">Checking access…</p></section>';
        const panel=root.firstElementChild;
        const current=()=>generation===token && panel.isConnected;
        function stop(reason) {
            if (!current()) return;
            close();
            panel.innerHTML='<h1>Career Mode</h1><p>'+esc(reason)+'</p><a href="#dashboard">Back to dashboard</a>';
        }
        try {
            const store=await import('./js/wix/member-store.js');
            if (!current()) return;
            let id;
            const identity=()=>store.getMemberState().loggedIn && store.getMemberState().member?.id;
            unsubscribe=store.subscribeMember(()=>{ if (id && identity()!==id) stop('Session changed. Reopen Career Mode.'); });
            if (store.getMemberState().loading) {
                await new Promise(resolve=>{
                    const done=store.subscribeMember(state=>{
                        if (!state.loading) { done(); resolve(); }
                    });
                });
            }
            if (!current()) return;
            id=identity();
            const team=Multiplayer.active;
            async function permitted() {
                if (!id || identity()!==id || !current()) return false;
                const access=await ExpansionAccess.check(true);
                if (access.developer.includes('careers') && (team || !await ExpansionAccess.verifyDeveloper())) return false;
                return current() && id===identity() && ExpansionAccess.has('careers') && (!team || access.team.includes('careers'));
            }
            if (!await permitted()) return stop(team?'Careers requires a verified owner in this team.':'Sign in with verified Careers access to play. Purchases are coming soon.');
            const storage=team?null:PRACTICE?sessionStorage:localStorage;
            const key='ventureEmpire.career.v1.'+id+(PRACTICE?'.practice':'');
            const read=()=>team?JSON.stringify(game.strategy.careerMode):storage.getItem(key);
            let raw=read(), c=raw?JSON.parse(raw):fresh();
            if (c.version!==1) return stop('Unrecognised career save. Your data has been preserved.');
            const levels=sim.strategyAPI.careerLevels;
            const groups=[...new Set(sim.careers.map(item=>item.group))];
            const button=(name,label,arg='')=>`<button type="button" class="secondary-button" data-career="${name}" data-arg="${arg}">${esc(label)}</button>`;
            const field=name=>panel.querySelector('#career-'+name);
            const select=(name,label,list,selected)=>`<label>${label}<select id="career-${name}">${list.map((x,i)=>`<option value="${i}" ${i===selected?'selected':''}>${esc(x)}</option>`).join('')}</select></label>`;
            let group=0, query='', role=0, type='career-001';
            function results() {
                const items=sim.careers.filter(x=>(!group||x.group===groups[group-1])&&x.name.toLowerCase().includes(query.toLowerCase()));
                if (!items.some(x=>x.id===type)) type=items[0]?.id;
                field('types').innerHTML=items.map(x=>`<option value="${x.id}" ${type===x.id?'selected':''}>${esc(x.name)}</option>`).join('');
                field('count').textContent=items.length+' of 200 business types';
                const item=items.find(x=>x.id===type);
                field('jobs').innerHTML=!item?'Try another search.':firms.map((firm,i)=>{
                    const v=vacancy(item,role,i,c.level);
                    return `<article><h3>${esc(v.employer)}</h3><p>${esc(levels[c.level])} · ${esc(v.title)} · ${cash(v.salary)}/year</p>
                    <p>${conditions[i]} · ${skills[v.skill]} level ${v.required}</p>
                    ${c.job?.employer===v.employer && c.job.role===role?'Current job':c.skills[v.skill]>=v.required?button('apply','Apply',i):'Training required'}</article>`;
                }).join('');
            }
            function draw() {
                const j=c.job, d=c.department, a=c.application, g=c.company;
                panel.innerHTML=`<style>
                .career-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr));gap:1rem}
                .career-grid>*{min-width:0;overflow-wrap:anywhere}
                .career-grid article{background:#143831;border-radius:14px;padding:1rem;color:#fff}
                .career-grid :is(select,input,button){max-width:100%;margin:5px 4px 5px 0;white-space:normal}
                .career-grid label{display:block}
                </style>
                <p class="eyebrow">CAREERS · WEEK ${esc(c.week)}</p><h1>Career Mode</h1>
                <p>${team?'Shared team career · access only in this company':PRACTICE?'Practice · saved in this tab':'Personal career · saved in this browser for this account'}</p>
                <p role="status">${esc(c.report)}</p>
                <div class="career-grid"><article><h2>${cash(c.savings)} saved</h2>
                <p>Total earnings ${cash(c.income)} · simulated tax ${cash(c.tax)} · living costs ${cash(c.expenses)} · training ${cash(c.fees)}</p>
                <p>${esc(c.experience)} weeks of experience</p></article>
                ${g?`<article><h2>${esc(g.name)}</h2><p>Trading week ${esc(g.week)} · company cash ${cash(g.money)} · ${esc(g.products[0].stock)} speakers in stock</p>
                <p>Restock up to 40 when possible and trade one week at your chosen price.</p>${[39,49,59].map(p=>button('trade','Sell at £'+p,p)).join('')}</article>`:`
                <article><h2>${j?esc(levels[c.level]+' · '+j.title):'Looking for work'}</h2>
                ${j?`<p>${esc(j.employer)} · ${cash(j.salary)}/year</p><p>Review in ${4-j.worked} weeks · target 70 productivity · next rank ${esc(levels[c.level+1]||'Top rank')} · ${skills[j.skill]} level ${Math.floor(Math.min(10,c.level+1)/3)}</p>`:''}
                <p>Living costs £260/week · simulated tax 20%</p>
                ${button('week',j?'Work a week':'Advance one week','work')}
                ${j?button('week','Stretch assignment','stretch')+button('week','Unpaid leave','leave')+'<p>Stretch work raises productivity unless you are training.</p>':''}</article>
                <article><h2>Qualifications</h2>
                ${select('skill','Course',skills.map((s,i)=>s+' · level '+c.skills[i]),j?.skill)}
                ${c.training?esc(skills[c.training.skill]+' · '+c.training.left+' weeks left'):c.savings>=400?button('train','Train · £400 · 2 weeks'):'Save £400 to train.'}</article>
                ${d?`<article><h2>Department report</h2><p>${esc(d.staff)} staff · ${cash(d.budget)} remaining · £2,000 per review · performance ${esc(d.performance)}/100</p>
                ${button('hire','Recruit · £1,000')}<p>Weekly spend ${cash(d.allocate)}</p>${[0,250,500].map(x=>button('budget','£'+x,x)).join('')}
                <p>Objective ${esc(d.target)}</p>${[70,85].map(x=>button('target','Target '+x,x)).join('')}</article>`:''}
                <article><h2>Start a company</h2><p>Invest £10,000 from savings and leave your job. Your experience adds up to 10 reputation points. Launch a speaker business with £2,000 development costs.</p>
                ${j&&!c.training&&c.savings>=10000?'<label>Company name<input id="career-name" maxlength="40"></label>'+button('found','Invest £10,000 and resign'):'Requires employment, completed coursework and sufficient savings.'}</article>`}</div>
                <h2>Achievements</h2><p>${esc(c.badges.join(' · ')||'Accept an offer to earn First Job.')}</p>
                ${g?'':a?`<div class="career-grid"><article><h2>${esc(a.employer)} · ${esc(a.title)}</h2>
                ${a.stage==='interview'?`<p>Interview · Which strength would you demonstrate for this role?</p>${[...new Set([a.skill,(a.skill+3)%9,(a.skill+6)%9])].sort().map(i=>button('answer',skills[i],i)).join('')}`:
                `<p>Offer · ${cash(a.salary)}/year</p>${a.stage==='offer'?button('negotiate','Negotiate'):''}${button('accept',j?'Change employer':'Accept job')}`}
                ${button('cancel','Withdraw')}</article></div>`:`<h2>Vacancies</h2><div class="career-grid"><label>Search<input type="search" id="career-search" value="${esc(query)}"></label>
                ${select('group','Industry',['All groups',...groups],group)}<label>Business type<select id="career-types"></select></label>
                ${select('role','Department',roles,role)}</div><p id="career-count"></p><div class="career-grid" id="career-jobs"></div>`}
                <details><summary>Promotion path</summary>${levels.map(esc).join(' → ')}</details>`;
                if (field('jobs')) results();
            }
            panel.oninput=e=>{
                if (e.target===field('search')) query=e.target.value;
                else if (e.target===field('group')) group=+e.target.value;
                else if (e.target===field('role')) role=+e.target.value;
                else if (e.target===field('types')) type=e.target.value;
                else return;
                results();
            };
            panel.onclick=async e=>{
                const b=e.target.closest('button[data-career]');
                if (!b || panel.inert || !current()) return;
                const action=b.dataset.career, val=b.dataset.arg;
                const arg=action==='apply'?{id:type,role,firm:+val}:action==='train'?+field('skill').value:
                    action==='found'?field('name').value:action==='week'?val:+val;
                panel.inert=true;
                try {
                    if (!await permitted()) return stop('Access expired. Reopen Career Mode.');
                    if (read()!==raw) return stop('Another session saved first. Reopen Career Mode.');
                    const next=structuredClone(c);
                    if (!act(next,action,arg,sim)) {
                        panel.querySelector('[role=status]').textContent='Check your funds, company name or eligibility.';
                        return;
                    }
                    if (team) {
                        const previous=game.strategy.careerMode;
                        game.strategy.careerMode=next;
                        if (!Multiplayer.save()) { game.strategy.careerMode=previous; return stop('Team is syncing. Reopen Career Mode.'); }
                    } else storage.setItem(key,JSON.stringify(next));
                    c=next;
                    raw=JSON.stringify(c);
                    draw();
                    if (['apply','answer','negotiate'].includes(action)&&c.application) panel.querySelector('[data-career="cancel"]').scrollIntoView({block:'center'});
                    else panel.scrollIntoView({block:'start'});
                } catch { stop('Could not confirm this change. Reopen Career Mode to check your save.'); }
                finally { panel.inert=false; }
            };
            draw();
        } catch { stop('Career Mode could not load. Check your session and browser storage.'); }
    }
    return {open,close,fresh,act,vacancy};
})();
if (typeof module!=='undefined') module.exports=CareerMode;
