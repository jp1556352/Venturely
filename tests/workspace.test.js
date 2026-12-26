'use strict';

// Exercise the shipped scripts and their event handlers with in-memory browser APIs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = source('index.html');
const realKey = 'venturelyBusiness';

function storage() {
    const data = new Map();
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key)
    };
}

function workspace({ localStorage = storage(), sessionStorage = storage(), practice = false, search = '', supabase, teamApi, teamFetch } = {}) {
    const nodes = new Map();
    const get = id => nodes.get(id);
    function create(id) {
        const el = {
            id, value: '', textContent: '', events: {}, dataset: {}, style: {}, isConnected: true, contains() { return false; },
            addEventListener(name, fn) { this.events[name] = fn; },
            querySelector: name => get(name), focus() {},
            querySelectorAll: () => [], setAttribute() {}, removeAttribute() {}, append() {}, replaceChildren() {},
            showModal() { this.open = true; }, close() { this.open = false; },
            set innerHTML(markup) {
                this.markup = markup;
                for (const match of markup.matchAll(/id="([^"]+)"/g)) create(match[1]);
            },
            get innerHTML() { return this.markup; }
        };
        nodes.set(id, el);
        return el;
    }
    for (const match of html.matchAll(/id="([^"]+)"/g)) create(match[1]);
    for (const [attribute] of html.matchAll(/data-cloud-[a-z-]+/g)) create('[' + attribute + ']');
    for (const id of ['h1', 'form', '.sidebar nav']) create(id);
    const location = { hash: '', search: practice ? '?practice=1' : search, pathname: '/Venturely/', protocol: 'https:', href: 'https://jp1556352.github.io/Venturely/' };
    location.assign = url => { location.assigned = url; };
    location.replace = url => { location.assigned = url; };
    const handlers = {};
    const window = { localStorage, sessionStorage, supabase, addEventListener(event,fn) {
        (handlers[event] ??= []).push(fn);
    }, emit(event,data) {for (const f of handlers[event] || []) f(data);}, scrollTo() {} };
    const routeTo = (_, __, url) => { location.hash = new URL(url, 'https://example.test').hash; };
    const context = vm.createContext({
        URL, Blob, URLSearchParams, location, window, sessionStorage, crypto: require('node:crypto').webcrypto, AbortSignal, AbortController, fetch: teamFetch, __testWixClient: teamApi, setTimeout, clearTimeout, setInterval(fn,ms) { if(ms===4000) window.pollCompany=fn; return 1; }, clearInterval() {}, queueMicrotask: teamApi ? queueMicrotask : () => {}, history: { pushState: routeTo, replaceState: routeTo },
        document: { addEventListener() {}, getElementById: get, querySelector: get, querySelectorAll: () => [], createElement: name => create(name) }
    });
    for (const [, file] of html.matchAll(/<script src="([^"?]+)(?:\?[^"]+)?"/g)) {
        const script = source(file);
        // Replace only the Wix module import with a test account adapter; run the actual cooperative UI and transport.
        vm.runInContext(teamApi && file === 'coop.js' ? script.replaceAll("import('./js/wix/client.js')", '__testWixClient()') : script, context);
    }
    const screen = get('screen');
    function click(action, id) {
        assert.ok(screen.innerHTML.includes('data-action="' + action + '"'), 'Missing button ' + action);
        screen.events.click({ target: { closest: () => ({ dataset: { action, id } }) } });
    }
    function form(name, values) {
        assert.match(name.startsWith('match') && teamApi ? get('teamLobbyData').innerHTML : screen.innerHTML, new RegExp('id="' + name + '"'));
        for (const [id, value] of Object.entries(values)) get(id).value = String(value);
        screen.events.submit({ preventDefault() {}, target: get(name) });
    }
    function advance(plan = 'standard') {
        click('advance');
        assert.ok(get('dialog').open);
        get('form').onsubmit({ preventDefault() {}, submitter: { value: plan } });
    }
    const go = route => vm.runInContext('navigate(' + JSON.stringify(route) + ')', context);
    const confirm = () => get('form').onsubmit({ preventDefault() {} });
    const game = () => JSON.parse(vm.runInContext('JSON.stringify(game)', context));
    return { screen, get, click, go, form, confirm, game, advance, location, run: code => vm.runInContext(code, context) };
}

function createCompany(ui) {
    ui.click('create');
    ui.form('create', { companyName: 'A <b>name</b>', city: 'Amesbury', industry: 'Technology', description: 'Computers' });
}

function launch(ui) {
    ui.form('launch', {
        productName: 'A1', productCategory: 'Electronics', productDescription: '<strong>speaker</strong>',
        developmentCost: 5000, unitCost: 20, sellingPrice: 49
    });
}

test('an existing company can play Black Friday and see the calendar roll into New Year', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({
        week: 99, name: 'Orbit', industry: 'Technology', money: 50000, cities: ['Amesbury'],
        products: [{ name: 'Speaker', price: 30, unitCost: 5, developmentCost: 1000 }]
    }));
    const ui = workspace({ localStorage });
    assert.match(ui.screen.innerHTML, /YEAR 2, WEEK 47/);
    assert.match(ui.screen.innerHTML, /Black Friday/);
    ui.click('advance');
    assert.match(ui.get('dialog').innerHTML, /value="black-friday-50"/);
+    ui.get('form').onsubmit({ preventDefault() {}, submitter: { value: 'black-friday-50' } });
    assert.equal(ui.game().lastWeek.revenue, ui.game().lastWeek.sold * 15);
    assert.equal(ui.game().products[0].price, 30);
    for (let i = 0; i < 5; i++) ui.advance();
    const reopened = workspace({ localStorage });
    assert.match(reopened.screen.innerHTML, /YEAR 3, WEEK 1/);
    assert.equal(reopened.game().week, 105);
});

test('sign-in has its own route and leaves the saved company intact', () => {
    const localStorage = storage();
    const ui = workspace({ localStorage });
    createCompany(ui);
    const before = localStorage.getItem(realKey);
    ui.go('sign-in');
    assert.equal(ui.get('accountPage').hidden, false);
    assert.equal(ui.screen.hidden, true);
    ui.go('dashboard');
    assert.equal(ui.get('accountPage').hidden, true);
    assert.equal(ui.screen.hidden, false);
    assert.equal(localStorage.getItem(realKey), before);
});

test('Warehouse edits the selected product beside batch controls and restocks it after the freeze', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({
        week: 15, name: 'Orbit', industry: 'Technology', money: 50000, cities: ['Amesbury'],
        products: [
            { name: 'Speaker', price: 1000, unitCost: 5, developmentCost: 1000 },
            { name: 'Scanner', price: 1000, unitCost: 8, developmentCost: 1000 }
        ]
    }));
    const ui = workspace({ localStorage });
    ui.go('warehouse');
    assert.match(ui.screen.innerHTML, /Tax year purchase freeze/);
    ui.click('warehouse-upgrade');
    assert.equal(ui.game().warehouses, 0);
    ui.click('manage-restock', ui.game().products[1].id);
    assert.equal(ui.get('batchItem').value, '1');
    assert.match(ui.get('restockEditor').innerHTML, /Scanner/);
    ui.go('warehouse');
    assert.match(ui.screen.innerHTML, /<option value="1" selected>/);
    ui.form('restock-1', { 'restockThreshold-1': 0, 'restockQuantity-1': 25 });
    assert.match(ui.screen.innerHTML, /Auto-restock · On/);
    assert.equal(ui.game().products[0].autoRestock, null);
    for (let i = 0; i < 3; i++) ui.advance();
    assert.equal(ui.game().products[1].stock, 0);
    assert.doesNotMatch(ui.screen.innerHTML, /Tax year purchase freeze/);
    ui.advance();
    assert.equal(ui.game().products[1].stock, 25);
    ui.go('warehouse');
    ui.click('stop-restock', ui.game().products[1].id);
    assert.equal(ui.game().products[1].autoRestock, null);
});

test('an old email link still opens the account page without removing progress', () => {
    const ui = workspace({search:'?code=test'});
    assert.equal(ui.get('accountPage').hidden, false);
});

test('scripts boot from the HTML, handle company setup, escape user text and render every linked section', () => {
    const ui = workspace();
    createCompany(ui);
    launch(ui);
    assert.match(ui.screen.innerHTML, /&lt;strong&gt;speaker/);
    const pages = [...html.matchAll(/data-page="(\w+)"/g)].map(m => m[1]);
    assert.equal(pages.length, 14);
    assert.ok(pages.includes('stocks'));
    assert.ok(pages.includes('multiplayer'));
    assert.ok(pages.includes('market'));
    assert.ok(pages.includes('locations'));
    for (const page of pages) {
        ui.go(page);
        assert.match(ui.screen.innerHTML, /<h1(?: | >|>)/);
        assert.doesNotMatch(ui.screen.innerHTML, /NaN|undefined|<b>name<|<strong>speaker|\\n/);
    }
    ui.go('competition');
    assert.match(ui.screen.innerHTML, /Northstar Group/);
    assert.match(ui.screen.innerHTML, /A &lt;b&gt;name/);
});

test('controls change only the selected product or employee after confirmation', () => {
    const ui = workspace();
    createCompany(ui);
    launch(ui);
    const id = ui.game().products[0].id;
    ui.click('edit-price', id);
    ui.get('newPrice').value = '0.001';
    ui.confirm();
    assert.equal(ui.game().products[0].price, 49);
    ui.get('newPrice').value = '45.10';
    ui.confirm();
    assert.equal(ui.game().products[0].price, 45.1);
    ui.click('toggle-product', id);
    ui.advance();
    assert.equal(ui.game().lastWeek.sold, 0);
    ui.go('products');
    ui.click('toggle-product', id);
    ui.go('marketing');
    ui.form('campaign', { campaignName: 'Summer', campaignBudget: 1000, campaignChannel: 'Social media' });
    ui.go('employees');
    ui.form('hire', { employeeName: 'Jo', employeeRole: 'Sales', employeeSalary: 450 });
    ui.advance();
    assert.equal(ui.game().lastWeek.wages, 450);
    assert.equal(ui.game().campaigns[0].weeksRemaining, 3);
    assert.ok(ui.game().lastWeek.sold > 0);
    ui.go('employees');
    ui.click('fire', ui.game().employees[0].id);
    ui.confirm();
    assert.equal(ui.game().employees.length, 0);
    ui.go('business');
    assert.match(ui.screen.innerHTML, /Amesbury/);
    assert.doesNotMatch(ui.screen.innerHTML, /branchCity|swap-location|enter-country/);
    assert.equal(ui.get('locationLock').hidden, false);
    ui.go('locations');
    assert.match(ui.screen.innerHTML, /UK branches.*?Locked/s);
    assert.match(ui.screen.innerHTML, /Overseas.*?Locked/s);
    assert.match(ui.screen.innerHTML, /£500k/);
    assert.match(ui.screen.innerHTML, /£1m/);
    assert.doesNotMatch(ui.screen.innerHTML, /branchCity|transferAmount|data-action="(expand|swap-location|enter-country)"/);
    ui.go('achievements');
    assert.match(ui.screen.innerHTML, /£500k valuation to open UK branches/);
    assert.match(ui.screen.innerHTML, /£1m valuation to enter overseas markets/);
});

test('setup requires a city from the UK list and saves the chosen HQ', () => {
    const ui = workspace();
    ui.click('create');
    assert.match(ui.screen.innerHTML, /<option>Amesbury<\/option>/);
    const fields = { companyName:'NovaTech', industry:'Technology', description:'Computers' };
    for (const city of ['', 'Paris']) {
        ui.form('create', {...fields, city});
        assert.equal(ui.game(), null);
        assert.match(ui.get('errorMessage').textContent, /Choose a UK city/);
    }
    ui.form('create', {...fields, city:'Amesbury'});
    assert.deepEqual(ui.game().cities, ['Amesbury']);
});

test('choose a new city, cancel or confirm it, then reload', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({ products:[], money:500000, cities:['Amesbury'] }));
    const ui = workspace({localStorage});
    ui.go('locations');
    assert.equal(ui.get('locationLock').hidden, true);
    assert.match(ui.screen.innerHTML, /Overseas.*?Locked/s);
    assert.doesNotMatch(ui.screen.innerHTML, /newCountry|swap-location/);
    assert.doesNotMatch(ui.screen.innerHTML, /<option>Amesbury<\/option>/);
    ui.get('branchCity').value = 'Manchester';
    ui.click('expand');
    ui.get('cancel').onclick();
    assert.equal(ui.game().expansions, 0);
    ui.click('expand');
    ui.confirm();
    assert.equal(ui.game().expansions, 1);
    assert.equal(ui.game().activeLocation, 'Amesbury');
    assert.match(ui.screen.innerHTML, /Swap location/);
    assert.deepEqual(workspace({localStorage}).game().cities, ['Amesbury','Manchester']);
    assert.match(ui.screen.innerHTML, /data-action="expand"/);
    assert.doesNotMatch(ui.screen.innerHTML, /<option>Manchester<\/option>/);
});

test('practice survives a fresh tab but cannot read, replace or reset the normal company', () => {
    const localStorage = storage(), sessionStorage = storage();
    const original = JSON.stringify({ products: [], name: 'Real company' });
    localStorage.setItem(realKey, original);
    const args = { localStorage, sessionStorage, practice: true };
    const ui = workspace(args);
    assert.equal(ui.game(), null);
    createCompany(ui);
    launch(ui);
    const next = workspace({...args, sessionStorage:storage()});
    assert.deepEqual(next.game(), ui.game());
    next.go('business');
    next.click('reset');
    next.get('cancel').onclick();
    assert.ok(next.game());
    next.click('reset');
    next.confirm();
    assert.equal(workspace(args).game(), null);
    assert.equal(localStorage.getItem(realKey), original);
});

test('damaged data is kept until reset and storage failures remain visible', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, '{broken');
    const ui = workspace({ localStorage });
    assert.match(ui.screen.innerHTML, /Save could not be read/);
    assert.equal(localStorage.getItem(realKey), '{broken');
    ui.click('reset');
    ui.confirm();
    assert.equal(localStorage.getItem(realKey), null);
    localStorage.setItem = () => { throw new Error('quota'); };
    createCompany(ui);
    assert.match(ui.get('saveWarning').textContent, /unsaved/);
    assert.equal(ui.get('saveWarning').hidden, false);
});

test('another tab cannot silently overwrite newer progress', () => {
    const localStorage = storage();
    const first = workspace({ localStorage });
    const other = workspace({ localStorage });
    createCompany(first);
    launch(first);
    createCompany(other);
    assert.match(other.get('saveWarning').textContent, /another tab/);
    assert.deepEqual(workspace({ localStorage }).game(), first.game());
});

test('Finances links directly to a CSV of the current save and releases it on navigation', async () => {
    const { resolveObjectURL } = require('node:buffer');
    const ui = workspace();
    createCompany(ui);
    launch(ui);
    ui.advance();
    ui.go('finances');
    const link = ui.screen.innerHTML.match(/href="(blob:[^"]+)" download="([^"]+)"/);
    assert.ok(link);
    assert.ok(link[2].endsWith('-transactions.csv'));
    const csv = resolveObjectURL(link[1]);
    assert.equal(csv.type, 'text/csv;charset=utf-8');
    assert.equal(await csv.text(), require('../simulation').exportCSV(ui.game()));
    ui.go('products');
    assert.equal(resolveObjectURL(link[1]), undefined);
});

test('weekly changes need a choice and cancelling a plan does not spend money or advance time', () => {
    const ui=workspace();
    createCompany(ui);launch(ui);
    const before=ui.game();
    ui.click('advance');
    assert.match(ui.get('dialog').innerHTML,/Run a flash sale/);
    ui.get('cancel').onclick();
    assert.deepEqual(ui.game(),before);
    ui.advance('outreach');
    assert.equal(ui.game().week,2);
    assert.equal(ui.game().history[0].expenses,5250+ui.game().lastWeek.production);
    assert.ok(ui.game().lastWeek.news.some(n=>n.includes('launch event')));
});

test('new controls manufacture stock, develop a product, promote staff, service a loan and show charts', () => {
    const ui=workspace();
    createCompany(ui); launch(ui);
    const id = ui.game().products[0].id;
    ui.click('research',id);ui.confirm();
    ui.go('warehouse');
    ui.form('batch',{batchItem:0,batchSize:50});
    assert.equal(ui.game().products[0].stock,50);
    ui.click('stock-mode',id);
    ui.click('warehouse-upgrade');ui.confirm();
    assert.equal(ui.game().warehouses,1);
    ui.go('employees');
    ui.form('hire',{ employeeName: 'A',employeeRole:'Sales',employeeSalary:450 });
    const employee=ui.game().employees[0].id;
    ui.click('train',employee);ui.confirm();
    ui.click('promote',employee);ui.confirm();
    assert.equal(ui.game().employees[0].level,1);
    ui.go('finances');
    ui.form('loanApplication',{loanAmount:5000,loanWeeks:12,loanPurpose:'New equipment'});ui.confirm();
    assert.equal(ui.game().loan.balance,5000);
    ui.advance('sale');ui.advance();
    ui.go('finances');
    assert.match(ui.screen.innerHTML,/viewBox="0 0 1000 180"/);
    assert.match(ui.screen.innerHTML,/Loan interest/);
    ui.click('payoff');ui.confirm();
    assert.equal(ui.game().loan,null);
    ui.go('achievements');
    assert.match(ui.screen.innerHTML,/Stocked up/);
    assert.equal(ui.game().products[0].tier,1);
});

test('strategy controls render and investments, suppliers and contracts persist', () => {
    const ui=workspace();
    createCompany(ui);launch(ui);
    ui.go('strategy');
    assert.doesNotMatch(ui.screen.innerHTML,/International markets|strategy-country|enter-country/);
    ui.click('strategy-invest','0');ui.confirm();
    assert.equal(ui.game().strategy.ownership,90);
    ui.click('strategy-supplier','1');ui.confirm();
    ui.form('strategyOrder',{sProduct:0,sQty:25});
    assert.equal(ui.game().strategy.orders[0].quantity,25);
    ui.form('strategyBid',{cProduct:0,cOffer:0,cMarkup:1});
    assert.equal(ui.game().strategy.contracts[0].status,'Active');
    ui.go('strategy');
    assert.doesNotMatch(ui.screen.innerHTML,/branchCity|newCountry|swap-location/);
    ui.go('locations');
    assert.match(ui.screen.innerHTML, /Overseas.*?Locked.*?£1m/s);
    assert.doesNotMatch(ui.screen.innerHTML, /enter-country/);
});

test('international expansion controls work at £1m',()=>{
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({ products:[], money:1000000, cities:['Belfast'] }));
    const ui=workspace({localStorage});
    ui.go('locations');
    ui.click('enter-country','0');ui.confirm();
    assert.equal(ui.game().activeLocation,'Belfast');
    assert.equal(ui.get('swapTarget').value,'Ireland');
    assert.match(ui.screen.innerHTML, /<option value="Ireland">Ireland · Overseas branch<\/option>/);
    assert.match(ui.screen.innerHTML, /CONTINENT EXPANSIONS[\s\S]*?class="lock-label">Coming Soon/);
    ui.click('swap-location');
    assert.equal(ui.game().activeLocation,'Ireland');
    assert.equal(ui.game().money,50000);
    assert.equal(ui.game().restrictedCash,50000);
    assert.equal(workspace({localStorage}).game().activeLocation,'Ireland');
    assert.deepEqual(ui.game().strategy.countries,['Ireland']);
});

test('older companies can label existing locations before unlocking new ones', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({ products:[], money:67000, expansions:1 }));
    const ui = workspace({localStorage});
    ui.go('locations');
    for (const city of ['Glasgow', 'Amesbury']) {
        ui.get('branchCity').value = city;
        ui.click('name-location');
        ui.confirm();
    }
    assert.doesNotMatch(ui.screen.innerHTML, /data-action="(name-location|expand)"/);
    const saved = workspace({localStorage}).game();
    assert.equal(saved.money, 67000);
    assert.deepEqual(saved.cities, ['Glasgow','Amesbury']);
});

test('international preview and confirmation show the actual GBP quote and local product price', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({products:[{name:'One',price:73}], money:10000000,
        cities:['London'], strategy:{exchangeRates:{EUR:0.73,JPY:0.0045}}}));
    const ui=workspace({localStorage});
    ui.go('locations');
    assert.match(ui.screen.innerHTML,/1 EUR = £0.73/);
    const selectMarket = value => ui.screen.events.change({target: {id:'newCountry', value}});
    selectMarket('2');
    assert.match(ui.get('marketPreview').innerHTML,/1 JPY = £0.0045/);
    selectMarket('3');
    assert.match(ui.get('marketPreview').innerHTML,/1 EUR = £0.73/);
    selectMarket('0');
    assert.match(ui.get('marketPreview').innerHTML,/One at €100.00/);
    assert.match(ui.screen.innerHTML,/£15,242.40/);
    ui.click('enter-country','0');
    assert.match(ui.get('dialog').innerHTML,/£15,242.40/);
    ui.confirm();
    assert.equal(ui.game().money,9984757.60);
    assert.equal(workspace({localStorage}).game().strategy.exchangeRates.EUR,0.73);
});

test('only Swap location changes the workspace, including reports, strategy, funds and reloaded saves', () => {
    const localStorage = storage();
    localStorage.setItem(realKey, JSON.stringify({products:[], money:510000, cities:['Amesbury']}));
    const ui = workspace({localStorage});
    ui.go('new-product');
    launch(ui);
    assert.ok(ui.run('sim.manufacture(game, game.products[0], 10)'));
    ui.go('employees');
    ui.form('hire',{employeeName:'HQ hire',employeeRole:'Sales',employeeSalary:450});
    ui.go('locations');
    ui.get('branchCity').value = 'Leeds';
    ui.click('expand'); ui.confirm();
    ui.form('transfer',{transferAmount:10000, transferDirection:'deposit'});
    assert.equal(ui.game().sharedMoney,10000);
    ui.get('swapTarget').value = 'Leeds';
    ui.screen.events.change({target:ui.get('swapTarget')});
    assert.equal(ui.game().activeLocation,'Amesbury');
    ui.click('swap-location');
    assert.equal(ui.game().activeLocation,'Leeds');
    assert.equal(ui.game().money,50000);
    ui.form('transfer',{transferAmount:10001, transferDirection:'withdraw'});
    assert.match(ui.get('transferError').textContent,/10,000.00/);
    ui.form('transfer',{transferAmount:7500.50, transferDirection:'withdraw'});
    assert.equal(ui.game().money,57500.50);
    assert.equal(ui.game().sharedMoney,2499.50);
    for (const route of ['dashboard','products','warehouse','employees','strategy','finances','business']) {
        ui.go(route);
        assert.match(ui.screen.innerHTML,/Leeds/);
        assert.doesNotMatch(ui.screen.innerHTML,/HQ hire|data-action="swap-location"/);
    }
    assert.equal(ui.game().products.find(p=>p.name==='A1').stock,0);
    assert.equal(ui.game().products.find(p=>p.name==='A1').unitsSold,0);
    assert.equal(ui.game().employees.length,0);
    assert.equal(ui.game().otherLocations.Amesbury.products.find(p=>p.name==='A1').stock,10);
    ui.go('new-product');
    ui.form('launch',{productName:'Local item',productCategory:'Other',productDescription:'Local',
        developmentCost:500,unitCost:10,sellingPrice:30});
    ui.click('advance');
    assert.match(ui.get('dialog').innerHTML,/applies to all 2 locations/);
    ui.get('cancel').onclick();
    ui.advance('sale');
    const restored = workspace({localStorage});
    assert.equal(restored.game().activeLocation,'Leeds');
    assert.ok(restored.game().products.some(p=>p.name==='Local item'));
    restored.go('locations');
    restored.get('swapTarget').value='Amesbury';
    restored.click('swap-location');
    restored.go('products');
    assert.match(restored.screen.innerHTML,/Local item/);
    assert.match(restored.screen.innerHTML,/A1/);
    assert.equal(restored.game().employees[0].name,'HQ hire');
    assert.equal(restored.game().week,2);
    assert.ok(restored.game().lastWeek.news.some(n=>n.includes('flash sale')));
    assert.notEqual(restored.game().event,ui.game().event);
});

// Isolated backend double models the account service's membership and compare-and-swap
// contract. It never accesses a live room. Legacy turn links remain tested in match.test.js.
function teamService() {
    const rooms = new Map(), tokens = new Map();
    const roomId = '11111111-1111-4111-8111-111111111111';
    const response = (data,status=200)=>new Response(JSON.stringify(data),{status});
    const copy = value=>JSON.parse(JSON.stringify(value));
    function account(id) {
        const token='test-account-'+id;
        tokens.set(token,id);
        return {
            teamApi: async()=>({loadTokens:()=>({role:'member'}),accessToken:async()=>token}),
            teamFetch: async(url,opts)=>{
                if(url.endsWith('/ve-team-chat')) return response({error:'Chat not part of this test'},403);
                const who=tokens.get(opts.headers['x-wix-token']);
                if(!who)return response({error:'Sign in'},401);
                const b=JSON.parse(opts.body);
                if(b.action==='list')return response({teams:[...rooms.values()].filter(r=>r.members.has(who)).map(r=>({id:r.id,name:r.company.name,approved:true}))});
                if(b.action==='create'){
                    assert.equal(b.company.money,60000);assert.equal(b.company.week,1);assert.deepEqual(b.company.products,[]);
                    assert.match(b.company.name,/-MP$/);
                    rooms.set(roomId,{id:roomId,code:b.code,company:copy(b.company),rev:1,members:new Set([who])});
                    return response({id:roomId,approved:true});
                }
                const room=b.action==='join'?[...rooms.values()].find(r=>r.code===b.code):rooms.get(b.room);
                if(!room)return response({error:'Team unavailable'},403);
                if(b.action==='join'){
                    if(!room.members.has(who)){room.members.add(who);room.company.sharedMoney+=15000;room.rev++;}
                    return response({id:room.id,approved:true});
                }
                if(!room.members.has(who))return response({error:'Membership approval required'},403);
                if(b.action==='save'&&b.expected===room.rev){room.company=copy(b.company);room.rev++;return response({rev:room.rev});}
                if(b.action==='save'||b.action==='fetch')return response({rev:room.rev,company:b.expected===room.rev?null:room.company});
                return response({error:'Invalid action'},400);
            }
        };
    }
    return {account,room:()=>rooms.get(roomId)};
}
const settled=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
async function createTeam(backend,localStorage,sessionStorage) {
    const ui=workspace({localStorage,sessionStorage,...backend.account('host')});
    ui.go('multiplayer');await settled();
    ui.form('matchHost',{teamName:'Shared',teamCity:'Amesbury',industry:'Technology',teamDescription:'Devices',teamDifficulty:'Standard'});
    await settled();
    assert.equal(ui.location.assigned,'?coop=1#dashboard');
    return ui;
}
test('account multiplayer starts independently, shares capital once and preserves solo saves',async()=>{
    const backend=teamService(),a=storage(),b=storage(),sa=storage(),sb=storage();
    const solo=JSON.stringify({products:[],name:'Private solo company'});
    a.setItem(realKey,solo);
    await createTeam(backend,a,sa);
    assert.equal(a.getItem(realKey),solo);
    const lobby=workspace({localStorage:b,sessionStorage:sb,...backend.account('guest')});
    lobby.go('multiplayer');await settled();
    lobby.form('matchJoin',{joinCode:backend.room().code});await settled();
    assert.equal(lobby.location.assigned,'?coop=1#dashboard');
    assert.equal(backend.room().company.sharedMoney,15000);
    lobby.form('matchJoin',{joinCode:backend.room().code});await settled();
    assert.equal(backend.room().company.sharedMoney,15000);
    const team=workspace({localStorage:b,sessionStorage:sb,search:'?coop=1',...backend.account('guest')});
    await settled();
    assert.equal(team.game().name,'Shared-MP');
    assert.equal(team.game().money,60000);
    assert.equal(team.game().sharedMoney,15000);
    assert.equal(b.getItem(realKey),null);
    assert.equal(a.getItem(realKey),solo);
    // An outsider with a room ID but no membership is denied.
    const outsider=storage();outsider.setItem('veTeamRoom',sa.getItem('veTeamRoom'));
    const blocked=workspace({sessionStorage:outsider,search:'?coop=1',...backend.account('stranger')});
    await settled();assert.equal(blocked.game(),null);assert.equal(outsider.getItem('veTeamRoom'),null);
});

test('a stale account-multiplayer tab cannot replace the latest shared revision',async()=>{
    const backend=teamService(),store=storage(),session=storage();
    await createTeam(backend,store,session);
    const options={localStorage:store,sessionStorage:session,search:'?coop=1'};
    const first=workspace({...options,...backend.account('host')});
    const second=workspace({...options,...backend.account('host')});
    await settled();
    first.run('game.money += 100; save()');await settled();
    const current=backend.room().rev;
    second.run('game.money += 200; save()');await settled();
    assert.equal(backend.room().rev,current);
    assert.equal(backend.room().company.money,60100);
    assert.equal(second.game().money,60100);
    assert.match(second.get('notice').textContent,/A teammate saved first/);
    assert.equal(store.getItem(realKey),null);
});

test('changing product category and editing a design updates only that product',()=>{
    const localStorage=storage(),ui=workspace({localStorage});
    createCompany(ui);
    ui.get('productCategory').value='Clothing';
    ui.screen.events.change({target:ui.get('productCategory')});
    assert.match(ui.get('designEditor').innerHTML,/Fabric/);
    assert.match(ui.get('designEditor').innerHTML,/Hoodie/);
    ui.form('launch',{productName:'Hoodie',productCategory:'Clothing',productDescription:'Soft',
        developmentCost:1000,unitCost:3,sellingPrice:12,designLabel:'<b>',designShape:'Hoodie',designColour:'#334455',designPattern:'Dots',spec0:'Cotton'});
    assert.match(ui.screen.innerHTML,/&lt;b&gt;/);
    assert.match(ui.screen.innerHTML,/Cotton/);
    ui.click('design',ui.game().products[0].id);
    ui.get('designLabel').value='Arcs';
    ui.get('designShape').value='Vest';
    ui.get('designColour').value='#abcd45';
    ui.get('designPattern').value='Stripes';
    ui.confirm();
    const updated = workspace({localStorage}).game().products[0];
    assert.equal(updated.design.label,'Arcs');
    assert.equal(updated.design.shape,'Vest');
    assert.equal(updated.design.colour,'#abcd45');
    assert.equal(updated.design.pattern,'Stripes');
});

test('celebrity picker, AI level and market data all persist and names are escaped',async()=>{
    const localStorage=storage(),ui=workspace({localStorage});
    createCompany(ui); launch(ui);
    ui.go('marketing');
    const fields={campaignName:'Launch',campaignChannel:'Celebrity promotion',campaignBudget:1000};
    ui.form('campaign',fields);
    assert.match(ui.get('errorMessage').textContent,/celebrity name/);
    ui.screen.events.change({target:ui.get('campaignChannel')});
    assert.equal(ui.get('celebrityFields').hidden,false);
    ui.click('partner','Theo Park');
    assert.equal(ui.get('celebrityName').value,'Theo Park');
    ui.form('campaign',{...fields,celebrityName:'<b>Sky</b>'});
    assert.match(ui.screen.innerHTML,/&lt;b&gt;Sky/);
    ui.go('competition');
    ui.screen.events.change({target:{id:'difficulty',value:'Expert'}});
    assert.match(ui.screen.innerHTML,/Difficulty 5\/5/);
    ui.advance();
    const restored = workspace({localStorage});
    assert.equal(restored.game().difficulty,'Expert');
    assert.equal(restored.game().campaigns[0].celebrity,'<b>Sky</b>');
    restored.go('market');
    assert.match(restored.screen.innerHTML,/Market spreadsheet/);
    assert.match(restored.screen.innerHTML,/Northstar Group/);
    restored.click('market-sort','score');
    assert.match(restored.get('marketSheet').innerHTML,/aria-sort="ascending"/);
    const download = restored.get('marketCSV').href;
    const csv = await require('node:buffer').resolveObjectURL(download).text();
    assert.match(csv,/Rank,Company/);
    assert.match(csv,/Northstar Group/);
});

test('loan review shows correct interest and cancellation leaves cash unchanged',()=>{
    const ui=workspace();
    createCompany(ui); launch(ui);
    ui.go('finances');
    const fields = {loanAmount:10000,loanWeeks:19,loanPurpose:'  '};
    ui.form('loanApplication',fields);
    assert.match(ui.get('errorMessage').textContent,/purpose/);
    ui.screen.events.input({target:ui.get('loanAmount')});
    assert.match(ui.get('loanGuide').innerHTML,/15%/);
    assert.match(ui.get('loanGuide').innerHTML,/£11,500.00/);
    fields.loanPurpose='Stock <b>';
    ui.form('loanApplication',fields);
    assert.match(ui.get('dialog').innerHTML,/£1,500.00 interest/);
    ui.get('cancel').onclick();
    assert.equal(ui.game().money,45000);
    assert.equal(ui.game().loan,null);
    ui.form('loanApplication',fields);ui.confirm();
    assert.equal(ui.game().money,55000);
    assert.match(ui.screen.innerHTML,/Stock &lt;b&gt;/);
    assert.equal(ui.game().loan.weeksLeft,19);
});

test('public business directory never replaces or edits a local business',()=>{
    const localStorage=storage(); const ui=workspace({localStorage});
    createCompany(ui); const before=localStorage.getItem(realKey);
    ui.go('public-businesses'); assert.match(ui.screen.innerHTML,/Public businesses/);
    assert.equal(localStorage.getItem(realKey),before);
    ui.go('dashboard'); assert.equal(localStorage.getItem(realKey),before);
});


test('branch opening funds, direct transfers, stock exchange and PLC controls work through the workspace',()=>{
    const localStorage=storage();
    localStorage.setItem(realKey, JSON.stringify({products:[],name:'Test Company',industry:'Technology',money:2000000,cities:['Amesbury']}));
    const ui=workspace({localStorage});ui.go('locations');
    ui.get('branchCity').value='Leeds';
    ui.click('expand');ui.confirm();
    assert.equal(ui.game().otherLocations.Leeds.money,50000);
    assert.equal(ui.game().otherLocations.Leeds.restrictedCash,50000);
    ui.form('transfer',{transferAmount:1000,transferDirection:'branch:Leeds'});
    assert.equal(ui.game().otherLocations.Leeds.money,51000);
    assert.equal(ui.game().activeLocation,'Amesbury');
    ui.get('swapTarget').value='Leeds';ui.click('swap-location');
    ui.form('transfer',{transferAmount:1001,transferDirection:'deposit'});
    assert.match(ui.get('transferError').textContent,/Restricted opening money/);
    ui.form('transfer',{transferAmount:1000,transferDirection:'branch:Amesbury'});
    assert.equal(ui.game().money,50000);
    ui.get('swapTarget').value='Amesbury';ui.click('swap-location');
    ui.go('stocks');
    assert.match(ui.screen.innerHTML,/Stock exchange/);
    const id='rival-apex';
    ui.get('stockBuy-'+id).value='2';ui.click('stock-buy',id);ui.confirm();
    assert.equal(ui.game().strategy.portfolio[0].quantity,2);
    ui.get('stockSell-'+id).value='1';ui.click('stock-sell',id);ui.confirm();
    assert.equal(ui.game().strategy.portfolio[0].quantity,1);
    ui.click('stock-list');ui.confirm();
    assert.equal(ui.game().strategy.listed,true);
    ui.go('stocks');
    assert.match(ui.screen.innerHTML,/Test Company · PLC/);
    assert.equal(workspace({localStorage}).game().strategy.portfolio[0].quantity,1);
});


test('A borrowed pack works only inside its authenticated team and never becomes personal ownership', async()=>{
    const backend=teamService(), session=storage(), local=storage();
    await createTeam(backend,storage(),storage());
    const guest=backend.account('guest');
    const lobby=workspace({localStorage:local,sessionStorage:session,...guest});
    lobby.go('multiplayer');await settled();
    lobby.form('matchJoin',{joinCode:backend.room().code});await settled();
    const member='22222222-2222-4222-8222-222222222222';
    let packs=['corporate-empire','careers','asia','asia','unknown'];
    let room=backend.room().id;
    const teamFetch=async(url,opts)=>{
        const reply=await guest.teamFetch(url,opts);
        if(!reply.ok || !['save','fetch'].includes(JSON.parse(opts.body).action))return reply;
        return new Response(JSON.stringify({...await reply.json(),me:member,members:[{id:member,name:'Guest'}],
            teamRoom:room,teamPacks:packs}));
    };
    const options={localStorage:local,sessionStorage:session,teamApi:guest.teamApi,teamFetch};
    const team=workspace({...options,search:'?coop=1'});await settled();
    const has=ui=>ui.run("ExpansionAccess.has('careers')");
    assert.equal(has(team),true);
    const snap=await team.run('ExpansionAccess.check(true)');
    assert.equal(snap.team.length,3);
    assert.equal(snap.owned.length+snap.test.length+snap.developer.length,0);
    snap.team.push('europe');
    assert.equal(team.run("ExpansionAccess.has('europe')"),false);
    team.go('locations');
    assert.match(team.screen.innerHTML,/Shared in this team only/);
    team.click('claim-corporate-grant');await settled();
    assert.equal(backend.room().company.money,160000);
    team.click('claim-corporate-grant');await settled();
    assert.equal(backend.room().company.money,160000);
    assert.equal(local.getItem(realKey),null);
    assert.doesNotMatch(JSON.stringify(backend.room().company),/"teamPacks"|"teamRoom"/);
    for(const settings of [{},{practice:true},{search:'?coop=1&practice=1'}]){
        const separate=workspace({...options,...settings});await settled();
        assert.equal(has(separate),false);
        assert.equal(separate.run('ExpansionAccess.snapshot().team.length'),0);
    }
    packs=[];
    await team.run('window.pollCompany()');
    assert.equal(has(team),false);
    assert.doesNotMatch(team.screen.innerHTML,/Shared in this team only/);
    packs=['careers'];
    await team.run('window.pollCompany()');
    assert.equal(has(team),true);
    session.setItem('veTeamRoom','33333333-3333-4333-8333-333333333333');
    assert.equal(has(team),false);
    session.setItem('veTeamRoom',room);
    room='44444444-4444-4444-8444-444444444444';
    await team.run('window.pollCompany()');
    assert.equal(has(team),false);
    assert.equal(team.game(),null);
});
