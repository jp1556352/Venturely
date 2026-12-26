'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sim=require('../simulation');
const {fresh,act,vacancy}=require('../career');
const run=(c,a,v)=>act(c,a,v,sim);
const apply=(c,firm=0)=>run(c,'apply',{id:'career-001',role:0,firm});
function employee(firm=0) {
    const c=fresh();
    assert.ok(apply(c,firm));
    assert.ok(run(c,'answer',1));
    assert.ok(run(c,'accept'));
    return c;
}
test('All 20 groups supply ten unique businesses with vacancies across eleven departments',()=>{
    const groups=Object.groupBy(sim.careers,x=>x.group);
    assert.equal(Object.keys(groups).length,20);
    for(const items of Object.values(groups)) assert.equal(new Set(items.map(x=>x.name)).size,10);
    assert.ok(sim.careers.slice(130,140).every(x=>x.group==='Digital products'));
    for(const item of sim.careers) for(let r=0;r<11;r++){
        const job=vacancy(item,r,0,0);
        assert.ok(job.title && job.employer.includes(item.name));
        assert.ok(vacancy(item,r,1,1).salary>job.salary);
    }
});
test('A failed interview retains employment and an offer can only be negotiated once',()=>{
    const c=employee(),old=c.job;
    apply(c,1);run(c,'answer',0);
    assert.equal(c.job,old);
    apply(c,1);run(c,'answer',1);
    const salary=c.application.salary;
    assert.ok(run(c,'negotiate'));
    assert.ok(c.application.salary>salary);
    assert.equal(run(c,'negotiate'),false);
    run(c,'accept');
    assert.equal(c.job.firm,1);
});
test('Two weeks of study charge once and keep personal accounts separate across reload',()=>{
    let c=employee();
    run(c,'train',1);
    assert.equal(run(c,'train',2),false);
    run(c,'week','work');
    assert.equal(c.skills[1],0);
    c=JSON.parse(JSON.stringify(c));
    run(c,'week','work');
    assert.equal(c.skills[1],1);
    assert.equal(c.savings,1500+c.income-c.tax-520-400);
});
test('Reviews, management, CEO, savings-funded start-up and trading survive reload',()=>{
    const c=employee();
    assert.equal(run(c,'found','Early'),false);
    for(let i=0;i<40;i++){
        if(i%10===0) run(c,'train',1);
        if(i===24){
            assert.ok(run(c,'hire'));
            assert.equal(c.department.budget,3000);
        }
        run(c,'week','work');
    }
    assert.equal(c.level,10);
    const before=c.savings;
    assert.ok(run(c,'found','Newco'));
    assert.equal(c.savings,before-10000);
    assert.equal(c.company.money,8000);
    assert.equal(new Set(c.badges).size,7);
    const g=sim.migrate({name:'Original',money:50000,products:[],strategy:{careerMode:c}});
    const saved=sim.migrate(JSON.parse(JSON.stringify(g)));
    assert.ok(run(saved.strategy.careerMode,'trade',49));
    assert.equal(saved.strategy.careerMode.company.week,2);
    assert.equal(saved.money,50000);
    assert.equal(saved.products.length,0);
});
test('Restructuring after missed objectives leaves experience and savings intact',()=>{
    const c=employee(2);
    run(c,'week','work');
    for(let i=0;i<3;i++)run(c,'week','leave');
    assert.equal(c.job,null);
    assert.equal(c.experience,1);
    assert.ok(c.savings>0);
});
test('Career screen checks access before saving, reloads, and hides progress on sign-out',async()=>{
    const vm=require('node:vm');
    const source=require('node:fs').readFileSync(require.resolve('../career'),'utf8')
        .replace("await import('./js/wix/member-store.js')",'mockStore');
    let allowed=true, listener, member='member';
    const data=new Map();
    const panel={isConnected:true,scrollIntoView(){},querySelector(selector){
        return selector==='#career-jobs' && !this.innerHTML.includes('career-jobs')?null:{scrollIntoView(){}};
    }};
    const ctx={module:{},structuredClone,sim,document:{},esc:String,cash:String,PRACTICE:false,
        localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
        mockStore:{getMemberState:()=>({loggedIn:!!member,member:{id:member}}),subscribeMember(fn){listener=fn;return ()=>{};}},
        Multiplayer:{active:false},ExpansionAccess:{check:async()=>({developer:[],owned:['careers']}),has:()=>allowed}};
    vm.runInNewContext(source,ctx);
    const mode=ctx.module.exports;
    const open=()=>mode.open({firstElementChild:panel});
    const click=(career,arg)=>panel.onclick({target:{closest:()=>({dataset:{career,arg}})}});
    await open();
    assert.match(panel.innerHTML,/Vacancies/);
    await click('apply','0');
    assert.match(panel.innerHTML,/Interview/);
    await click('answer','1');
    await click('accept','');
    await click('week','work');
    mode.close();
    await open();
    assert.match(panel.innerHTML,/First Job/);
    const before=[...data.values()][0];
    allowed=false;
    await click('week','work');
    assert.equal([...data.values()][0],before);
    assert.doesNotMatch(panel.innerHTML,/First Job/);
    allowed=true;
    await open();
    member=null;
    listener();
    assert.match(panel.innerHTML,/Session changed/);
});

test('Team Careers uses only the team save, with no personal grant or browser storage',async()=>{
    const vm=require('node:vm');
    const source=require('node:fs').readFileSync(require.resolve('../career'),'utf8')
        .replace("await import('./js/wix/member-store.js')",'mockStore');
    const panel={isConnected:true,scrollIntoView(){},querySelector(selector){
        return selector==='#career-jobs' && !this.innerHTML.includes('career-jobs')?null:{scrollIntoView(){}};
    }};
    let allowed=true, writes=0;
    const ctx={module:{},structuredClone,sim,document:{},esc:String,cash:String,PRACTICE:false,game:{strategy:{}},
        mockStore:{getMemberState:()=>({loggedIn:true,member:{id:'guest'}}),subscribeMember:()=>()=>{}},
        Multiplayer:{active:true,save(){writes++;return true;}},
        ExpansionAccess:{check:async()=>({developer:[],owned:[],team:allowed?['careers']:[]}),has:()=>allowed}};
    vm.runInNewContext(source,ctx);
    await ctx.module.exports.open({firstElementChild:panel});
    assert.match(panel.innerHTML,/Vacancies/);
    await panel.onclick({target:{closest:()=>({dataset:{career:'apply',arg:'0'}})}});
    assert.equal(writes,1);
    assert.equal(ctx.game.strategy.careerMode.application.stage,'interview');
    allowed=false;
    await panel.onclick({target:{closest:()=>({dataset:{career:'answer',arg:'1'}})}});
    assert.equal(writes,1);
    assert.match(panel.innerHTML,/Access expired/);
});
