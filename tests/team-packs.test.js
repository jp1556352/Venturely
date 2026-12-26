'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync, mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {execFileSync} = require('node:child_process');
const sim = require('../simulation');
const read = name => readFileSync(join(__dirname,'..','supabase',name),'utf8');
const migration = read('migrations/20261226120000_ventureempire_team_expansion_sharing.sql');

test('Team save guard covers every regional location and empty save default',()=>{
    const map = JSON.parse(migration.match(/cities constant jsonb := '(.*)'::jsonb/)[1].replaceAll("''","'"));
    assert.deepEqual(map,Object.fromEntries(sim.regionalCities.map(c=>[c.name,c.locationId])));
    const defaults = sim.migrate({products:[]}).strategy;
    for(const r of sim.expansionRegions)
        assert.ok(migration.includes("('"+r.id+"','"+r.saveKey+"','[]'::jsonb)"));
    for(const key of ['career','careerMode','industrial','corporate','financial','antarctica'])
        assert.ok(migration.includes(",'"+key+"','"+JSON.stringify(defaults[key]??null)+"'::jsonb)"));
});

// On the Ubuntu CI runner, replay the SQL against a private disposable cluster.
// Nothing is fetched from production. Developers with PostgreSQL can run it too.
if (process.env.GITHUB_ACTIONS==='true' || process.env.VE_POSTGRES_TEST==='1') {
    test('PostgreSQL isolates shared packs, keeps the grant one-off and freezes revoked progress',()=>{
        const dir=mkdtempSync(join(tmpdir(),'ve-pg-'));
        const bin=execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim();
        const data=join(dir,'data');
        const run=(cmd,args,options={})=>execFileSync(join(bin,cmd),args,{encoding:'utf8',timeout:30000,...options});
        let started=false;
        try {
            run('initdb',['-D',data,'-U','postgres','--auth-local=trust','--auth-host=reject','--no-sync','-E','UTF8']);
            run('pg_ctl',['-D',data,'-l',join(dir,'postgres.log'),'-o',"-c listen_addresses='' -k "+dir,'-w','start']);
            started=true;
            const sql=input=>run('psql',['-X','-h',dir,'-d','postgres','-U','postgres','-v','ON_ERROR_STOP=1'],{input});
            sql(`create role anon; create role authenticated; create role service_role bypassrls;
                create schema ve_private;
                create table ve_private.rooms(secret bytea primary key,rev bigint default 1,
                    company jsonb not null,touched timestamptz default now());`);
            for (const file of ['20261222133701_ventureempire_account_team_members',
                '20261223114614_ventureempire_anonymous_company_delete_vote',
                '20261223115319_ventureempire_direct_invites_and_join_capital',
                '20261224010000_ventureempire_expansion_access']) sql(read('migrations/'+file+'.sql'));
            sql(migration);
            assert.match(sql(read('tests/team_expansion_sharing.sql')),/Scoped sharing and rollback passed/);
            const game=sim.migrate({name:'HQ-MP',products:[],cities:['Amesbury'],money:2000000});
            const quote=o=>"'"+JSON.stringify(o).replaceAll("'","''")+"'::jsonb";
            const bare=quote(game);
            assert.ok(sim.strategyAPI.enterExpansionCity(game,'asia','tokyo',true));
            const tokyo=quote(game);
            assert.ok(sim.swapLocation(game,'Tokyo'));
            const active=quote(game);
            assert.ok(sim.swapLocation(game,'Amesbury'));
            const swapped=quote(game);
            const permits=(a,b,packs='array[]::text[]')=>sql("select ve_private.team_pack_change_allowed("+a+","+b+","+packs+") as ok;").includes(' t\n');
            assert.equal(permits("'{}'::jsonb",bare),true);
            assert.equal(permits(bare,tokyo),false);
            assert.equal(permits(bare,tokyo,"array['asia']"),true);
            assert.equal(permits(tokyo,active),false);
            assert.equal(permits(active,swapped),true);
            game.otherLocations['asia:tokyo'].money+=5;
            assert.equal(permits(swapped,quote(game)),false);
        } finally {
            if(started) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
            rmSync(dir,{recursive:true,force:true});
        }
    });
}

test('Suspension stops weekly trading, salary, interest, new branches and transfers without losing assets',()=>{
    const game=sim.migrate({name:'Team-MP',industry:'Technology',cities:['Amesbury'],money:2e6,products:[]});
    const api=sim.strategyAPI;
    assert.ok(api.enterAsiaCity(game,'tokyo',true));
    assert.ok(api.startCareer(game));
    assert.ok(api.applyCareerJob(game,'Operations',26000,'Workshop'));
    assert.ok(api.depositFinancialCash(game,500,1));
    const packs=new Set();
    const paused=sim.migrate(JSON.parse(JSON.stringify(game)),id=>packs.has(id));
    const before=JSON.stringify(paused.otherLocations['asia:tokyo']);
    const salary=paused.strategy.career.savings;
    assert.equal(sim.transfer(paused,'branch',100,'Tokyo'),false);
    assert.equal(sim.swapLocation(paused,'Tokyo'),false);
    assert.equal(api.enterEuropeCity(paused,'paris',true),false);
    assert.equal(api.claimCorporateGrant(paused,true),false);
    assert.ok(sim.advance(paused,()=>0.5));
    assert.equal(JSON.stringify(paused.otherLocations['asia:tokyo']),before);
    assert.equal(paused.strategy.career.savings,salary);
    assert.equal(paused.strategy.financial.deposits[0].weeks,1);
    for(const p of ['asia','financial-district','careers'])packs.add(p);
    assert.ok(sim.advance(paused,()=>0.5));
    assert.ok(paused.strategy.career.savings>salary);
    assert.equal(paused.strategy.financial.deposits.length,0);
    assert.ok(sim.swapLocation(paused,'Tokyo'));
    packs.clear();
    assert.equal(sim.advance(paused),null);
    assert.ok(sim.swapLocation(paused,'Amesbury'));
});

test('The personal endpoint ignores room and identity claims and cannot return team packs',async()=>{
    const vm=require('node:vm');
    const member='22222222-2222-4222-8222-222222222222';
    let handler,role='VISITOR',request;
    const Deno={serve:fn=>{handler=fn;},env:{get:key=>({
        SUPABASE_URL:'https://test.invalid', SUPABASE_SERVICE_ROLE_KEY:'synthetic'
    })[key]}};
    const fetch=async(url,options)=>{
        if(url.endsWith('/token-info'))return Response.json({
            active:true,subjectType:role,exp:Date.now()/1000+600,
            clientId:'7a91fed0-08bf-4a27-be69-041817c0d435',siteId:'a1eaf766-b665-44fb-9c74-2267b7de8dea'
        });
        if(url.endsWith('/members/my'))return Response.json({member:{id:member}});
        assert.equal(url,'https://test.invalid/rest/v1/rpc/ve_expansion_access');
        request=JSON.parse(options.body);
        return Response.json({owned:['asia'],test:[],teamPacks:['careers']});
    };
    vm.runInNewContext(read('functions/ve-expansion-access/index.js'),{Deno,fetch,Response,AbortSignal});
    const send=()=>handler(new Request('https://test.invalid/',{method:'POST',
        headers:{origin:'https://jp1556352.github.io','x-wix-token':'synthetic'},
        body:JSON.stringify({action:'access',room:'unrelated',member:'someone-else',p_include_test:true})}));
    assert.equal((await send()).status,401);
    assert.equal(request,undefined);
    role='MEMBER';
    assert.deepEqual(await (await send()).json(),{owned:['asia'],test:[]});
    assert.deepEqual(request,{p_member:member,p_include_test:false});
});
