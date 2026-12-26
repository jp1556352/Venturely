'use strict';

const sim = Simulation;
const byId = id => document.getElementById(id);
const PRACTICE = new URLSearchParams(location.search).get('practice') === '1';
const STORAGE_KEY = PRACTICE ? 'venturelyPractice' : 'venturelyBusiness';
const main = byId('screen');
const accountPage = byId('accountPage');
const dialog = byId('dialog');
const moneyFormat = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const cash = amount => moneyFormat.format(amount);
const units = amount => amount.toLocaleString('en-GB');
const tone = amount => amount < 0 ? 'negative' : 'positive';
const value = field => byId(field).value.trim();
const industries = Object.keys(sim.sectors);
const categories = Object.keys(sim.designs);
const purchaseActions = ['research', 'warehouse-upgrade', 'train', 'expand', 'enter-country', 'enter-europe-city', 'enter-expansion-city', 'antarctica-contract', 'train-career', 'start-career', 'build-factory', 'source-industrial', 'research-industrial', 'financial-bond', 'financial-deposit', 'claim-corporate-grant', 'create-subsidiary', 'strategy-acquire', 'strategy-interview', 'stock-buy'];
const purchaseForms = ['launch', 'campaign', 'batch', 'strategyOrder'];
const purchaseControls = [
    ...purchaseActions.map(action => `button[data-action="${action}"]`),
    ...purchaseForms.map(form => `#${form} button:not([type="button"])`)
].join(', ');
const purchaseMessage = 'New purchases are paused for tax year end and resume in week 18.';
const screens = {
    dashboard, multiplayer: Multiplayer.page, business: companyPage, market: Market.page, locations: locationsPage, products: productsPage, 'new-product': productForm,
    strategy: strategyPage, stocks: stocksPage, achievements: achievementsPage, warehouse: warehousePage, marketing: marketingPage, competition: competitionPage, employees: employeesPage, finances: financesPage
};
const activeExpansionPack = () => game ? sim.expansionPackForLocation(game.activeLocation) : null;
async function requireExpansionAccess(pack, force = false) {
    const result = await ExpansionAccess.check(force);
    if (ExpansionAccess.has(pack)) return true;
    const name = ExpansionCatalog.packs.find(item => item.id === pack)?.name || 'Expansion';
    message('notice', result.error || 'Verify ' + name + ' access before using this feature.', 'error');
    return false;
}
async function requireActiveExpansionAccess() {
    const pack = activeExpansionPack();
    return !pack || await requireExpansionAccess(pack);
}

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function message(id, text, type = '') {
    const node = byId(id);
    node.hidden = !text;
    node.className = 'notice ' + type;
    node.textContent = text;
}

function formError(text) {
    byId('errorMessage').textContent = text;
}

// Migrate a previous Practice tab once, preserving any newer device save.
function storage() {
    const device = window.localStorage;
    if (PRACTICE) {
        const tab = window.sessionStorage;
        const old = tab.getItem(STORAGE_KEY);
        if (old !== null && device.getItem(STORAGE_KEY) === null) {
            device.setItem(STORAGE_KEY, old);
            tab.removeItem(STORAGE_KEY);
        }
    }
    return device;
}
let csvURL = null;
let lastRaw = null;
let unreadable = false;
let game = Multiplayer.active ? null : load();
let switchingBusiness = false;

function load() {
    try {
        lastRaw = storage().getItem(STORAGE_KEY);
    } catch {
        message('saveWarning', 'Storage is unavailable. Changes may be lost when you leave this page.', 'error');
        return null;
    }
    if (lastRaw === null) return null;
    try {
        const loaded = sim.migrate(JSON.parse(lastRaw));
        if (loaded) {
            sim.award(loaded);
            return loaded;
        }
    } catch { /* Preserve the damaged save until a reset is confirmed. */ }
    unreadable = true;
    return null;
}

function save(clear = false) {
    if (Multiplayer.active) return Multiplayer.save(clear);
    try {
        const store = storage();
        if (store.getItem(STORAGE_KEY) !== lastRaw) {
            message('saveWarning', 'Your save changed in another tab. Reload to use that version. Changes here are unsaved.', 'error');
            return false;
        }
        const raw = clear ? null : JSON.stringify(game);
        if (clear) store.removeItem(STORAGE_KEY);
        else store.setItem(STORAGE_KEY, raw);
        lastRaw = raw;
        message('saveWarning', '');
        if (!PRACTICE && !switchingBusiness && typeof CloudSaves !== 'undefined') {
            try { CloudSaves.changed(raw); } catch { /* Cloud status never invalidates an already-written local save. */ }
        }
        return true;
    } catch {
        message('saveWarning', clear ? 'Your browser could not remove the save. Your company is still here.'
            : 'Changes are unsaved. Check that your browser allows storage and has free space.', 'error');
        return false;
    }
}

// Preserve a recoverable copy before replacing the active local workspace.
function backupCurrent() {
    if (!lastRaw) return true;
    try {
        const store = storage();
        if (store.getItem(STORAGE_KEY) !== lastRaw) return false;
        const previous = JSON.parse(lastRaw);
        const backups = JSON.parse(store.getItem('venturelyDeviceBackups') || '[]');
        if (!backups.some(x => x.raw === lastRaw)) {
            backups.unshift({ id: crypto.randomUUID(), name: previous.name, week: previous.week, raw: lastRaw, date: new Date().toISOString() });
            store.setItem('venturelyDeviceBackups', JSON.stringify(backups));
        }
        return true;
    } catch { message('saveWarning', 'Could not back up your current company. The switch was cancelled.', 'error'); return false; }
}

function show(route, notice = '') {
    if (Multiplayer.active) {
        if (!game) return;
        if (route === 'sign-in' || route.startsWith('public-businesses')) route = 'dashboard';
    }
    if (route.startsWith('multiplayer/')) route = 'multiplayer';
    const multiplayer = route === 'multiplayer';
    const developerBlocked = multiplayer || Multiplayer.active;
    if (developerBlocked) ExpansionAccess.revokeDeveloper();
    window.dispatchEvent?.(new CustomEvent('ve-multiplayer', {detail: developerBlocked}));
    if (route === 'dev-tools' && developerBlocked) route = 'dashboard';
    const careerViewing = route === 'careers' && typeof CareerMode !== 'undefined';
    if (typeof CareerMode !== 'undefined') CareerMode.close();
    const developerViewing = route === 'dev-tools';
    const publicViewing = route === 'public-businesses' || route.startsWith('public-businesses/');
    const signingIn = !PRACTICE && route === 'sign-in';
    if (!multiplayer) Multiplayer.leave();
    if (!signingIn && !publicViewing && !careerViewing && !developerViewing && !Object.hasOwn(screens, route)) route = 'dashboard';
    if (dialog.open) dialog.close();
    if (csvURL) {
        URL.revokeObjectURL(csvURL);
        csvURL = null;
    }
    if (!signingIn && !publicViewing && !careerViewing && !developerViewing && !multiplayer && !game && route !== 'dashboard') {
        if (route !== 'business') notice = 'Create a company first to unlock this section.';
        route = 'business';
    }
    const current = publicViewing ? 'public-businesses' : route === 'new-product' ? 'products' : route;
    for (const link of document.querySelectorAll('nav a')) {
        const active = link.dataset.page === current || (careerViewing && link.hash === '#careers');
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
    updateLocationsNav();
    message('notice', notice);
    main.hidden = signingIn;
    accountPage.hidden = !signingIn;
    const accountLink = byId('accountLink');
    if (signingIn) {
        ExpansionAccess.clear();
        if (typeof CloudSaves !== 'undefined') CloudSaves.open();
        accountLink.setAttribute('aria-current', 'page');
        document.title = byId('accountTitle').textContent + ' | VentureEmpire';
        window.scrollTo(0, 0);
        byId('accountTitle').focus({ preventScroll: true });
        return;
    }
    accountLink?.removeAttribute('aria-current');
    if (careerViewing) return CareerMode.open(main);
    if (developerViewing) {
        document.title = 'Dev Tools | VentureEmpire';
        main.innerHTML = '<section class="content-panel"><h1 tabindex="-1">Dev Tools</h1><p role="status">Checking developer access…</p></section>';
        window.VentureEmpireDeveloperTools?.render();
        window.scrollTo(0, 0);
        return;
    }
    if (publicViewing) {
        document.title = 'Public Businesses | VentureEmpire';
        if (typeof PublicBusinesses !== 'undefined') void PublicBusinesses.open(main,route,()=>location.hash.slice(1)===route);
        window.scrollTo(0,0);
        return;
    }
    if (unreadable && !multiplayer) {
        main.innerHTML = `<section class="content-panel danger-panel"><h1>Save could not be read</h1>
            <p class="muted">Your saved data is still in this browser. Try reloading before resetting it.</p>
            <button class="danger-button" data-action="reset">Reset saved game</button></section>`;
        return;
    }
    const alert = game && !multiplayer && !game.bankrupt ? marketAlert() : '';
    const frozen = game && !multiplayer && !game.bankrupt && sim.purchasesFrozen(game.week);
    const purchaseNotice = frozen ? `<div class="notice"><strong>Tax year purchase freeze</strong> &nbsp; ${purchaseMessage} Sales and regular bills continue.</div>` : '';
    const activePack = activeExpansionPack();
    const expansionLocked = activePack && !ExpansionAccess.has(activePack);
    const expansionName = ExpansionCatalog.packs.find(pack=>pack.id===activePack)?.name || 'Expansion';
    const expansionNotice = expansionLocked ? `<div class="notice error" role="status">
        ${esc(expansionName)} location data is preserved, but verified access is required to operate this branch.
        <a href="#sign-in">My Businesses</a> · <a href="#locations">Switch location</a></div>` : '';
    main.innerHTML = expansionNotice + (game && !multiplayer ? cashWarning() : '') + purchaseNotice + alert + screens[route]();
    const accessState = ExpansionAccess.snapshot();
    if (activePack && !accessState.checked && !accessState.loading) {
        void ExpansionAccess.check().then(() => {
            if (location.hash === '#' + route && activeExpansionPack()) show(route);
        });
    }
    if (expansionLocked) {
        for (const control of main.querySelectorAll('button:not([data-action="swap-location"]), input, textarea, select:not(#swapTarget, #continentExpansion, #expansionCity)')) control.disabled = true;
    }
    if (frozen) {
        for (const control of main.querySelectorAll(purchaseControls)) control.disabled = true;
    }
    if (Multiplayer.active) main.querySelectorAll('[data-action="reset"]').forEach(el=>(el.closest(".danger-panel") || el).remove());
    if (game?.bankrupt && !multiplayer && route !== 'market' && route !== 'achievements') {
        for (const control of main.querySelectorAll('input:not(#trendWeek), textarea, select:not(#trendRange, #swapTarget), button:not([data-action="browse-results"],[data-action="reset"],[data-action="metric"],[data-action="more"],[data-action="swap-location"])')) {
            control.disabled = true;
        }
    }
    if (game && route === 'warehouse' && game.products.length) batchGuide();
    if (game && route === 'new-product') priceGuide();
    if (game && route === 'marketing') boostGuide();
    if (game && route === 'employees') roleGuide();
    document.title = main.querySelector('h1').textContent + ' | VentureEmpire';
    window.scrollTo(0, 0);
    main.querySelector('h1').focus({ preventScroll: true });
}

function navigate(route, notice) {
    if (location.hash !== '#' + route) history.pushState(null, '', '#' + route);
    show(route, notice);
}

function finish(route, notice) {
    const unlocked = sim.award(game);
    if (unlocked.length) notice = [notice, 'Unlocked · ' + unlocked.join(', ')].filter(Boolean).join(' ');
    save();
    navigate(route, notice);
}

function header(label, title, allowAdvance = true) {
    const controls = game ? `<div class="header-actions">
        <span class="week-pill">${sim.weekLabel(game.week).toUpperCase()}</span>
        ${allowAdvance && !game.bankrupt ? '<button class="small-button" data-action="advance">Advance week ↗</button>' : ''}
    </div>` : '';
    const local = game && title !== 'Locations';
    const context = local ? `<span class="location-pin" aria-hidden="true"></span>${esc(game.activeLocation)}` : label;
    return `<header class="topbar"><div><p class="eyebrow${local ? ' active-location' : ''}">${context}</p>
        <h1 tabindex="-1">${title}</h1></div>${controls}</header>`;
}

function stat(label, number, caption, colour = '') {
    return `<div class="stat-card"><span>${label}</span>
        <h3 class="${colour}">${number}</h3><small>${caption}</small></div>`;
}

function stats() {
    return `<section class="stats">
        ${stat('LOCAL POT', cash(game.money), 'Available here', game.money < 0 ? 'negative' : '')}
        ${stat('COMPANY VALUE', cash(sim.valueOfCompany(game)), 'Estimated business value')}
        ${stat('LIFETIME REVENUE', cash(game.finances.revenue), 'Sales at this location')}
        ${stat('REPUTATION', game.reputation.toFixed(2) + ' / 100', 'Earned through sales')}
    </section>`;
}

function detail(label, content, colour = '') {
    return `<div><span>${label}</span><strong class="${colour}">${content}</strong></div>`;
}

function transactionRow(t) {
    const date = /^Week (\d+)$/.exec(t.date);
    return `<div class="transaction-row"><div><strong>${esc(t.description)}</strong><small>${esc(date ? sim.weekLabel(date[1]) : t.date)}</small></div>
        <strong class="${tone(t.amount)}">${t.amount >= 0 ? '+' : ''}${cash(t.amount)}</strong></div>`;
}

function empty(title, hint) {
    return `<div class="empty-state"><h3>${title}</h3><p>${hint}</p></div>`;
}

function options(items) {
    return items.map(s => `<option>${esc(s)}</option>`).join('');
}

function landing() {
    return header('BUSINESS MANAGEMENT', 'Dashboard') + `
        <section class="welcome"><div>
            <p class="eyebrow">YOUR NEXT BIG IDEA STARTS HERE</p>
            <h2>Build something<br><span>worth building.</span></h2>
            <p>Start with £50,000. Launch a product, set your price and compete with three rival businesses.</p>
            <div class="button-row"><button data-action="create">Create your business ↗</button>
                <a class="inline-link" href="#multiplayer">Play multiplayer</a></div>
        </div>
        <div class="welcome-graphic" aria-hidden="true"><div class="graphic-circle"></div>
            <div class="graphic-card"><span>YOUR FUTURE COMPANY</span><strong>01</strong><small>START SOMETHING NEW</small></div>
        </div></section>
        <section class="lower-section"><div class="section-heading"><p class="eyebrow">GET STARTED</p><h2>How to play</h2></div>
            <div class="journey-grid">
                <div class="journey-card"><span class="number">01</span><h3>Choose your industry</h3><p>Name your company and decide what you want to sell.</p></div>
                <div class="journey-card"><span class="number">02</span><h3>Develop a product</h3><p>Pay for development once. Set a selling price that covers your production costs.</p></div>
                <div class="journey-card"><span class="number">03</span><h3>Advance the week</h3><p>Pick a weekly plan. Check your graphs, reinvest profits and compete for first place.</p></div>
            </div>
        </section>`;
}

function weeklyResults(index = game.history.length - 1) {
    const rows = game.history;
    const row = rows[index];
    const w = !row || row.week === game.lastWeek?.week ? game.lastWeek : row.result;
    const controls = row ? `<div role="group" aria-label="Browse weekly results" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:22px">
        ${[-1,1].map(step => `<button type="button" class="secondary-button" style="width:46px;height:44px;padding:0;font-size:22px" data-action="browse-results" data-index="${index+step}" aria-label="${step<0?'Previous':'Next'} week" ${rows[index+step]?'':'disabled'}>${step<0?'←':'→'}</button>`).join(`<small aria-live="polite">${sim.weekLabel(row.week)}</small>`)}
    </div>` : '';
    if (row && !w) return `<section class="content-panel results">
        <p class="eyebrow">${sim.weekLabel(row.week).toUpperCase()} RESULTS</p>
        <h2>${cash(row.revenue)} revenue</h2>
        <div class="detail-grid compact-grid">${detail('Costs',cash(row.expenses))}${detail('Profit',cash(row.profit),tone(row.profit))}${detail('Closing cash',cash(row.cash))}${detail('Market share',row.share.toFixed(2)+'%')}</div>
        <p class="muted">Only the financial summary was saved for this week.</p>${controls}</section>`;
    const active = game.products.filter(p => p.active).length;
    if (!w) {
        return `<section class="content-panel"><p class="eyebrow">FIRST STEPS</p><h2>${active ? 'Ready to trade' : 'Ready to launch?'}</h2>
            <p class="muted">${active ? 'Choose Advance week and pick a trading plan to see your first results.'
                : 'Put a product on sale before advancing the week. Wages are paid even if you sell nothing.'}</p></section>`;
    }
    const result = sim.round(w.revenue - w.production - w.wages);
    const feedback = index < rows.length - 1 ? 'Historical results.' : !w.sold ? (active ? 'No sales last week. Compare your prices with the guide on Products.'
        : 'You have no active products. Launch or resume a product to start selling.')
        : w.reputationChange ? 'Your reputation grew by ' + w.reputationChange.toFixed(2) + ' points.'
            : game.reputation >= 100 ? 'Your reputation is at its maximum.' : 'No reputation gained this week.';
    return `<section class="content-panel results">
        <p class="eyebrow">${sim.weekLabel(w.week).toUpperCase()} RESULTS</p>
        <h2>${units(w.sold)} ${w.sold === 1 ? 'unit' : 'units'} sold</h2>
        <div class="detail-grid compact-grid">
            ${detail('Revenue', cash(w.revenue))}${detail('Production', cash(w.production))}
            ${detail('Wages', cash(w.wages))}${detail('Trading result', cash(result), tone(result))}
        </div>
        ${w.principal ? `<p class="muted">Loan payment · ${cash(w.principal)} principal and ${cash(w.interest)} interest.</p>` : ''}
        ${w.tax ? `<p class="muted">Tax year payment · ${cash(w.tax)}.</p>` : ''}
        ${w.news.map(item => `<p class="week-news">${esc(item)}</p>`).join('')}
        ${w.missed ? `<p class="negative">${units(w.missed)} orders lost because stock ran out. <a href="#warehouse">Restock</a></p>` : ''}
        <p class="muted">${w.missed ? '' : feedback} See Finances for one-off spending and total profit.</p>
        ${controls}
    </section>`;
}

function dashboard() {
    if (!game) return landing();
    const rankings = sim.rankings(game);
    const position = rankings.findIndex(r => r.player) + 1;
    const campaigns = game.campaigns.filter(c => c.weeksRemaining > 0).length;
    return header('BUSINESS MANAGEMENT', 'Dashboard') + `<div class="dashboard-redesign">
        <section class="welcome company-welcome"><div>
            <p class="eyebrow">${esc(game.industry)} · ${locationType(game.activeLocation)}</p>
            <h2>${esc(game.name)}</h2><p>${esc(game.description)}</p>
            <div class="button-row"><button data-action="new-product">Develop a product ↗</button>
                <button class="secondary-button" data-action="competition">View competition</button></div>
        </div><div class="welcome-graphic" aria-hidden="true"><div class="graphic-circle"></div>
            <div class="graphic-card"><span>MARKET POSITION</span><strong>#${position}</strong><small>OF ${rankings.length} COMPANIES</small></div>
        </div></section>
        ${stats()}
        <div class="performance-grid">${Trends.panel(game)}${weeklyResults()}</div>
        <section class="content-panel"><p class="eyebrow">LOCATION OVERVIEW</p><h2>${esc(game.activeLocation)}</h2>
            <div class="detail-grid compact-grid">
                ${detail('Market rank', '#' + position + ' of ' + rankings.length)}
                ${detail('Units sold', units(rankings[position - 1].unitsSold))}
                ${detail('Products', units(game.products.length))}
                ${detail('Active campaigns', units(campaigns))}
            </div>
        </section>
        <section class="content-panel"><div class="section-heading"><h2>Latest activity</h2></div>
            <div class="transaction-list">${game.finances.transactions.slice(0, 5).map(transactionRow).join('')}</div>
        </section></div>`;
}

function setup() {
    return header('NEW VENTURE', 'Create your business') + `
        <form class="setup-panel" id="create" novalidate>
            <p class="eyebrow">STEP 01 / COMPANY DETAILS</p><h2>Let's build your company.</h2>
            <p class="setup-description">Choose your headquarters and industry. You start with ${cash(sim.STARTING_CAPITAL)}.</p>
            <div class="form-grid city-grid">
                <div><label for="companyName">Company name</label><input id="companyName" maxlength="40" placeholder="e.g. Nova Technologies" required></div>
                <div><label for="city">Location</label>
                    <select id="city" required><option value="">Choose a UK city</option>${options(sim.ukCities)}</select></div>
            </div>
            <label for="industry">Choose your industry</label>
            <select id="industry" required><option value="">Select an industry</option>${options(industries)}</select>
            <p id="industryGuide" class="muted preview" aria-live="polite"></p>
            ${difficultyControl('Standard')}
            <label for="description">What will your company do?</label>
            <textarea id="description" maxlength="240" placeholder="Describe your business idea..." required></textarea>
            <button>Continue ↗</button><p id="errorMessage" role="alert"></p>
        </form>`;
}

function companyPage() {
    if (!game) return setup();
    return header('COMPANY PROFILE', 'My Business') + stats() + `
        <section class="content-panel profile-panel">
            <p class="eyebrow">COMPANY DETAILS</p><h2>${esc(game.name)}</h2>
            <div class="detail-grid">
                ${detail('Industry', esc(game.industry))}${detail('Company type', game.strategy.listed ? 'Public limited company (PLC)' : 'Private limited company (Ltd)')}${detail('Trading week', sim.weekLabel(game.week))}
                ${detail('Products', units(game.products.length))}${detail('Employees', units(game.employees.length))}
                ${detail('Headquarters', esc(game.cities[0] || 'Choose in Locations'))}
                ${detail('Locations', units(sim.locationNames(game).length))}
                ${detail('Units sold', units(game.products.reduce((n, p) => n + p.unitsSold, 0)))}
            </div>
            <div class="description-block"><span>Industry advantage</span><p>${sim.sector(game).perk}</p></div>
            <div class="description-block"><span>What your company does</span><p>${esc(game.description)}</p></div>
            <details><summary>How is the company valued?</summary><p class="muted">We add the shared pot and every local pot, stock at cost, prepaid orders, stock exchange holdings at their current quote, acquisition values, half of product development spending,
                £6,000 per extra UK location, half of any positive lifetime profit and £200 per reputation point. Outstanding loans are subtracted. The minimum value is £0.</p></details>
        </section>
        <section class="content-panel danger-panel"><h2>Business controls</h2>
            <p class="muted">${PRACTICE ? 'Resetting only clears this practice run.' : 'Resetting permanently deletes the company and all its locations from this browser.'}</p>
            <button class="danger-button" data-action="reset">Reset and start a new business</button>
        </section>`;
}

function productForm() {
    return header('PRODUCT DEVELOPMENT', 'Create your product', false) + `
        <form class="setup-panel" id="launch" novalidate>
            <p class="eyebrow">PRODUCT DESIGN</p><h2>What are you creating?</h2>
            <p class="setup-description">You have ${cash(game.money)}. Pay for development once and production for each unit sold.</p>
            <label for="productName">Product name</label><input id="productName" maxlength="50" placeholder="e.g. Nova One" required>
            <label for="productCategory">Product category</label>
            <select id="productCategory" required><option value="">Choose a category</option>${options(categories.filter(category => category !== 'Other'))}</select>
            <div id="designEditor" hidden>${Studio.editor('Other')}</div>
            <label for="productDescription">Product description</label>
            <textarea id="productDescription" maxlength="240" placeholder="What does your product do?" required></textarea>
            <div class="form-grid">
                <div><label for="developmentCost">Development budget</label>
                    <input id="developmentCost" type="number" min="100" max="${Math.max(0, game.money)}" step="any" value="${Math.min(5000, Math.max(100, game.money))}" required></div>
                <div><label for="unitCost">Production cost per unit</label>
                    <input id="unitCost" type="number" min="0.01" max="1000000" step="any" value="${sim.round(20 * sim.sector(game).scale)}" required></div>
                <div><label for="sellingPrice">Selling price</label>
                    <input id="sellingPrice" type="number" min="0.01" max="1000000" step="any" value="${sim.round(49 * sim.sector(game).scale)}" required></div>
            </div>
            <p class="muted preview" id="priceGuide" aria-live="polite"></p>
            <div class="button-row"><button>Launch product ↗</button>
                <button type="button" class="secondary-button" data-action="cancel-product">Cancel</button></div>
            <p id="errorMessage" role="alert"></p>
        </form>`;
}

function priceGuide() {
    const budget = Number(value('developmentCost'));
    const unitCost = Number(value('unitCost'));
    const price = Number(value('sellingPrice'));
    if (!sim.validAmount(budget, 100, game.money) || !sim.validAmount(unitCost) || !sim.validAmount(price)) {
        byId('priceGuide').textContent = 'Enter a valid budget, cost and selling price to see your margin.';
        return;
    }
    const guide = sim.referencePrice(budget, game);
    if (price > guide * 10) {
        byId('priceGuide').textContent = 'The guide price is ' + cash(guide) + '. No one will buy at more than ten times that price.';
        return;
    }
    const actual = Math.max(0.01, sim.round(unitCost * sim.productionFactor(game)));
    byId('priceGuide').textContent = 'Guide price ' + cash(guide) + '. ' +
        (price < actual ? 'Each sale loses ' + cash(actual - price) : 'Each sale earns ' + cash(price - actual)) +
        ' at this week’s production cost before wages. Higher prices reduce demand.';
}

function productsPage() {
    const cards = game.products.map((p, i) => {
        const cost = Math.max(0.01, sim.round(p.unitCost * sim.productionFactor(game,p)));
        const margin = sim.round(p.price - cost);
        return `<article class="item-card product-sheet">
            <div class="item-card-heading"><div><span class="number">${esc(p.category)} · ${esc(p.design.shape)}</span><h3>${esc(p.name)}</h3></div>
                <span class="status ${p.active ? 'status-live' : 'status-paused'}">${p.active ? 'On sale' : 'Paused'}</span></div>
            <div class="product-summary">
                ${Studio.preview(p.category,p.design,i)}
                <div><p class="muted">${esc(p.description)}</p>
                ${Studio.fields(p.category).map((field,j) => p.design.specs[j] ? `<p class="muted">${field} · ${esc(p.design.specs[j])}</p>` : '').join('')}
                <button class="secondary-button spaced" data-action="design" data-id="${esc(p.id)}">Edit design</button></div>
            </div>
            <section class="product-box">
                <h4>Pricing</h4>
                <div class="detail-grid compact-grid">
                    ${detail('Selling price', cash(p.price))}${detail('Current unit cost', cash(cost))}
                    ${detail('Guide price', cash(sim.referencePrice(p.developmentCost, game, p)))}
                    ${detail('Unit margin',cash(margin),tone(margin))}
                </div>
                <div class="button-row">
                    <button class="secondary-button" data-action="edit-price" data-id="${esc(p.id)}">Change price</button>
                    <button class="secondary-button" data-action="toggle-product" data-id="${esc(p.id)}">${p.active ? 'Pause sales' : 'Resume sales'}</button>
                </div>
            </section>
            <section class="product-box"><h4>Sales &amp; stock</h4>
                <div class="detail-grid compact-grid">
                    ${detail('Last week', units(p.lastSold) + ' sold')}${detail('In stock', units(p.stock))}
                    ${detail('Units sold', units(p.unitsSold))}${detail('Sales revenue', cash(p.revenue))}
                    ${detail('Missed orders', units(p.missed))}${detail('Reserved',units(sim.reservedStock(game,p)))}
                </div>
                <button class="secondary-button spaced" data-action="manage-stock" data-id="${esc(p.id)}">Manage stock</button>
            </section>
            <section class="product-box"><h4>Development</h4>
                <a class="inline-link" href="#strategy">${sim.strategyAPI.featureOptions[p.features].name} · Change materials</a>
                ${researchPanel(p)}
            </section>
        </article>`;
    });
    return header('PRODUCT PORTFOLIO', 'Products') + `
        <div class="section-heading page-intro"><div><p class="eyebrow">YOUR RANGE</p><h2>Manage your products</h2></div>
            <button data-action="new-product">Develop a product ↗</button></div>
        <div class="item-grid">${cards.join('') || empty('No products yet', 'Create your first product to start trading.')}</div>`;
}

function marketingPage() {
    const cards = game.campaigns.slice().reverse().map(c => `
        <article class="item-card"><div class="item-card-heading">
            <div><span class="number">${esc(c.channel)}</span><h3>${esc(c.name)}</h3></div>
            <span class="status ${c.weeksRemaining ? 'status-live' : 'status-paused'}">
                ${c.weeksRemaining ? c.weeksRemaining + (c.weeksRemaining === 1 ? ' week left' : ' weeks left') : 'Completed'}
            </span></div>
            ${c.celebrity ? `<p class="muted">Featuring <strong>${esc(c.celebrity)}</strong></p>` : ''}
            <div class="detail-grid compact-grid">${detail('Budget spent', cash(c.budget))}${detail('Base demand', '+' + c.boost.toFixed(1))}</div>
        </article>`);
    return header('CUSTOMER GROWTH', 'Marketing') + `
        <form class="setup-panel" id="campaign" novalidate>
            <p class="eyebrow">NEW CAMPAIGN</p><h2>Reach more customers</h2>
            <p class="setup-description">Pay once for four weeks of extra demand. You have ${cash(game.money)} available.</p>
            <label for="campaignName">Campaign name</label><input id="campaignName" maxlength="50" placeholder="e.g. Summer launch" required>
            <label for="campaignChannel">Marketing channel</label><select id="campaignChannel">${options(Object.keys(sim.channels))}</select>
            <div id="celebrityFields" hidden>
                <label for="celebrityName">Celebrity name</label>
                <input id="celebrityName" list="partners" maxlength="50" placeholder="Pick a partner or type a name" autocomplete="off">
                <datalist id="partners">${options(Object.keys(sim.celebrities))}</datalist>
                <div class="partner-grid">${Object.entries(sim.celebrities).map(([name,sectors]) =>
                    `<button type="button" class="secondary-button" data-action="partner" data-id="${name}" aria-pressed="false">
                    ${esc(name)}<small>${esc(sectors.join(' · '))}</small>${sectors.includes(game.industry) ? '<span>+25% reach</span>' : ''}</button>`).join('')}</div>
                <p class="muted preview">Choose a fictional partner who fits your industry for 25% extra reach or type any name. All promotions are simulated.</p>
            </div>
            <label for="campaignBudget">Campaign budget</label>
            <input id="campaignBudget" type="number" min="100" max="${Math.max(0, game.money)}" step="any" value="1000" required>
            <p class="muted preview" id="boostGuide" aria-live="polite"></p>
            <button>Launch campaign ↗</button><p id="errorMessage" role="alert"></p>
        </form>
        <section class="lower-section"><div class="section-heading"><h2>Your campaigns</h2></div>
            <div class="item-grid">${cards.join('') || empty('No campaigns yet', 'Launch a campaign to increase customer demand.')}</div>
        </section>`;
}

function boostGuide() {
    const budget = Number(value('campaignBudget'));
    const isStar = value('campaignChannel') === sim.celebrityChannel;
    byId('celebrityFields').hidden = !isStar;
    byId('celebrityName').required = isStar;
    const partner = value('celebrityName');
    if (isStar) {
        for (const btn of document.querySelectorAll('[data-action="partner"]')) btn.setAttribute('aria-pressed',String(btn.dataset.id === partner));
    }
    byId('boostGuide').textContent = !game.products.some(p => p.active)
        ? 'No products are on sale. The campaign will still use a week every time you advance.'
        : sim.validAmount(budget, 100, game.money)
            ? '+' + sim.campaignBoost(budget, value('campaignChannel'), partner, game.industry).toFixed(1) +
                ' potential customers a week before pricing, staff and competition. Each campaign adds up to 50.'
            : 'Enter a budget of at least £100 within your available cash.';
}

function employeesPage() {
    const payroll = sim.payroll(game);
    const cards = game.employees.map(e => `
        <article class="item-card"><div class="item-card-heading">
            <div><span class="number">${esc(e.role)}</span><h3>${esc(e.name)}</h3></div>
            <span class="status ${e.morale < 35 ? 'negative' : 'status-live'}">${sim.grades[e.level]}</span></div>
            <div class="detail-grid compact-grid">
                ${detail('Morale', e.morale + ' / 100', e.morale < 35 ? 'negative' : '')}
                ${detail('Effectiveness', Math.round(sim.performance(e) * 100) + '%')}
                ${detail('Weekly salary', cash(e.salary))}${detail('Annual salary', cash(e.salary * 52))}
            </div>
            <p class="muted">Training ${e.skill}/3 · Standard pay ${cash(sim.salaries[e.role] || 400)}
                ${e.salary < (sim.salaries[e.role] || 400) ? '<span class="negative"> · Underpaid</span>' : ''}</p>
            <div class="button-row">
                <button data-action="train" data-id="${esc(e.id)}" ${e.skill >= 3 || game.money < sim.trainingCost(e) ? 'disabled' : ''}>
                    ${e.skill >= 3 ? 'Fully trained' : 'Train · ' + cash(sim.trainingCost(e))}</button>
                <button class="secondary-button" data-action="promote" data-id="${esc(e.id)}" ${e.level >= 2 || e.skill <= e.level ? 'disabled' : ''}>
                    ${e.level >= 2 ? 'Lead grade' : e.skill > e.level ? 'Promote' : 'Train to promote'}</button>
            </div>
            <button class="danger-button" data-action="fire" data-id="${esc(e.id)}">Remove employee</button>
        </article>`);
    return header('YOUR TEAM', 'Employees') + `
        <section class="stats">
            ${stat('TEAM SIZE', units(game.employees.length), 'Current employees')}
            ${stat('WEEKLY PAYROLL', cash(payroll), 'Paid every week')}
            ${stat('ANNUAL PAYROLL', cash(payroll * 52), 'Estimated yearly wages')}
            ${stat('AVAILABLE CAPITAL', cash(game.money), 'Cash available')}
        </section>
        <form class="setup-panel" id="hire" novalidate>
            <p class="eyebrow">RECRUITMENT</p><h2>Hire a team member</h2>
            <p class="setup-description">Wages are paid every week. Below standard pay, morale falls by 9 each week.
                Morale below 35 reduces effectiveness by 30%. Staff resign at zero. Training and promotions improve morale and performance.</p>
            <label for="employeeName">Employee name</label><input id="employeeName" maxlength="40" placeholder="e.g. Alex Morgan" required>
            <label for="employeeRole">Role</label><select id="employeeRole">${options(Object.keys(sim.salaries))}</select>
            <p class="muted preview" id="roleGuide"></p>
            <label for="employeeSalary">Weekly salary</label>
            <input id="employeeSalary" type="number" min="100" max="10000" step="any" value="${sim.salaries.Sales}" required>
            <button>Hire employee ↗</button><p id="errorMessage" role="alert"></p>
        </form>
        <section class="lower-section"><div class="section-heading"><h2>Your employees</h2></div>
            <div class="item-grid">${cards.join('') || empty('Your team is empty', 'Hire a team member to support your business.')}</div>
        </section>`;
}

function roleGuide() {
    const role = value('employeeRole') || 'Management';
    byId('employeeSalary').value = sim.salaries[role];
    byId('roleGuide').textContent = {
        Management: 'Each manager improves other staff effectiveness by 10%, up to 30% extra.',
        Sales: 'Adds 10 potential customers per week before other effects.',
        Marketing: 'Adds 20% to the reach of active campaigns, up to 100% extra.',
        Operations: 'Cuts production costs by 5% of the base cost, up to 25% off.',
        'Product development': 'Raises demand by 8% of base demand, up to 50% extra. One full-strength developer cuts new research by a week.',
        'Human resources': 'Adds 3 morale to the local team each week, up to 6 extra.',
        'Public relations': 'Earn up to 0.15 extra reputation per trading week with sales, starting at 0.075 per specialist before high-reputation tapering.',
        Procurement: 'Reduces supplier and production costs by 4% per specialist, up to 20%.',
        'Customer support': 'Brings back 10% of last week’s customers as potential buyers, up to 30% of the first 100.',
        'Quality assurance': 'Improves demand by 12% per specialist, up to 40%.',
        Logistics: 'Cuts one week off new supplier orders per full-strength specialist, down to one week.'
    }[role];
}

function financesPage() {
    const f = game.finances;
    const profit = sim.round(f.revenue - f.expenses);
    const filename = (game.name + '-' + game.activeLocation).replace(/[^a-z0-9_-]/gi, '-').toLowerCase() + '-transactions.csv';
    csvURL = URL.createObjectURL(new Blob([sim.exportCSV(game)], { type: 'text/csv;charset=utf-8' }));
    return header('CASH FLOW &amp; PERFORMANCE', 'Finances') + `
        <section class="stats">
            ${stat('LOCAL POT', cash(game.money), 'Available here')}
            ${stat('TOTAL REVENUE', cash(f.revenue), 'Money earned from sales')}
            ${stat('TOTAL EXPENSES', cash(f.expenses), 'All one-off and weekly costs')}
            ${stat('NET PROFIT', cash(profit), 'Revenue minus expenses', tone(profit))}
        </section>
        ${Trends.panel(game)}
        ${bankPanel()}
        ${taxYearPanel()}
        <section class="content-panel finance-panel">
            <div class="section-heading page-intro"><h2>Transaction history</h2>
                <a class="secondary-button export-link" href="${esc(csvURL)}" download="${esc(filename)}">Export transactions (CSV)</a></div>
            <p class="muted">This ledger covers ${esc(game.activeLocation)} only. Transfers, starting capital and loan principal are excluded from profit. Interest and tax payments count as costs.
                Stored units count as an expense when sold, so your cash flow may differ from your profit.
                ${f.trimmed ? 'The ledger and CSV contain the latest ' + units(f.transactions.length) + ' saved entries. Totals cover all weeks.' : ''}</p>
            <div class="transaction-list" id="ledger">${f.transactions.slice(0, 50).map(transactionRow).join('') || empty('No transactions yet', 'Your activity will appear here.')}</div>
            ${f.transactions.length > 50 ? '<button class="secondary-button" data-action="more">Show older transactions</button>' : ''}
        </section>`;
}

function difficultyControl(level) {
    return `<label for="difficulty">Difficulty at this location</label>
        <select id="difficulty">${Object.keys(sim.difficulties).map(d => `<option value="${d}"${d === level ? ' selected' : ''}>${d} · ${sim.difficulties[d].tax}% tax</option>`).join('')}</select>
        <p class="muted preview">Difficulty controls rival strength, new loan rates and tax. Tax is charged on positive local profit at year end using this location's selected level. Existing loan terms do not change.</p>`;
}

function competitionPage() {
    const rankings = sim.rankings(game);
    const position = rankings.findIndex(r => r.player) + 1;
    const total = rankings.reduce((sum, r) => sum + r.lastSold, 0);
    const cards = rankings.map((r, i) => {
        const share = total ? r.lastSold / total * 100 : 0;
        return `<article class="item-card ${r.player ? 'player-card' : ''}"><div class="item-card-heading">
            <div><span class="number">${r.player ? 'YOUR COMPANY' : 'AI · ' + esc(r.strategy) + ' · Difficulty ' + sim.rivalRating(game,r) + '/5'}</span><h3>${esc(r.name)}</h3></div>
            <span class="status ${r.player ? 'status-live' : 'status-paused'}">#${i + 1}</span></div>
            <div class="detail-grid compact-grid">
                ${detail('Sales revenue', cash(r.revenue))}${detail('Units sold', units(r.unitsSold))}
                ${detail('Reputation', r.reputation.toFixed(2) + ' / 100')}${detail('Market value', cash(r.score))}
            </div>
            ${!r.player ? `<p class="muted">${esc(r.move)} · Learning ${Math.round((r.learning || 0) * 100)}% · ${units(r.lines)} ${r.lines === 1 ? 'product' : 'products'} · Current price ${cash(r.averagePrice)}</p>` : ''}
            ${total ? `<div class="market-share"><span>Last week · ${units(r.lastSold)} sold</span><strong>${share.toFixed(1)}% share</strong></div>
                <progress value="${share}" max="100" aria-label="Share of units sold last week"></progress>` : ''}
        </article>`;
    });
    return header('MARKET POSITION', 'Competition') + `
        <section class="content-panel"><p class="eyebrow">INDUSTRY RANKING</p><h2>You are #${position} of ${rankings.length}</h2>
            <p class="muted">A stronger competitor arrives at the end of <strong>${sim.weekLabel(Math.ceil(game.week / 15) * 15)}</strong> and every 15 weeks after that. Each new rival starts with at least 30% more market value than you. Once there are more than 10 active rivals, the lowest-ranked rival exits.</p>
            <p class="muted">AI rivals learn from better-performing competitors, copy successful strategies and become more efficient over time. They can respond with price cuts or new launches.
                Market value is calculated from total sales revenue plus £20 per unit sold and £100 per reputation point.</p>
            <a class="inline-link" href="#market">View market map &amp; spreadsheet ↗</a>
        </section>
        <section class="content-panel setup-panel difficulty">${difficultyControl(game.difficulty)}</section>
        <section class="lower-section"><div class="section-heading"><h2>Businesses in ${esc(game.industry)}</h2></div>
            <div class="item-grid">${cards.join('')}</div>
        </section>`;
}

async function submit(event) {
    event.preventDefault();
    if (activeExpansionPack() && !await requireActiveExpansionAccess()) return;
    const form = event.target.id;
    if (purchaseForms.includes(form) && sim.purchasesFrozen(game?.week)) return formError(purchaseMessage);
    if (form === 'loanApplication') return applyForLoan();
    if (form.startsWith('match')) return Multiplayer.submit(form);
    if (form === 'transfer') return moveMoney();
    if (form === 'strategyOrder') return strategyOrder();
    if (form === 'strategyBid') return strategyBid();
    if (form === 'batch') return orderBatch(event.target);
    if (form.startsWith('restock-')) return saveAutoRestock(Number(form.slice(8)));
    if (form === 'create' && !game) {
        const name = value('companyName');
        const industry = value('industry');
        const description = value('description');
        if (!name || !industry || !description) return formError('Please complete all fields.');
        const city = value('city');
        if (!sim.ukCities.includes(city)) return formError('Choose a UK city for your headquarters.');
        game = sim.migrate({ name, industry, description, cities: [city], products: [], difficulty: value('difficulty'),
            strategy: { exchangeRates: sim.strategyAPI.rollExchangeRates() } });
        finish('new-product');
    } else if (form === 'launch') {
        const product = {
            name: value('productName'), category: value('productCategory'), description: value('productDescription'),
            developmentCost: Number(value('developmentCost')), unitCost: Number(value('unitCost')),
            price: Number(value('sellingPrice')), design: Studio.read()
        };
        if (!product.name || !product.category || !product.description) return formError('Please complete all product details.');
        if (game.money < 100) return formError('You need at least £100 to develop a product.');
        if (!sim.validAmount(product.developmentCost, 100, game.money)) return formError('Enter a budget from £100 to ' + cash(game.money) + ' in pounds and pence.');
        if (!sim.launch(game, product)) return formError('Unit cost and selling price must each be between £0.01 and £1,000,000 with up to two decimal places.');
        finish('products', product.name + ' is on sale. Advance a week to start trading.');
    } else if (form === 'campaign') {
        const name = value('campaignName');
        if (!name) return formError('Give your campaign a name.');
        if (game.money < 100) return formError('You need at least £100 to launch a campaign.');
        const partner = value('celebrityName');
        if (value('campaignChannel') === sim.celebrityChannel && !partner) return formError('Choose or enter a celebrity name.');
        if (!sim.campaign(game, name, value('campaignChannel'), Number(value('campaignBudget')), partner)) {
            return formError('Enter a budget from £100 to ' + cash(game.money) + ' in pounds and pence.');
        }
        finish('marketing', name + ' launched. It will run for four weeks.');
    } else if (form === 'hire') {
        const name = value('employeeName');
        if (!name) return formError('Enter an employee name.');
        if (!sim.hire(game, name, value('employeeRole'), Number(value('employeeSalary')))) {
            return formError('Enter a weekly salary from £100 to £10,000 in pounds and pence.');
        }
        finish('employees', name + ' has joined your team. Wages are paid each week.');
    }
}

function ask(title, copy, label, onConfirm, price = null) {
    dialog.className = '';
    dialog.innerHTML = `<form class="setup-panel" novalidate><h2 id="dialogTitle">${esc(title)}</h2>
        <p class="muted">${esc(copy)}</p>
        ${price === null ? '' : `<label for="newPrice">New selling price</label>
            <input id="newPrice" type="number" min="0.01" max="1000000" step="any" value="${esc(price)}" required autofocus>`}
        <p id="dialogError" role="alert" class="negative"></p>
        <div class="button-row">
            <button type="button" class="secondary-button" id="cancel" ${price === null ? 'autofocus' : ''}>Cancel</button>
            <button>${esc(label)}</button>
        </div></form>`;
    byId('cancel').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = event => {
        event.preventDefault();
        const next = price === null ? null : Number(value('newPrice'));
        if (price !== null && !sim.validAmount(next)) {
            byId('dialogError').textContent = 'Enter £0.01 to £1,000,000 with up to two decimal places.';
            return;
        }
        dialog.close();
        onConfirm(next);
    };
    dialog.showModal();
}

async function action(event) {
    const el = event.target.closest('button[data-action]');
    if (!el) return;
    if (el.dataset.action === 'browse-results') {
        const index = Number(el.dataset.index);
        if (!game.history[index]) return;
        const panel = el.closest('.results');
        const direction = el === panel.querySelector('[data-action="browse-results"]') ? -1 : 1;
        panel.outerHTML = weeklyResults(index);
        const buttons = main.querySelectorAll('[data-action="browse-results"]');
        const target = buttons[direction > 0 ? 1 : 0];
        (target.disabled ? buttons[direction > 0 ? 0 : 1] : target).focus({preventScroll:true});
        return;
    }
    if (activeExpansionPack() && !['swap-location', 'metric', 'awards', 'more'].includes(el.dataset.action) &&
        !await requireActiveExpansionAccess()) return;
    if (purchaseActions.includes(el.dataset.action) && sim.purchasesFrozen(game?.week)) {
        return message('notice', purchaseMessage, 'error');
    }
    if (['move-machine', 'appoint', 'budget', 'financial-forecast', 'deliver-polar-contract', 'swap-location', 'name-location', 'expand', 'enter-country', 'enter-europe-city', 'enter-expansion-city', 'antarctica-contract', 'train-career', 'start-career', 'build-factory', 'source-industrial', 'research-industrial', 'financial-bond', 'financial-deposit', 'claim-corporate-grant', 'create-subsidiary'].includes(el.dataset.action)) {
        if (game && location.hash === '#locations') locationAction(el);
        return;
    }
    if (el.dataset.action.startsWith('market-')) return Market.action(el);
    if (el.dataset.action.startsWith('match-')) return Multiplayer.action(el);
    if (el.dataset.action.startsWith('strategy-')) return strategyAction(el);
    if (el.dataset.action.startsWith('stock-')) return stockAction(el);
    if (el.dataset.action === 'metric') return Trends.choose(game, el);
    const p = game?.products.find(item => item.id === el.dataset.id);
    switch (el.dataset.action) {
        case 'research': {
            const offer = sim.researchOffer(game,p);
            ask('Research ' + offer.name + '?', 'Invest ' + cash(offer.cost) + ' in ' + p.name + '. ' + offer.effect,
                'Start research', () => {
                    if (sim.research(game,p)) finish('products', offer.name + ' research started for ' + p.name + '.');
                });
            break;
        }
        case 'paint': Studio.paint(el,value('productCategory')); break;
        case 'design': Studio.edit(p); break;
        case 'manage-stock':
            warehouseProduct = p;
            navigate('warehouse');
            break;
        case 'manage-restock': {
            const index = game.products.indexOf(p);
            selectWarehouseProduct(index);
            byId('restockThreshold-' + index).focus();
            break;
        }
        case 'partner':
            byId('celebrityName').value = el.dataset.id;
            boostGuide();
            break;
        case 'awards': {
            let visible = 0;
            for (const filter of main.querySelectorAll('[data-action="awards"]')) filter.setAttribute('aria-pressed', String(filter === el));
            for (const card of main.querySelectorAll('#awardList article')) {
                card.hidden = el.dataset.id !== '0' && (card.dataset.earned === 'true') !== (el.dataset.id === '2');
                if (!card.hidden) visible++;
            }
            byId('awardEmpty').hidden = visible !== 0;
            break;
        }
        case 'payoff':
            ask('Pay off the loan?', 'Repay ' + cash(sim.settlement(game.loan)) + ' now to settle the remaining balance.', 'Pay off loan', () => {
                if (sim.payOff(game)) finish('finances', 'Your company is debt free.');
            });
            break;
        case 'stock-mode':
            p.stockOnly = !p.stockOnly;
            finish('warehouse', p.name + (p.stockOnly ? ' will only sell units in stock.' : ' will be made to order when stock runs out.'));
            break;
        case 'stop-restock':
            if (sim.configureRestock(game, p, null)) finish('warehouse', 'Auto-restock turned off for ' + p.name + '.');
            break;
        case 'warehouse-upgrade':
            ask('Add 250 storage spaces?', 'Pay ' + cash(sim.warehousePrice(game)) + ' once to expand the warehouse.', 'Expand warehouse', () => {
                if (sim.growWarehouse(game)) finish('warehouse', 'Warehouse expanded.');
            });
            break;
        case 'create': navigate('business'); break;
        case 'new-product': navigate('new-product'); break;
        case 'cancel-product': navigate('products'); break;
        case 'competition': navigate('competition'); break;
        case 'advance': planWeek(); break;
        case 'toggle-product':
            p.active = !p.active;
            finish('products', p.name + (p.active ? ' is back on sale.' : ' has been paused.'));
            break;
        case 'edit-price':
            ask('Change price', p.name + ' has a unit cost of ' + cash(Math.max(0.01, sim.round(p.unitCost * sim.productionFactor(game,p)))) + ' and a guide price of ' +
                cash(sim.referencePrice(p.developmentCost, game, p)) + '.', 'Save price', price => {
                    p.price = price;
                    finish('products', p.name + ' is now priced at ' + cash(price) + '.');
                }, p.price);
            break;
        case 'train':
        case 'promote': {
            const e = game.employees.find(e => e.id === el.dataset.id);
            const training = el.dataset.action === 'train';
            const copy = training ? 'Spend ' + cash(sim.trainingCost(e)) + ' to add 20% of base effectiveness and 12 morale.'
                : 'Weekly pay rises to ' + cash(sim.payAfterPromotion(e)) + '. They gain 30% of base effectiveness and 20 morale.';
            const verb = training ? 'Train' : 'Promote';
            ask(verb + ' ' + e.name + '?', copy, verb, () => {
                if (training ? sim.train(game, e) : sim.promote(game, e)) finish('employees', e.name + (training ? ' completed training.' : ' was promoted.'));
            });
            break;
        }
        case 'fire': {
            const employee = game.employees.find(e => e.id === el.dataset.id);
            ask('Remove employee?', employee.name + ' will leave your team and stop receiving wages.', 'Remove employee', () => {
                game.employees = game.employees.filter(e => e !== employee);
                finish('employees', employee.name + ' has left the company.');
            });
            break;
        }
        case 'reset':
            ask('Reset this ' + (PRACTICE ? 'practice run' : 'business') + '?',
                'All locations and progress in this ' + (PRACTICE ? 'practice run' : 'saved company') + ' will be permanently deleted.',
                'Reset game', () => {
                    if (!save(true)) return;
                    game = null;
                    unreadable = false;
                    navigate('dashboard', 'Reset complete. You can start a new company.');
                });
            break;
        case 'more':
            byId('ledger').insertAdjacentHTML('beforeend', game.finances.transactions.slice(50).map(transactionRow).join(''));
            el.remove();
            break;
    }
}

main.addEventListener('submit', submit);
main.addEventListener('click', action);
main.addEventListener('pointermove', e => Trends.pointer(game, e));
main.addEventListener('input', e => {
    if (e.target.id.startsWith('design')) Studio.update(value('productCategory'));
    if (['turnPrice','turnQuantity','turnAds'].includes(e.target.id)) Multiplayer.guide();
    if (e.target.id === 'batchSize') batchGuide();
    if (e.target.id === 'trendWeek') Trends.select(game, Number(e.target.value));
    if (['developmentCost', 'sellingPrice', 'unitCost'].includes(e.target.id)) priceGuide();
    if (['loanAmount', 'loanWeeks'].includes(e.target.id)) byId('loanGuide').innerHTML = loanGuide(Number(value('loanAmount')), Number(value('loanWeeks')));
    if (['campaignBudget','celebrityName'].includes(e.target.id)) boostGuide();
});
main.addEventListener('change', async e => {
    if (e.target.id === 'productCategory') {
        const design = Studio.read();
        byId('designEditor').hidden = !e.target.value;
        byId('designEditor').innerHTML = Studio.editor(e.target.value, {...design,specs:[]});
    }
    if (e.target.id === 'newCountry') byId('marketPreview').innerHTML = marketPreview(Number(e.target.value));
    if (e.target.id === 'continentExpansion') {
        selectedContinent = e.target.value; selectedExpansionCity = '';
        const panel = main.querySelector('.continent-panel');
        if (panel) panel.outerHTML = continentPanel();
        if (byId('continentExpansion')) byId('continentExpansion').focus();
    }
    if (e.target.id === 'expansionCity') {
        selectedExpansionCity = e.target.value;
        byId('expansionPreview').innerHTML = expansionPreview(selectedContinent, selectedExpansionCity);
    }
    if (e.target.id === 'industry') byId('industryGuide').textContent = sim.sectors[e.target.value]?.perk || '';
    if (e.target.id === 'batchItem') selectWarehouseProduct(Number(e.target.value));
    if (e.target.id === 'trendRange') Trends.range(game, Number(e.target.value));
    if (e.target.id === 'employeeRole') roleGuide();
    if (e.target.id === 'campaignChannel') boostGuide();
    if (e.target.id === 'difficulty' && game && !game.bankrupt && Object.hasOwn(sim.difficulties,e.target.value)) {
        if (activeExpansionPack() && !await requireActiveExpansionAccess()) {
            e.target.value = game.difficulty;
            return;
        }
        game.difficulty = e.target.value;
        finish('competition','Difficulty at ' + game.activeLocation + ' changed to ' + game.difficulty + '.');
    }
});
document.querySelector('.sidebar nav').addEventListener('click', event => {
    const link = event.target.closest('a[data-page]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!game && !['dashboard','multiplayer','dev-tools'].includes(link.dataset.page) && byId('create')) {
        message('notice', 'Complete your company details to start playing.');
        return;
    }
    navigate(link.dataset.page);
});
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
if (Multiplayer.active) Multiplayer.start();
else {
byId('mode').innerHTML = PRACTICE
    ? '<div class="mode-bar practice"><span>Practice · Saved separately on this device</span><a href="?practice=0">Back to game</a></div>'
    : '<div class="mode-bar"><span>Autosave on this device</span><a id="accountLink" href="#sign-in">My Businesses</a><a href="?practice=1">Try practice mode</a></div>';
const searchParams = new URLSearchParams(location.search);
const hashParams = new URLSearchParams(location.hash.slice(1));
const returningFromEmail = !PRACTICE && (searchParams.has('code') || searchParams.has('error_code') || searchParams.has('error')
    || hashParams.has('error_code') || hashParams.has('error'));
show(returningFromEmail ? 'sign-in' : searchParams.get('developer') === 'login' ? 'dev-tools' : location.hash.slice(1));
if (!returningFromEmail && searchParams.get('developer') === 'login' && location.hash !== '#dev-tools') history.replaceState(null, '', '#dev-tools');

if (!PRACTICE && typeof CloudSaves !== 'undefined') {
    CloudSaves.mount({
        page: accountPage,
        link: byId('accountLink'),
        returningFromEmail,
        readLocal() {
            if (unreadable || !game || !lastRaw || storage().getItem(STORAGE_KEY) !== lastRaw) return null;
            return JSON.parse(lastRaw);
        },
        loadLocal(company) {
            if (unreadable) return false;
            const loaded = sim.migrate(company);
            if (!loaded) return false;
            sim.award(loaded);
            if (!backupCurrent()) return false;
            const previous = game;
            switchingBusiness = true;
            game = loaded;
            const ok = save();
            switchingBusiness = false;
            if (!ok) { game = previous; return false; }
            navigate('dashboard', 'Company opened. Your previous company was backed up on this device.');
            return true;
        },
        startNew() {
            if (unreadable || !backupCurrent()) return false;
            switchingBusiness = true;
            const ok = save(true);
            switchingBusiness = false;
            if (!ok) return false;
            game = null;
            navigate('dashboard', 'Start your new company.');
            return true;
        },
        listBackups() {
            try { return JSON.parse(storage().getItem('venturelyDeviceBackups') || '[]'); }
            catch { return []; }
        }
    });
}

}

function adjustSellingPrice(input, amount) {
    if (!input || !Number.isFinite(input.valueAsNumber)) return;
    input.value = String(Math.min(Number(input.max), Math.max(Number(input.dataset.minimumPounds || input.min), Math.round((input.valueAsNumber + amount) * 100) / 100)));
    input.dispatchEvent(new Event('input', {bubbles:true}));
}
document.addEventListener('keydown', event => {
    if (!['sellingPrice','newPrice','unitCost','developmentCost','campaignBudget','employeeSalary','loanAmount'].includes(event.target.id) || !['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    adjustSellingPrice(event.target, event.key === 'ArrowUp' ? 1 : -1);
});
document.addEventListener('wheel', event => {
    if (!['sellingPrice','newPrice','unitCost','developmentCost','campaignBudget','employeeSalary','loanAmount'].includes(event.target.id) || document.activeElement !== event.target || !event.deltaY) return;
    event.preventDefault();
    adjustSellingPrice(event.target, event.deltaY < 0 ? 1 : -1);
}, {passive:false});

const monetaryFields = ['sellingPrice','newPrice','unitCost','developmentCost','campaignBudget','employeeSalary','loanAmount'];
function alignMoneyStep(input) {
    if (!Number.isFinite(input.valueAsNumber)) return;
    const base = Number(input.dataset.minimumPounds || input.min);
    const fraction = ((Math.round(input.valueAsNumber * 100) % 100) + 100) % 100;
    const floor = Math.ceil(base);
    input.min = String(floor + fraction / 100 - (fraction && floor + fraction / 100 - 1 >= base ? 1 : 0));
    input.step = '1';
}
document.addEventListener('focusin', event => {
    if (!monetaryFields.includes(event.target.id)) return;
    event.target.dataset.minimumPounds = event.target.min;
    alignMoneyStep(event.target);
});
document.addEventListener('input', event => {
    if (monetaryFields.includes(event.target.id) && event.target.dataset.minimumPounds) alignMoneyStep(event.target);
});
document.addEventListener('focusout', event => {
    if (!monetaryFields.includes(event.target.id) || !event.target.dataset.minimumPounds) return;
    event.target.min = event.target.dataset.minimumPounds;
    event.target.step = 'any';
    delete event.target.dataset.minimumPounds;
});


let developerTestBackup = null;

async function developerFunds(amount) {
    const target = game;
    const isSolo = () => !Multiplayer.active &&
        new URLSearchParams(location.search).get('coop') !== '1' &&
        !/^#multiplayer(?:\/|$)/.test(location.hash) && game && target === game;
    if (!isSolo()) throw new Error('Open a solo company first.');
    if (![0, 100000, 1000000, 10000000, 100000000, 1000000000].includes(amount))
        throw new Error('Invalid amount.');
    if (!amount && developerTestBackup?.target !== target)
        throw new Error('No test backup available.');

    const { getDeveloperPermissions } = await import('./developer-auth.js?v=3');
    const permissions = await getDeveloperPermissions();
    if (!permissions?.master_access || !permissions.test_funds)
        throw new Error('Developer access denied.');
    if (!isSolo()) throw new Error('Open a solo company first.');

    if (developerTestBackup?.target !== game) developerTestBackup = null;
    const priorBackup = developerTestBackup;
    const previous = game.money;
    if (amount === 0) {
        if (!developerTestBackup) throw new Error('No test backup available.');
        game = sim.migrate(JSON.parse(developerTestBackup.raw));
        if (!game) { game = target; throw new Error('Invalid backup.'); }
    } else {
        if (!developerTestBackup)
            developerTestBackup = {target, raw: JSON.stringify(game)};
        game.money = sim.round(game.money + amount);
    }

    if (!save()) {
        game = target;
        game.money = previous;
        developerTestBackup = priorBackup;
        throw new Error('Company save failed. Balance unchanged.');
    }
    if (!amount) developerTestBackup = null;
    navigate('dashboard', 'Developer test balance updated.');
    return game.money;
}
