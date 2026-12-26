'use strict';

const expansionCatalog = typeof ExpansionCatalog !== 'undefined' ? ExpansionCatalog :
    typeof require === 'function' ? require('./expansion-catalog.js') : { europe: [] };
const expansionRegions = expansionCatalog.regions || [{id: 'europe', name: 'Europe', saveKey: 'europeCities', cities: expansionCatalog.europe}];
const regionalCities = expansionRegions.flatMap(region => region.cities.map(city => ({...city, packId: region.id})));
const regionalByName = new Map(regionalCities.map(city => [city.name, city]));
const stableLocationKey = name => regionalByName.get(name)?.locationId || name;
const expansionRegion = packId => expansionRegions.find(region => region.id === packId);

// The same rules run in the browser and in the dependency-free test suite.
const Simulation = (() => {
    const STARTING_CAPITAL = 50000;
    const BRANCH_GRANT = 50000;
    const ukCities = [
        'Amesbury', 'Belfast', 'Birmingham', 'Bradford', 'Brighton', 'Bristol',
        'Cambridge', 'Cardiff', 'Coventry', 'Edinburgh', 'Glasgow', 'Leeds',
        'Leicester', 'Liverpool', 'London', 'Manchester', 'Newcastle upon Tyne',
        'Nottingham', 'Oxford', 'Plymouth', 'Portsmouth', 'Sheffield', 'Southampton'
    ];
    const ukTarget = 500000;
    const overseasTarget = 1000000;
    const formatTarget = target => target === 0 ? '£0' : target < 1000000 ? `£${target / 1000}k` : `£${target / 1000000}m`;
    const LEDGER_LIMIT = 1000;
    const DETAIL_LIMIT = 104; // Keep financial summaries for the entire run.
    const WEEKS_PER_YEAR = 52;
    const TAX_YEAR_END = 17;
    const BRANCH_SALE_PRICE = 20000;
    const BRANCH_SALE_NEWS = 'UK branch flash sale · Open one branch for £20,000 next week.';
    const newYearEvents = [
        { name: 'New Year rush', demand: 1.25, description: 'New Year shoppers lift demand by 25%.' },
        { name: 'Post-holiday lull', demand: 0.85, description: 'Shoppers cut back, reducing demand by 15%.' },
        { name: 'New Year referrals', demand: 1.4, description: 'Word of mouth lifts demand by 40%.' }
    ];
    const salaries = {
        Management: 800, Sales: 450, Marketing: 500, Operations: 400, 'Product development': 550,
        'Human resources': 480, 'Public relations': 520, Procurement: 440,
        'Customer support': 360, 'Quality assurance': 510, Logistics: 420
    };
    const celebrityChannel = 'Celebrity promotion';
    const channels = { 'Social media': 1, 'Search advertising': 1.1, 'Influencer promotion': 1.25, 'Local promotion': 0.8, [celebrityChannel]: 1.6 };
    // Fictional campaign partners. A custom name works in any industry.
    const celebrities = {
        'Maya Vale': ['Fashion & Clothing', 'Retail'],
        'Theo Park': ['Technology', 'Automotive'],
        'Ari Blake': ['Entertainment', 'Other Services'],
        'Skye Morgan': ['Food & Drink', 'Health & Fitness']
    };
    const difficulties = {
        Expert: { sales: 1.55, pressure: 2, lead: 0.25, stars: 4, tax: 45, loan: [20, 25] },
        High: { sales: 1.25, pressure: 1.45, lead: 0.15, stars: 3, tax: 30, loan: [15, 20] },
        Standard: { sales: 1, pressure: 1, lead: 0.08, stars: 2, tax: 15, loan: [10, 15] },
        Easy: { sales: 0.75, pressure: 0.65, lead: 0.03, stars: 1, tax: 5, loan: [5, 10] }
    };
    const normalizeDifficulty = level => level === 'Hard' ? 'High' : Object.hasOwn(difficulties, level) ? level : 'Standard';
    const difficultyOf = game => difficulties[normalizeDifficulty(game?.difficulty)];
    const taxRate = game => Math.min(100, round(difficultyOf(game).tax *
        (regionalByName.get(game.locationName || game.activeLocation)?.tax || 1)));
    const rivalRating = (game, rival) => Math.max(1, difficultyOf(game).stars +
        (rival.entered || rival.id === 'rival-apex' ? 1 : rival.id === 'rival-brightline' ? -1 : 0));
    const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
    const clamp = (n, max) => Math.max(0, Math.min(max, n));
    const number = (n, fallback = 0) => n != null && Number.isFinite(Number(n)) ? Number(n) : fallback;
    const count = n => Math.max(0, Math.floor(number(n)));
    const list = a => Array.isArray(a) ? a.filter(x => x && typeof x === 'object') : [];
    const text = (s, fallback = '') => String(s || fallback);
    const validAmount = (n, min = 0.01, max = 1000000) =>
        Number.isFinite(n) && n >= min && n <= max && round(n) === n;
    const id = prefix => prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);

    function calendarWeek(tradingWeek) {
        const elapsed = Math.max(0, count(tradingWeek) - 1);
        return { year: Math.floor(elapsed / WEEKS_PER_YEAR) + 1, week: elapsed % WEEKS_PER_YEAR + 1 };
    }

    function weekLabel(tradingWeek) {
        const { year, week } = calendarWeek(tradingWeek);
        return 'Year ' + year + ', week ' + week;
    }

    function purchasesFrozen(tradingWeek) {
        const { week } = calendarWeek(tradingWeek);
        return week >= TAX_YEAR_END - 2 && week <= TAX_YEAR_END;
    }

    const canPurchase = game => !game.bankrupt && !purchasesFrozen(game.week);

    function seasonalEvent(game) {
        const { year, week } = calendarWeek(game.week);
        if (week === 1 && year > 1) return newYearEvents[game.newYearEvent] || newYearEvents[0];
        if (week === 15) return { name: 'Easter', description: 'Chocolate orders target triple last week’s sales, with at least 150 orders across the company.' };
        if (week === TAX_YEAR_END) return { name: 'Tax year end', description: 'Tax is charged on positive tax-year profit at each location’s current difficulty rate.' };
        if (week === 47) return { name: 'Black Friday', description: 'Choose a 25% or 50% discount in your weekly plan to attract more orders.' };
        if (week >= 51) return { name: 'Christmas rush', demand: 1.75, description: 'Christmas shopping lifts demand by 75%.' };
        return null;
    }

    const sellsChocolate = (game, product) =>
        product.design?.shape === 'Chocolate bar' ||
        ((product.category === 'Food & Drink' || game.industry === 'Food & Drink') &&
        /\bchocolates?\b/i.test([product.name, product.design?.specs?.[0]].join(' ')));

    function easterOrders(game) {
        const products = tradingLocations(game).flatMap(name => {
            const site = name === game.activeLocation ? game : locationStateFor(game, name);
            return site.products.filter(product => product.active && sellsChocolate(game, product));
        });
        const targets = products.map(product => product.lastSold * 3);
        const extra = Math.max(0, 150 - targets.reduce((sum, target) => sum + target, 0));
        return new Map(products.map((product, index) => [
            product, targets[index] + Math.floor(extra / products.length) + Number(index < extra % products.length)
        ]));
    }

    const sectors = {
        'Technology': { scale: 1, perk: 'Research costs 20% less.' },
        'Fashion & Clothing': { scale: 0.9, perk: 'Seasonal releases lift demand by 40% every fourth week.' },
        'Food & Drink': { scale: 0.25, perk: 'Low prices and high volume. Bulk production saves 20%.' },
        'Automotive': { scale: 15, perk: 'High prices and fewer orders. Growth comes from larger margins.' },
        'Entertainment': { scale: 0.75, perk: 'Campaigns reach 50% more customers.' },
        'Health & Fitness': { scale: 1.2, perk: 'Earn 25% more reputation per unit, with slower gains as reputation grows.' },
        'Retail': { scale: 0.65, perk: 'Start with 250 extra warehouse spaces.' },
        'Other Services': { scale: 1.5, perk: 'Staff are 25% more effective.' }
    };
    const sector = game => Object.hasOwn(sectors, game.industry) ? sectors[game.industry] : sectors['Other Services'];

    const designs = {
        Electronics: ['Phone', 'Laptop', 'Headphones', "Tablet", "Monitor", "Television", "Keyboard", "Mouse", "Controller", "Camera", "Speaker", "Microphone", "Router", "USB drive", "Printer"],
        Automotive: ['Sport', 'SUV', 'Van', "Truck", "Bus", "Motorcycle", "Bicycle", "Scooter", "Tractor", "Caravan", "Boat", "Kayak", "Skateboard"],
        Clothing: ['T-shirt', 'Hoodie', 'Vest', "Jeans", "Shorts", "Skirt", "Dress", "Coat", "Jacket", "Sweater", "Socks", "Gloves", "Sneakers", "Boots", "Scarf"],
        'Food & Drink': ['Bottle', 'Can', 'Carton', "Mug", "Cup", "Jar", "Pizza", "Burger", "Sandwich", "Chocolate bar", "Ice cream", "Cake", "Bread", "Apple", "Banana"],
        Software: ['Mobile app', 'Desktop app', 'Web app', "Game", "Dashboard", "Website", "Calendar", "Calculator", "Music player", "Chat app", "Video player"],
        Accessories: ['Watch', 'Bag', 'Cap', "Backpack", "Suitcase", "Wallet", "Glasses", "Sunglasses", "Ring", "Necklace", "Umbrella", "Belt", "Earrings"],
        Services: ['Membership', 'Booking', 'Gift card', "Ticket", "Voucher", "Certificate", "Menu", "Brochure", "Business card"],
        Other: ['Box', 'Pouch', 'Tube', "Sofa", "Chair", "Table", "Bed", "Lamp", "Vase", "Plant pot", "Book", "Notebook", "Pencil", "Pen", "Clock", "Mirror", "Basket", "Candle", "Soap", "Toothbrush", "Perfume", "Pillow", "Rug"]
    };
    const patterns = ['Plain', 'Stripes', 'Dots', 'Two tone'];
    const specifications = {
        Electronics: ['Model', 'Key feature'], Automotive: ['Powertrain', 'Trim'],
        Clothing: ['Fabric', 'Fit'], 'Food & Drink': ['Flavour', 'Pack size'],
        Software: ['Platform', 'Licence'], Accessories: ['Material', 'Size'],
        Services: ['Duration', 'What’s included'], Other: ['Variant', 'Size']
    };
    function appearance(category, design) {
        const styles = Object.hasOwn(designs, category) ? designs[category] : designs.Other;
        return {
            shape: Object.values(designs).flat().includes(design?.shape) ? design.shape : styles[0],
            colour: /^#[0-9a-f]{6}$/i.test(design?.colour) ? design.colour : '#a3e635',
            pattern: patterns.includes(design?.pattern) ? design.pattern : patterns[0],
            label: text(design?.label).trim().slice(0, 12),
            specs: [0, 1].map(i => text(design?.specs?.[i]).trim().slice(0, 40))
        };
    }
    function redesign(game, p, design) {
        if (game.bankrupt || !game.products.includes(p)) return false;
        p.design = appearance(p.category, design);
        return true;
    }

    const tactics = ['Growth', 'Value', 'Premium'];
    // A name is tied to the entrant ID (its absolute arrival week), not the
    // number of active firms. This keeps names unique even after rivals leave.
    const challengerRoots = [
        'Orbit', 'Summit', 'Atlas', 'Vertex', 'Horizon', 'Pioneer', 'Beacon', 'Lumen', 'Keystone', 'Meridian',
        'Silverbrook', 'Oakridge', 'Redwood', 'Cobalt', 'Clearwater', 'Evergreen', 'Fernwood', 'Ironbridge',
        'Crestwood', 'Highgate', 'Mapleford', 'Bluehaven', 'Falcon', 'Stonebridge', 'Ridgeway', 'Westfield',
        'Cloudcrest', 'Marigold', 'Sandstone', 'Brookside', 'Eastpoint', 'Foxglove', 'Ashbourne', 'Windward',
        'Copperleaf', 'Riverstone', 'Meadowbrook', 'Juniper', 'Harbourview', 'Starling', 'Amberline', 'Elmhurst',
        'Glenmore', 'Whitestone', 'Cedarvale', 'Silverfern', 'Solstice', 'Northwind', 'Rainford', 'Fairhaven',
        'Coralwood', 'Greenfield', 'Sable', 'Roseland', 'Kingsbridge', 'Larkspur', 'Springvale', 'Suncrest',
        'Everstone', 'Dovetail'
    ];
    const challengerSuffixes = ['Group', 'Industries', 'Works', 'Collective', 'Holdings', 'Solutions', 'Partners', 'Trading'];
    function challengerName(week) {
        const legacy = week % 15 !== 0;
        const index = Math.max(0, Math.floor(week / (legacy ? 10 : 15)) - 1);
        const root = challengerRoots[index % challengerRoots.length];
        // Reserve a separate suffix for old 10-week entrants, which used to
        // collide with 15-week entrants when their weeks rounded to one index.
        const block = Math.floor(index / challengerRoots.length);
        const suffix = legacy ? 'Enterprises' : challengerSuffixes[block % challengerSuffixes.length];
        const cycle = Math.floor(block / (legacy ? 1 : challengerSuffixes.length));
        return root + ' ' + suffix + (cycle ? ' ' + (cycle + 1) : '');
    }

    function rivals(industry, saved, locationName) {
        const firms = [
            ['rival-northstar', 'Northstar Group', 34, 32],
            ['rival-brightline', 'Brightline Industries', 27, 26],
            ['rival-apex', 'Apex Works', 41, 39]
        ];
        const market = regionalByName.get(locationName);
        if (market) for (const [i, rival] of firms.entries()) rival[1] = market.competitors[i];
        const byId = new Map(saved.map(r => [r.id, r]));
        if (saved.some(r => r.entered > 0)) {
            for (let i = firms.length - 1; i >= 0; i--) {
                if (!byId.has(firms[i][0])) firms.splice(i, 1);
            }
        }
        for (const r of byId.values()) {
            if (Number.isSafeInteger(r.entered) && r.entered > 0 && (r.entered % 10 === 0 || r.entered % 15 === 0) && r.id === 'entrant-' + r.entered) {
                firms.push([r.id, challengerName(r.entered) + (market ? ' · ' + locationName : ''), 45, 42, r.entered]);
            }
        }
        return firms.map(([id, name, rating, price, entered = 0], i) => {
            const r = byId.get(id) || {};
            return {
                id, name, industry, entered,
                reputation: clamp(number(r.reputation, rating), 100),
                averagePrice: Math.max(0.01, round(number(r.averagePrice, price * sector({industry}).scale))),
                unitsSold: count(r.unitsSold), revenue: round(Math.max(0, number(r.revenue))),
                lines: Math.max(1, count(r.lines)), move: text(r.move, 'Standard pricing'),
                strategy: text(r.strategy, tactics[i % tactics.length]),
                tactic: tactics.includes(r.tactic) ? r.tactic : tactics.includes(r.strategy) ? r.strategy : tactics[i % tactics.length],
                learning: clamp(number(r.learning), 1),
                lastSold: count(r.lastSold)
            };
        });
    }

    function restoreResult(last) {
        return last && count(last.week) ? {
                principal: number(last.principal), interest: number(last.interest), tax: number(last.tax),
                news: Array.isArray(last.news) ? last.news.map(x => text(x)) : [],
                week: count(last.week), missed: count(last.missed), sold: count(last.sold), revenue: round(number(last.revenue)),
                production: round(number(last.production)), wages: round(number(last.wages)),
                reputationChange: round(number(last.reputationChange))
            } : null;
    }

    function restoreState(data) {
        if (!data || !Array.isArray(data.products)) return null;
        const industry = text(data.industry, 'Other Services');
        const products = list(data.products).map((p, i) => {
            const price = Math.max(0.01, round(number(p.price, 1)));
            return {
                id: text(p.id, 'p-' + i), name: text(p.name, 'Unnamed product'),
                category: text(p.category, 'Other'), description: text(p.description),
                design: appearance(p.category, p.design),
                developmentCost: Math.max(0, round(number(p.developmentCost))),
                unitCost: Math.max(0.01, round(number(p.unitCost, price * 0.4))),
                features: restoreFeatures(p.features),
                tier: Math.min(upgrades.length, count(p.tier)), research: count(p.research),
                priceScale: clamp(number(p.priceScale, 1), 15) || 1,
                stock: count(p.stock), stockValue: count(p.stock) ? Math.max(0, round(number(p.stockValue))) : 0,
                stockOnly: Boolean(p.stockOnly), missed: count(p.missed), autoRestock: restockSettings(p.autoRestock),
                price, unitsSold: count(p.unitsSold), lastSold: count(p.lastSold),
                revenue: round(number(p.revenue)), active: p.active !== false
            };
        });
        // The original game already deducted development spending from cash.
        // Rebuild the missing history once, without replaying those payments.
        const legacy = !data.finances;
        const f = data.finances || {};
        const transactions = legacy ? [
            ...products.slice().reverse().map(p => ({
                date: 'Week 1', description: 'Product development: ' + p.name, amount: -p.developmentCost
            })),
            { date: 'Week 1', description: 'Starting owner capital', amount: STARTING_CAPITAL }
        ] : list(f.transactions).map(t => ({
            date: text(t.date), description: text(t.description, 'Transaction'), amount: round(number(t.amount))
        }));
        const last = data.lastWeek;
        const week = Math.max(1, count(data.week));
        const history = list(data.history).map((h, i, rows) => ({
            ...(i >= rows.length - DETAIL_LIMIT ? { result: restoreResult(h.week === last?.week ? last : h.result) } : {}),
            week: count(h.week), revenue: number(h.revenue), expenses: number(h.expenses),
            profit: number(h.profit), cash: number(h.cash), tax: round(number(h.tax, h.result?.tax || 0)), share: clamp(number(h.share), 100)
        }));
        const unreported = transactions.reduce((sum, t) =>
            t.date === 'Week ' + week && t.amount < 0 ? sum - t.amount : sum, 0);
        // Older saves have a location count but no names. Keep their existing bonuses.
        const expansions = count(data.expansions);
        const cities = Array.isArray(data.cities)
            ? [...new Set(data.cities.filter(city => ukCities.includes(city)))].slice(0, expansions + 1) : [];
        return {
            cities, expansions, locationName: text(data.locationName), strategy: restoreStrategy(data.strategy),
            difficulty: normalizeDifficulty(data.difficulty),
            repaid: count(data.repaid),
            awards: Object.fromEntries(milestones.filter(m => count(data.awards?.[m.id])).map(m => [m.id, count(data.awards[m.id])])),
            name: text(data.name, 'My Business'), industry, description: text(data.description),
            money: round(number(data.money, STARTING_CAPITAL)),
            restrictedCash: round(clamp(number(data.restrictedCash), Math.max(0, number(data.money, STARTING_CAPITAL)))),
            reputation: clamp(number(data.reputation), 100), week, history,
            event: Object.hasOwn(events, data.event) ? data.event : 'normal',
            warehouses: count(data.warehouses),
            loan: restoreLoan(data.loan),
            deficitWeeks: Math.min(3, count(data.deficitWeeks)), bankrupt: Boolean(data.bankrupt),
            competitors: rivals(industry, list(data.competitors), data.locationName),
            products,
            employees: list(data.employees).map((e, i) => ({
                id: text(e.id, 'e-' + i), name: text(e.name, 'Team member'), role: text(e.role, 'Operations'),
                skill: Math.min(3, count(e.skill)), level: Math.min(2, count(e.level)),
                morale: clamp(number(e.morale, 75), 100),
                salary: round(Math.max(0, number(e.salary, 400)))
            })),
            campaigns: list(data.campaigns).map((c, i) => ({
                id: text(c.id, 'c-' + i), name: text(c.name, 'Campaign'), channel: text(c.channel, 'Social media'),
                celebrity: text(c.celebrity).slice(0, 50),
                budget: round(number(c.budget)), boost: Math.max(0, number(c.boost)),
                weeksRemaining: Math.min(4, count(c.weeksRemaining))
            })),
            finances: {
                revenue: round(number(f.revenue)),
                expenses: legacy ? round(products.reduce((sum, p) => sum + p.developmentCost, 0)) : round(number(f.expenses)),
                weekExpenses: round(number(f.weekExpenses, unreported)),
                transactions: transactions.slice(0, LEDGER_LIMIT),
                trimmed: Boolean(f.trimmed || transactions.length > LEDGER_LIMIT ||
                    (transactions.length === 100 && f.trimmed === undefined))
            },
            lastWeek: restoreResult(last)
        };
    }

    // Only the active site's operations live on the main game object. The
    // company, calendar, ownership and shared pot never move during a swap.
    function locationState(site) {
        const { money, restrictedCash, products, warehouses, employees, campaigns, competitors, difficulty,
            reputation, event, loan, repaid, finances, history, lastWeek, locationName } = site;
        const { supplier, orders, contracts, interviews, department, acquisitions, acquisitionValues } = site.strategy;
        return { money, restrictedCash, products, warehouses, employees, campaigns, competitors, difficulty,
            reputation, event, loan, repaid, finances, history, lastWeek, locationName,
            strategy: { supplier, orders, contracts, interviews, department, acquisitions, acquisitionValues } };
    }

    const headquarters = game => game.cities[0] || 'Headquarters';
    const regionalLocationNames = game => expansionRegions.flatMap(region => (game.strategy[region.saveKey] || []).map(id => region.cities.find(city => city.id === id)?.name).filter(Boolean));
    const locationNames = game => [headquarters(game), ...game.cities.slice(1), ...game.strategy.countries, ...regionalLocationNames(game)];
    const locationStateFor = (game, name) => game.otherLocations[stableLocationKey(name)] || game.otherLocations[name];
    // A live team supplies its own authorisation callback. This WeakMap
    // never travels with a save, snapshot, device backup or a cloned game.
    const accessByCompany = new WeakMap();
    const packAllowed = (game, pack) => !pack || !accessByCompany.has(game) || accessByCompany.get(game)(pack);
    const siteAllowed = (game, name) => packAllowed(game, expansionPackForLocation(name));
    const tradingLocations = game => locationNames(game).filter(name => siteAllowed(game, name));
    const sites = game => [game, ...Object.values(game.otherLocations)];
    const total = (game, read) => round(sites(game).reduce((n, site) => n + read(site), 0));
    const totalCash = game => round(game.sharedMoney + total(game, site => site.money));

    // Share product availability, but never copy local stock, sales or spending.
    function syncCatalogue(game) {
        const locations = sites(game).filter(site => siteAllowed(game, site.locationName));
        const catalogue = new Map(locations.flatMap(site => site.products).map(p => [p.id, p]));
        for (const site of locations) {
            const existing = new Set(site.products.map(p => p.id));
            for (const p of catalogue.values()) {
                if (existing.has(p.id)) continue;
                site.products.push({ ...p, design: p.design ? JSON.parse(JSON.stringify(p.design)) : p.design,
                    developmentCost: 0, research: 0, stock: 0, stockValue: 0, stockOnly: false,
                    missed: 0, autoRestock: null, unitsSold: 0, lastSold: 0, revenue: 0 });
            }
        }
    }

    function restoreBranch(game, saved, event, name) {
        // Existing saves keep their balances. New branches receive a restricted grant in addBranch.
        return locationState(restoreState({
            ...saved, industry: game.industry, week: game.week, difficulty: saved ? (saved.difficulty ?? game.difficulty) : "Standard",
            locationName: name, money: saved?.money ?? 0, products: saved?.products ?? [],
            finances: saved?.finances ?? {}, event: saved?.event ?? event
        }));
    }

    function migrate(data, checkPack) {
        const game = restoreState(data);
        if (!game) return null;
        if (typeof checkPack === 'function') accessByCompany.set(game, checkPack);
        const names = locationNames(game);
        game.activeLocation = names.includes(data.activeLocation) ? data.activeLocation : names[0];
        game.locationName = game.activeLocation;
        game.sharedMoney = round(Math.max(0, number(data.sharedMoney)));
        game.newYearEvent = count(data.newYearEvent) < newYearEvents.length ? count(data.newYearEvent) : 0;
        game.branchSaleClaimed = Boolean(data.branchSaleClaimed);
        game.branchSaleCity = ukCities.includes(data.branchSaleCity) ? data.branchSaleCity : null;
        const saleWeek = count(data.branchSaleWeek);
        game.branchSaleWeek = saleWeek <= game.week && (game.branchSaleClaimed || !purchasesFrozen(saleWeek)) ? saleWeek : 0;
        game.branchSaleRandom = Boolean(data.branchSaleRandom);
        // The temporary Week 5 test was the only old offer tied to a city.
        if (game.branchSaleCity && !game.branchSaleRandom && !game.branchSaleClaimed) {
            if (game.lastWeek?.week === saleWeek - 1) {
                game.lastWeek.news = game.lastWeek.news.filter(item => item !== BRANCH_SALE_NEWS);
            }
            game.branchSaleWeek = 0;
            game.branchSaleCity = null;
        }
        game.otherLocations = {};
        for (const name of names) {
            if (name === game.activeLocation) continue;
            const key = stableLocationKey(name);
            const saved = data.otherLocations?.[key] || data.otherLocations?.[name];
            // Old locations get a stable opening event. Never reroll a saved week.
            const event = saved?.event ?? openingEvent(game, () => 0.5);
            game.otherLocations[key] = restoreBranch(game, saved, event, name);
        }
        syncCatalogue(game);
        return game;
    }

    function swapLocation(game, name) {
        if (!siteAllowed(game, name)) return false;
        const key = stableLocationKey(name);
        const activeKey = stableLocationKey(game.activeLocation);
        const next = locationStateFor(game, name);
        if (!locationNames(game).includes(name) || !next) return false;
        game.otherLocations[activeKey] = locationState(game);
        delete game.otherLocations[key];
        if (key !== name) delete game.otherLocations[name];
        Object.assign(game, next, {
            activeLocation: name,
            strategy: { ...game.strategy, ...next.strategy }
        });
        return true;
    }

    const transferableCash = site => round(Math.max(0, site.money - (site.restrictedCash || 0)));

    function transfer(game, direction, amount, target = null) {
        if (!siteAllowed(game, game.activeLocation) || !siteAllowed(game, target)) return false;
        if (game.bankrupt || !locationsUnlocked(game) || !['deposit', 'withdraw', 'branch'].includes(direction)) return false;
        const destination = direction === 'branch' && target !== game.activeLocation ? locationStateFor(game, target) : null;
        if (direction === 'branch' && !destination) return false;
        if (!validAmount(amount, 0.01, direction === 'withdraw' ? game.sharedMoney : transferableCash(game))) return false;
        if (destination) {
            transaction(game, 'Transfer to ' + target, -amount, true, false);
            transaction(destination, 'Transfer from ' + game.activeLocation, amount, true, false, game.week);
        } else {
            const delta = direction === 'deposit' ? amount : -amount;
            game.sharedMoney = round(game.sharedMoney + delta);
            transaction(game, direction === 'deposit' ? 'Transfer to shared pot' : 'Transfer from shared pot', -delta, true, false);
        }
        return true;
    }

    function transaction(game, description, amount, cashOnly = false, useGrant = true, week = game.week) {
        const f = game.finances;
        amount = round(amount);
        if (amount < 0 && useGrant) game.restrictedCash = round(Math.max(0, (game.restrictedCash || 0) + amount));
        game.money = round(game.money + amount);
        if (!cashOnly) {
            if (amount > 0) f.revenue = round(f.revenue + amount);
            else recordCost(game, -amount);
        }
        f.transactions.unshift({ date: 'Week ' + week, description, amount });
        if (f.transactions.length > LEDGER_LIMIT) {
            f.transactions.length = LEDGER_LIMIT;
            f.trimmed = true;
        }
    }

    function recordCost(game, amount) {
        const f = game.finances;
        f.expenses = round(f.expenses + amount);
        f.weekExpenses = round(f.weekExpenses + amount);
    }

    // Store closed weeks separately from the rolling cash ledger. Chart points
    // survive even when a busy company runs past the transaction limit.
    function recordHistory(game, week) {
        const market = game.competitors.reduce((total, r) => total + r.lastSold, week.sold);
        const expenses = game.finances.weekExpenses;
        game.history.push({
            result: restoreResult(week),
            week: game.week, revenue: week.revenue, expenses, tax: round(number(week.tax)),
            profit: round(week.revenue - expenses), cash: game.money,
            share: market ? round(100 * week.sold / market) : 0
        });
        if (game.history.length > DETAIL_LIMIT) delete game.history[game.history.length - DETAIL_LIMIT - 1].result;
        game.finances.weekExpenses = 0;
    }

    function taxYearReport(game) {
        const last = game.week - 1;
        if (last < TAX_YEAR_END) return null;
        const end = last - (last - TAX_YEAR_END) % WEEKS_PER_YEAR;
        const start = Math.max(1, end - WEEKS_PER_YEAR + 1);
        const rows = sites(game).flatMap(site => site.history.filter(row => row.week >= start && row.week <= end));
        if (!rows.length) return null;
        const { revenue, expenses } = rows.reduce((period, row) => {
            period.revenue += row.revenue;
            period.expenses += row.expenses;
            return period;
        }, { revenue: 0, expenses: 0 });
        const tax = round(rows.reduce((sum, row) => sum + number(row.tax), 0));
        return { start, end, revenue: round(revenue), expenses: round(expenses), tax,
            beforeTax: round(revenue - expenses + tax), profit: round(revenue - expenses) };
    }

    // A location pays tax once when its tax year closes. Losses in that
    // location offset its profits within the period, never another location's.
    function settleTax(game, week) {
        if (calendarWeek(game.week).week !== TAX_YEAR_END) return;
        const start = Math.max(1, game.week - WEEKS_PER_YEAR + 1);
        const pastProfit = game.history.filter(row => row.week >= start && row.week < game.week)
            .reduce((sum, row) => sum + row.profit, 0);
        const taxable = Math.max(0, round(pastProfit + week.revenue - game.finances.weekExpenses));
        const rate = taxRate(game);
        week.tax = round(taxable * rate / 100);
        if (week.tax > 0) transaction(game, 'Tax year payment · ' + rate + '% (' + game.difficulty + ')', -week.tax);
        week.news.push('Tax year closed · ' + rate + '% local tax · £' + week.tax.toFixed(2) + ' paid.');
    }

    const capacity = game => 250 * (game.warehouses + (game.industry === 'Retail' ? 2 : 1));
    const stocked = game => game.products.reduce((sum, p) => sum + p.stock, 0);
    const inventory = game => round(game.products.reduce((sum, p) => sum + p.stockValue, 0));
    const warehousePrice = game => 2500 + game.warehouses * 1000;
    function growWarehouse(game) {
        if (!canPurchase(game)) return false;
        const cost = warehousePrice(game);
        if (cost > game.money) return false;
        transaction(game, 'Warehouse expansion', -cost);
        game.warehouses++;
        return true;
    }
    const events = {
        normal: { name: 'Steady market', description: 'Demand and supply are stable.' },
        viral: { name: 'Going viral', description: 'A popular review increases demand by 40%.', demand: 1.4 },
        shortage: { name: 'Supply shortage', description: 'Manufacturing and made-to-order costs rise 25%. Stored units keep their original cost.', cost: 1.25 },
        slowdown: { name: 'Economic slowdown', description: 'Customer demand falls by 25%.', demand: 0.75 },
        surplus: { name: 'Supplier sale', description: 'Production costs fall 20%. A good week to fill the warehouse.', cost: 0.8 },
        festival: { name: 'Local festival', description: 'Customer demand rises by 20%.', demand: 1.2 }
    };
    const singleEvents = Object.keys(events).filter(key => key !== 'normal');
    // Enough local events to give every UK city and overseas market a
    // different outcome even when the entire network is open.
    const localEvents = [
        ['showcase', 'Local showcase', 'demand', 16],
        ['detour', 'Road diversions', 'demand', -12],
        ['referrals', 'Customer referrals', 'demand', 18],
        ['weather', 'Stormy weather', 'demand', -9],
        ['visitors', 'Tourist season', 'demand', 14],
        ['rival', 'Rival promotion', 'demand', -14],
        ['press', 'Local press coverage', 'demand', 22],
        ['quiet', 'Quiet shopping week', 'demand', -6],
        ['exhibition', 'Trade exhibition', 'demand', 12],
        ['closures', 'Transport disruption', 'demand', -10],
        ['repeat', 'Returning customers', 'demand', 10],
        ['renovation', 'Street repairs', 'demand', -8],
        ['materials', 'Materials discount', 'cost', -12],
        ['fuel', 'Fuel surcharge', 'cost', 8],
        ['energy', 'Lower energy rates', 'cost', -7],
        ['freight', 'Freight delays', 'cost', 11],
        ['packaging', 'Packaging discount', 'cost', -6],
        ['maintenance', 'Equipment maintenance', 'cost', 14],
        ['routes', 'Faster freight routes', 'cost', -9],
        ['parts', 'Parts shortage', 'cost', 16],
        ['capacity', 'Spare factory capacity', 'cost', -14],
        ['overtime', 'Overtime costs', 'cost', 7],
        ['wholesale', 'Wholesale discount', 'cost', -10],
        ['shipping', 'Higher delivery charges', 'cost', 10]
    ];
    for (const [key, name, effect, percent] of localEvents) {
        const subject = effect === 'cost' ? 'Production costs' : 'Customer demand';
        const verb = percent > 0 ? 'up' : 'down';
        events[key] = { name, description: `${subject} ${verb} ${Math.abs(percent)}% this week.`, [effect]: (100 + percent) / 100 };
    }
    function nextEvent(game, random) {
        if (game.event !== 'normal' || random() >= 0.4) return 'normal';
        return singleEvents[Math.floor(random() * singleEvents.length)] || 'normal';
    }
    // Deal events without replacement for each trading week.
    function drawEvent(pool, random, previous) {
        if (!pool.length) pool.push(...Object.keys(events));
        const choices = pool.length > 1 ? pool.filter(key => key !== previous) : pool;
        const event = choices[Math.floor(random() * choices.length)] || choices[0];
        pool.splice(pool.indexOf(event), 1);
        return event;
    }
    function openingEvent(game, random) {
        const used = new Set(sites(game).map(site => site.event));
        return drawEvent(Object.keys(events).filter(key => !used.has(key)), random, game.event);
    }
    function addBranch(game, name, grant = true) {
        const site = restoreBranch(game, null, openingEvent(game, Math.random), name);
        game.otherLocations[stableLocationKey(name)] = site;
        if (grant) {
            site.restrictedCash = BRANCH_GRANT;
            transaction(site, 'Restricted branch opening grant', BRANCH_GRANT, true, false, game.week);
        }
        syncCatalogue(game);
    }

    function productionFactor(game, p) {
        const ops = staffPower(game, 'Operations');
        const market = regionalByName.get(game.locationName || game.activeLocation);
        const localCost = (market?.operatingCost || 1) * (market?.inflation || 1);
        return Math.max(0.75, 1 - ops * 0.05) * supplyFactor(game) * featureCost(p) * economyFactor(game) *
            localCost * (p?.tier >= 1 ? 0.85 : 1) * (events[game.event].cost || 1);
    }
    const batchDiscount = game => game.industry === 'Food & Drink' ? 20 : 10;
    function batchCost(game, p, quantity, automatic = false) {
        const base = round(Math.max(0.01 * quantity, quantity * p.unitCost * productionFactor(game, p) * (1 - batchDiscount(game) / 100)));
        return automatic ? round(base * 1.05) : base;
    }
    function manufacture(game, p, quantity, automatic = false) {
        if (!canPurchase(game)) return false;
        if (!game.products.includes(p) || !Number.isSafeInteger(quantity) || quantity < 1 ||
            quantity + stocked(game) + game.strategy.orders.reduce((n,o) => n+o.quantity,0) > capacity(game)) return false;
        const cost = batchCost(game, p, quantity, automatic);
        if (!validAmount(cost, 0.01, game.money)) return false;
        const description = automatic ? ': auto-restocked ' : ': manufactured ';
        transaction(game, p.name + description + quantity + ' units', -cost, true);
        p.stock += quantity;
        p.stockValue = round(p.stockValue + cost);
        return true;
    }

    function restockSettings(settings) {
        const { threshold, quantity } = settings || {};
        if (!Number.isSafeInteger(threshold) || threshold < 0 || !Number.isSafeInteger(quantity) || quantity < 1) return null;
        return { threshold, quantity };
    }

    function configureRestock(game, product, settings) {
        if (game.bankrupt || !game.products.includes(product)) return false;
        if (settings === null) {
            product.autoRestock = null;
            return true;
        }
        const config = restockSettings(settings);
        if (!config || config.threshold >= capacity(game) || config.quantity > capacity(game)) return false;
        product.autoRestock = config;
        return true;
    }

    function autoRestock(game, week) {
        if (!canPurchase(game)) return;
        for (const product of game.products) {
            const config = product.autoRestock;
            if (!config || !product.active || product.stock - reservedStock(game, product) > config.threshold) continue;
            if (manufacture(game, product, config.quantity, true)) {
                week.news.push(product.name + ': automatically restocked ' + config.quantity + ' units.');
            } else {
                week.news.push(product.name + ': auto-restock skipped. Check local cash and warehouse space.');
            }
        }
    }
    // Stock is an asset until sold. Moving its weighted cost into expenses
    // must not deduct the cash a second time.
    function reservedStock(game, p) {
        return Math.min(p.stock, game.strategy.contracts.filter(c => c.status === 'Active' && c.product === p.id)
            .reduce((n,c) => n + c.quantity, 0));
    }
    function fulfil(game, p, units) {
        const held = Math.min(p.stock - reservedStock(game,p), units);
        const prepaid = held ? round(p.stockValue * held / p.stock) : 0;
        p.stock -= held;
        p.stockValue = round(p.stockValue - prepaid);
        recordCost(game, prepaid);
        const made = units - held;
        const cost = round(Math.max(0.01 * made, made * p.unitCost * productionFactor(game, p)));
        if (cost) transaction(game, p.name + ': production costs', -cost);
        return round(prepaid + cost);
    }

    // New applications pay one fixed charge over the entire term. Older saves
    // continue paying the weekly rate on their declining principal.
    function loanRate(amount, game) {
        const percent = difficultyOf(game).loan[amount < 10000 ? 0 : 1];
        const cycle = game?.strategy?.cycle;
        const adjustment = cycle === 'Recession' ? 2 : cycle === 'Expansion' ? -2 : 0;
        return (percent + adjustment) / 100;
    }
    function loanQuote(amount, weeks, game) {
        if (!validAmount(amount, 100) || !Number.isInteger(weeks) || weeks < 1 || weeks > 104) return null;
        const rate = loanRate(amount, game);
        const amountInPence = Math.round(amount * 100);
        const interestLeft = Math.round(amountInPence * Math.round(rate * 100) / 100) / 100;
        return { amount, weeks, rate, balance: amount, weeksLeft: weeks, interestLeft };
    }
    function restoreLoan(data) {
        if (!data || number(data.balance) <= 0) return null;
        const balance = round(number(data.balance));
        const weeksLeft = Math.max(1, count(data.weeksLeft));
        if (data.interestLeft == null) return { balance, weeksLeft, rate: number(data.rate, 0.01) };
        const quote = loanQuote(data.amount, data.weeks);
        if (!quote) throw new Error('Invalid loan terms');
        return { ...quote, rate: number(data.rate, quote.rate), balance, weeksLeft, interestLeft: round(number(data.interestLeft)),
            purpose: text(data.purpose).slice(0, 120) };
    }
    const settlement = loan => round(loan.balance + (loan.interestLeft || 0));
    function payment(loan) {
        if (!loan) return { principal: 0, interest: 0, total: 0 };
        const split = remaining => Math.round(Math.round(remaining * 100) / loan.weeksLeft) / 100;
        const principal = split(loan.balance);
        const interest = loan.interestLeft == null ? round(loan.balance * loan.rate) : split(loan.interestLeft);
        return { principal, interest, total: round(principal + interest) };
    }
    function borrow(game, application) {
        const { amount, weeks, purpose } = application || {};
        const quote = loanQuote(amount, weeks, game);
        if (game.bankrupt || sites(game).some(site => site.loan) || !quote ||
            typeof purpose !== 'string' || !purpose.trim() || purpose.trim().length > 120) return false;
        game.loan = { ...quote, purpose: purpose.trim() };
        transaction(game, 'Loan received · ' + game.loan.purpose, amount, true);
        return true;
    }
    function payOff(game) {
        if (game.bankrupt || !game.loan || game.money < settlement(game.loan)) return false;
        if (game.loan.interestLeft) transaction(game, 'Loan interest', -game.loan.interestLeft);
        transaction(game, 'Early loan repayment', -game.loan.balance, true);
        game.repaid++;
        game.loan = null;
        return true;
    }
    function settleBank(game, week) {
        const due = payment(game.loan);
        week.interest = due.interest;
        week.principal = due.principal;
        if (game.loan) {
            transaction(game, 'Loan interest', -due.interest);
            transaction(game, 'Loan principal', -due.principal, true);
            game.loan.balance = round(game.loan.balance - due.principal);
            if (game.loan.interestLeft != null) game.loan.interestLeft = round(game.loan.interestLeft - due.interest);
            if (!--game.loan.weeksLeft) {
                game.loan = null;
                game.repaid++;
                week.news.push('Loan repaid in full.');
            }
        }
    }

    function valueOfCompany(game) {
        const invested = game.strategy.financial.cashReserves + game.strategy.financial.bonds.reduce((sum, bond) => sum + bond.value, 0);
        const assets = total(game, site => inventory(site) - (site.loan?.balance || 0) +
            Object.values(site.strategy.acquisitionValues).reduce((a,b) => a+b, 0) +
            site.strategy.orders.reduce((a,o) => a+o.cost, 0) +
            site.products.reduce((n, p) => n + p.developmentCost * 0.5, 0) + site.reputation * 200);
        const profit = total(game, site => site.finances.revenue - site.finances.expenses);
        return round(Math.max(0, totalCash(game) + assets + portfolioValue(game) + invested + game.expansions * 6000 + Math.max(0, profit) * 0.5));
    }

    function launch(game, product) {
        if (!canPurchase(game)) return false;
        if (!product.name || !product.description || !product.category ||
            !validAmount(product.developmentCost, 100, game.money) ||
            !validAmount(product.unitCost) || !validAmount(product.price)) return false;
        transaction(game, 'Product development: ' + product.name, -product.developmentCost);
        game.products.push({ ...product, design: appearance(product.category, product.design), features: restoreFeatures(product.features), tier: 0, research: 0, priceScale: sector(game).scale, stock: 0, stockValue: 0, stockOnly: false, missed: 0, autoRestock: null,
            id: id('p'), unitsSold: 0, lastSold: 0, revenue: 0, active: true });
        syncCatalogue(game);
        return true;
    }

    function campaignBoost(budget, channel, celebrity, industry) {
        const match = channel === celebrityChannel && Object.hasOwn(celebrities, celebrity) && celebrities[celebrity].includes(industry);
        return round(Math.min(50, Math.sqrt(budget / 1000) * 11 * channels[channel] * (match ? 1.25 : 1)));
    }

    function campaign(game, name, channel, budget, partner = '') {
        if (!canPurchase(game)) return false;
        if (!name || !Object.hasOwn(channels, channel) || !validAmount(budget, 100, game.money)) return false;
        const celebrity = channel === celebrityChannel && typeof partner === 'string' ? partner.trim() : '';
        if (channel === celebrityChannel && (!celebrity || celebrity.length > 50)) return false;
        transaction(game, 'Marketing: ' + name + (celebrity ? ' · ' + celebrity : ''), -budget);
        const boost = campaignBoost(budget, channel, celebrity, game.industry);
        game.campaigns.push({ id: id('c'), name, channel, celebrity, budget, boost, weeksRemaining: 4 });
        return true;
    }

    function hire(game, name, role, salary) {
        if (game.bankrupt) return false;
        if (!name || !Object.hasOwn(salaries, role) || !validAmount(salary, 100, 10000)) return false;
        game.employees.push({ id: id('e'), name, role, salary, skill: 0, level: 0, morale: 75 });
        return true;
    }
    const grades = ['Associate', 'Senior', 'Lead'];
    const trainingCost = e => 600 * (e.skill + 1);
    const payAfterPromotion = e => round(Math.max(e.salary * 1.2, salaries[e.role] || 400));
    function train(game, e) {
        if (!canPurchase(game)) return false;
        if (!game.employees.includes(e) || e.skill >= 3 || game.money < trainingCost(e)) return false;
        transaction(game, e.name + ': training', -trainingCost(e));
        e.skill++;
        e.morale = Math.min(100, e.morale + 12);
        return true;
    }
    function promote(game, e) {
        if (game.bankrupt) return false;
        if (!game.employees.includes(e) || e.level >= 2 || e.skill <= e.level) return false;
        e.level++;
        e.salary = payAfterPromotion(e);
        e.morale = Math.min(100, e.morale + 20);
        return true;
    }
    function performance(e) {
        return (1 + e.skill * 0.2 + e.level * 0.3) * (e.morale < 35 ? 0.7 : 1);
    }
    function staffPower(game, role) {
        const managers = game.employees.filter(e => e.role === 'Management').length;
        const multiplier = (game.industry === 'Other Services' ? 1.25 : 1) *
            (role === 'Management' ? 1 : 1 + Math.min(0.3, managers * 0.1));
        return multiplier * game.employees.reduce((sum, e) => sum + (e.role === role ? performance(e) : 0), 0);
    }
    function updateMorale(game, week, change) {
        change += Math.min(6, Math.round(3 * staffPower(game, 'Human resources')));
        game.employees = game.employees.filter(e => {
            const underpaid = e.salary < (salaries[e.role] || 400);
            const delta = (underpaid ? -9 : 1) + (game.money < 0 ? -8 : 0) + change;
            const before = e.morale;
            e.morale = clamp(e.morale + delta, 100);
            if (!e.morale) week.news.push(e.name + ' resigned after morale fell to zero.');
            else if (before >= 35 && e.morale < 35) week.news.push(e.name + ' has low morale. Consider training or a promotion.');
            return e.morale > 0;
        });
    }

    const payroll = game => round(game.employees.reduce((total, e) => total + e.salary, 0) *
        (regionalByName.get(game.locationName || game.activeLocation)?.wages || 1));
    const baseExpansionCost = game => 12000 + game.expansions * 8000;
    const branchSaleActive = game => game.branchSaleWeek === game.week && !game.branchSaleClaimed &&
        canPurchase(game) && baseExpansionCost(game) > BRANCH_SALE_PRICE;
    const expansionCost = game => branchSaleActive(game) ? BRANCH_SALE_PRICE : baseExpansionCost(game);

    function openCalendarWeek(game, random) {
        const { year, week } = calendarWeek(game.week);
        if (week === 1) game.newYearEvent = Math.floor(random() * newYearEvents.length);
        if (!canPurchase(game) || game.cities.length !== game.expansions + 1 ||
            game.cities.length === ukCities.length ||
            baseExpansionCost(game) <= BRANCH_SALE_PRICE ||
            (game.branchSaleWeek && calendarWeek(game.branchSaleWeek).year === year) ||
            !ukUnlocked(game)) return;
        if (random() < 0.125) {
            game.branchSaleWeek = game.week;
            game.branchSaleClaimed = false;
            const remaining = ukCities.filter(city => !game.cities.includes(city));
            game.branchSaleCity = remaining[Math.floor(random() * remaining.length)];
            game.branchSaleRandom = true;
        }
    }

    const ukUnlocked = game => Boolean(game.awards.uk) || valueOfCompany(game) >= ukTarget;
    const overseasUnlocked = game => Boolean(game.awards.overseas) || valueOfCompany(game) >= overseasTarget;
    const locationsUnlocked = game => ukUnlocked(game) || overseasUnlocked(game) ||
        game.expansions > 0 || game.strategy.countries.length > 0 || regionalLocationNames(game).length > 0;
    const availableCity = (game, city) => ukCities.includes(city) && !game.cities.includes(city);

    function nameLocation(game, city) {
        if (game.bankrupt || game.activeLocation !== headquarters(game) ||
            game.cities.length >= game.expansions + 1 || !availableCity(game, city)) return false;
        if (game.cities.length) addBranch(game, city, false);
        else {
            game.activeLocation = city;
            game.locationName = city;
        }
        game.cities.push(city);
        return true;
    }

    function expand(game, city) {
        if (!canPurchase(game) || !ukUnlocked(game) || game.cities.length !== game.expansions + 1 ||
            !availableCity(game, city) || (branchSaleActive(game) && game.branchSaleCity && city !== game.branchSaleCity)) return false;
        const cost = expansionCost(game);
        if (transferableCash(game) < cost) return false;
        const sale = branchSaleActive(game);
        award(game); // Record the qualifying valuation before deducting the entry fee.
        transaction(game, 'Business expansion: ' + city, -cost, false, false);
        addBranch(game, city);
        game.cities.push(city);
        game.expansions++;
        if (sale) game.branchSaleClaimed = true;
        return true;
    }

    const upgrades = [
        { name: 'Automation', cost: 2000, weeks: 2, effect: 'Reduce new production costs by 15%.' },
        { name: 'Premium edition', cost: 4000, weeks: 3, effect: 'Raise the guide price by 30%.' },
        { name: 'Wider distribution', cost: 7500, weeks: 4, effect: 'Reach 25% more customers.' }
    ];
    function researchOffer(game, p) {
        const upgrade = upgrades[p.tier];
        if (!upgrade) return null;
        const cost = round(upgrade.cost * (game.industry === 'Technology' ? 0.8 : 1));
        const weeks = upgrade.weeks - (staffPower(game, 'Product development') >= 1 ? 1 : 0);
        return { ...upgrade, cost, weeks };
    }
    function research(game, p) {
        if (!canPurchase(game) || !game.products.includes(p) || p.research) return false;
        const offer = researchOffer(game, p);
        if (!offer || game.money < offer.cost) return false;
        transaction(game, p.name + ': ' + offer.name + ' research', -offer.cost);
        p.research = offer.weeks;
        return true;
    }
    function progressResearch(game, week) {
        for (const p of game.products) {
            if (p.research && p.tier < upgrades.length && --p.research === 0) {
                week.news.push(p.name + ' unlocked ' + upgrades[p.tier].name + '.');
                p.tier++;
            }
        }
    }
    function referencePrice(budget, game, p) {
        const scale = p?.priceScale ?? (game ? sector(game).scale : 1);
        const quality = p?.tier >= 2 ? 1.3 : 1;
        return round((35 + Math.min(35, Math.sqrt(budget) / 5)) * quality * scale);
    }

    // Retained for compatibility; competition no longer reduces player demand by a blanket percentage.
    const rivalPressure = () => 0;

    const activeRivals = game => game.competitors.filter(r => !game.strategy.acquisitions.includes(r.id));

    const marketValue = r => round(r.revenue + r.unitsSold * 20 + r.reputation * 100);

    function enterRival(game, week) {
        if (game.week % 15 || game.competitors.some(r => r.entered === game.week)) return;
        // An established firm enters with prior sales. Its opening lead is
        // calculated once, against this location's results after trading.
        const lead = 1 + difficultyOf(game).lead;
        const name = challengerName(game.week) + (regionalByName.has(game.locationName || game.activeLocation) ?
            ' · ' + (game.locationName || game.activeLocation) : '');
        const units = game.products.reduce((sum,p) => sum + p.unitsSold, 0);
        const lastSold = Math.max(week.sold + 1, Math.ceil(week.sold * lead), Math.ceil(20 / sector(game).scale));
        const unitsSold = Math.max(units + 1, Math.ceil(units * lead), lastSold);
        const averagePrice = round(marketPrice(game) * 0.95);
        const reputation = Math.min(100, Math.max(45, game.reputation + 5));
        const playerValue = marketValue({ revenue: game.finances.revenue, unitsSold: units, reputation: game.reputation });
        // Round the target upward to pennies so the entrant never starts below 130%.
        const openingValue = Math.ceil(playerValue * 130) / 100;
        const revenue = round(Math.max(game.finances.revenue * lead, lastSold * averagePrice,
            openingValue - unitsSold * 20 - reputation * 100));
        game.competitors.push({
            id: 'entrant-' + game.week, name, industry: game.industry, entered: game.week,
            reputation, averagePrice,
            unitsSold, lastSold, revenue,
            lines: Math.max(2, game.products.length), move: 'Entered the market', strategy: tactics[game.competitors.length % 3],
            tactic: tactics[game.competitors.length % 3], learning: 0
        });
        week.news.push(name + ' entered the market ahead of you. Check Competition to see the gap.');
        while (activeRivals(game).length > 10) {
            const lowest = rankings(game).filter(r => !r.player).pop();
            game.competitors = game.competitors.filter(r => r.id !== lowest.id);
            week.news.push(lowest.name + ' exited the market as the lowest-ranked competitor.');
        }
    }

    function marketPrice(game) {
        return 42 * sector(game).scale;
    }

    function tradeRivals(game, playerSales, random) {
        const pressure = Math.min(0.35, playerSales / 300);
        const base = marketPrice(game);
        const prices = game.products.filter(p => p.active).map(p => p.price);
        const playerPrice = prices.length ? Math.min(...prices) : base;
        for (const [index, rival] of game.competitors.entries()) {
            const style = tactics.includes(rival.tactic) ? tactics.indexOf(rival.tactic) : index % tactics.length;
            const tactic = rival.tactic = tactics[style];
            rival.strategy = game.strategy.cycle === 'Recession' ? 'Cost control' : tactic;
            const appeal = Math.max(0.8, Math.min(1.35, base / rival.averagePrice)) *
                (tactic === 'Growth' ? 1.08 : tactic === 'Value' ? 1.04 : 0.96);
            const variety = 1 + Math.min(0.35, (rival.lines - 1) * 0.04);
            const skill = difficultyOf(game).sales * (1 + (rivalRating(game, rival) - difficultyOf(game).stars) * 0.08) *
                (1 + clamp(number(rival.learning), 1) * 0.8);
            const units = game.strategy.acquisitions.includes(rival.id) ? 0 : Math.floor((11 + rival.reputation / 4 + random() * 12) * (1 - pressure) *
                skill * appeal * variety / Math.pow(sector(game).scale, 0.9));
            rival.lastSold = units;
            rival.unitsSold += units;
            rival.revenue = round(rival.revenue + units * rival.averagePrice);
            rival.reputation = round(Math.min(100, rival.reputation + units * 0.035));

            // Rival moves are visible before the player sets next week's prices.
            const cycle = game.strategy.cycle === 'Recession' ? 0.93 :
                game.strategy.cycle === 'Expansion' && style === 0 ? 1.06 : 1;
            const target = base * [0.94, 0.78, 1.12][style] * cycle;
            if ((game.week + index * 2) % 6 === 0) {
                rival.lines++;
                rival.move = 'Launched product ' + rival.lines;
                rival.averagePrice = round(target * 1.05);
            } else if (prices.length && (playerSales > units || playerPrice < rival.averagePrice || style === 1)) {
                rival.averagePrice = round(Math.max(base * 0.55, Math.min(target, playerPrice * 0.95)));
                rival.move = rival.averagePrice < playerPrice ? 'Undercutting your price' : 'Holding a price floor';
            } else {
                rival.averagePrice = round(target);
                rival.move = style === 2 ? 'Premium pricing' : 'Standard pricing';
            }
        }
    }

    function rankings(game) {
        const player = {
            name: game.name, revenue: game.finances.revenue, reputation: game.reputation,
            unitsSold: game.products.reduce((sum, p) => sum + p.unitsSold, 0),
            lastSold: game.lastWeek?.sold || 0, player: true
        };
        return [player, ...activeRivals(game)]
            .map(r => ({ ...r, score: marketValue(r) }))
            .sort((a, b) => b.score - a.score);
    }

    function marketRows(game) {
        const rows = rankings(game);
        const listings = game.products.filter(p => p.active);
        const price = listings.length ? round(listings.reduce((sum,p) => sum + p.price, 0) / listings.length) : null;
        const sold = rows.reduce((sum,r) => sum + r.lastSold, 0);
        const quality = listings.length ? round(listings.reduce((sum,p) => sum + Math.min(100, 50 + [0,20,12,0][restoreFeatures(p.features)] + (p.tier >= 2 ? 30 : 0)), 0) / listings.length) : null;
        return rows.map((r,i) => ({
            ...r, rank: i + 1, averagePrice: r.player ? price : r.averagePrice,
            quality: r.player ? quality : Math.min(100, Math.max(0, round(35 + r.reputation * 0.45 + (r.strategy === 'Premium' ? 20 : r.strategy === 'Value' ? -10 : 0)))),
            lines: r.player ? listings.length : r.lines,
            difficulty: r.player ? null : rivalRating(game, r),
            share: sold ? 100 * r.lastSold / sold : null
        }));
    }

    const unitsSold = g => total(g, s => s.products.reduce((n,p) => n + p.unitsSold, 0));
    const weeksTraded = g => Math.max(g.week - 1, g.lastWeek?.week || 0);
    const teamSize = g => total(g, s => s.employees.length);
    const profits = g => total(g, s => s.finances.revenue - s.finances.expenses);
    const completedContracts = g => total(g, s => s.strategy.contracts.filter(c => c.status === 'Completed').length);
    const milestones = [
        { id: 'first', title: 'First customer', goal: 'Sell your first unit', target: 1, read: unitsSold },
        { id: 'stock', title: 'Stocked up', goal: 'Store 50 units', target: 50, read: g => total(g, stocked) },
        { id: 'team', title: 'Team builder', goal: 'Employ three people', target: 3, read: teamSize },
        { id: 'group', title: 'Branching out', goal: 'Operate two locations', target: 2, read: g => locationNames(g).length },
        { id: 'profit', title: 'In the black', goal: 'Reach £1,000 in lifetime profit', target: 1000, read: profits },
        { id: 'trust', title: 'Household name', goal: 'Reach 75 reputation at one location', target: 75, read: g => Math.max(...sites(g).map(s => s.reputation)) },
        { id: 'leader', title: 'Market leader', goal: 'Rank first in your industry', target: 1, read: g => sites(g).some(s => rankings(s)[0].player) ? 1 : 0 },
        { id: 'million', title: 'Seven figures', goal: 'Reach £1m in sales', target: 1000000, read: g => total(g, s => s.finances.revenue) },
        { id: 'uk', title: 'UK expansion', goal: `Reach a ${formatTarget(ukTarget)} valuation to open UK branches`, target: ukTarget, read: valueOfCompany },
        { id: 'overseas', title: 'International expansion', goal: `Reach a ${formatTarget(overseasTarget)} valuation to enter overseas markets`, target: overseasTarget, read: valueOfCompany },
        { id: 'billion', title: 'Unicorn', goal: 'Reach a £1bn valuation', target: 1000000000, read: valueOfCompany },
        { id: 'hundred', title: 'Triple digits', goal: 'Sell 100 units', target: 100, read: unitsSold },
        { id: 'thousand', title: 'In demand', goal: 'Sell 1,000 units', target: 1000, read: unitsSold },
        { id: 'volume', title: 'Mass market', goal: 'Sell 10,000 units', target: 10000, read: unitsSold },
        { id: 'range', title: 'Spoilt for choice', goal: 'Own three products', target: 3, read: g => total(g, s => s.products.length) },
        { id: 'label', title: 'Own label', goal: 'Put your own label on a product', target: 1, read: g => total(g, s => s.products.filter(p => p.design?.label).length) },
        { id: 'lab', title: 'Breakthrough', goal: 'Complete a research project', target: 1, read: g => total(g, s => s.products.filter(p => p.tier).length) },
        { id: 'perfect', title: 'Fully upgraded', goal: 'Finish all research on one product', target: 3, read: g => Math.max(0,...sites(g).flatMap(s => s.products.map(p => p.tier))) },
        { id: 'full', title: 'Packed to the rafters', goal: 'Store 250 units at once', target: 250, read: g => total(g, stocked) },
        { id: 'space', title: 'Room to grow', goal: 'Expand a warehouse', target: 1, read: g => total(g, s => s.warehouses) },
        { id: 'deal', title: 'Signed and delivered', goal: 'Deliver a contract', target: 1, read: completedContracts },
        { id: 'deals', title: 'Reliable partner', goal: 'Deliver ten contracts', target: 10, read: completedContracts },
        { id: 'campaigns', title: 'On every screen', goal: 'Launch five campaigns', target: 5, read: g => total(g, s => s.campaigns.length) },
        { id: 'celeb', title: 'Star power', goal: 'Book a celebrity promotion', target: 1, read: g => total(g, s => s.campaigns.filter(c => c.celebrity).length) },
        { id: 'trained', title: 'Top of the class', goal: 'Fully train an employee', target: 3, read: g => Math.max(0,...sites(g).flatMap(s => s.employees.map(e => e.skill))) },
        { id: 'lead', title: 'Moving up', goal: 'Promote someone to lead', target: 2, read: g => Math.max(0,...sites(g).flatMap(s => s.employees.map(e => e.level))) },
        { id: 'team10', title: 'All hands', goal: 'Employ ten people', target: 10, read: teamSize },
        { id: 'roles', title: 'Full house', goal: 'Employ every type of specialist', target: Object.keys(salaries).length, read: g => new Set(sites(g).flatMap(s => s.employees.map(e => e.role)).filter(r => Object.hasOwn(salaries, r))).size },
        { id: 'repaid', title: 'Paid in full', goal: 'Clear a business loan', target: 1, read: g => total(g, s => s.repaid) },
        { id: 'funded', title: 'Backed', goal: 'Bring in a private investor', target: 1, read: g => g.strategy.shareholders.filter(h => h.name !== 'Public shareholders').length },
        { id: 'listed', title: 'Opening bell', goal: 'List your company', target: 1, read: g => Number(g.strategy.listed) },
        { id: 'acquired', title: 'Buyout', goal: 'Acquire a competitor', target: 1, read: g => total(g, s => s.strategy.acquisitions.length) },
        { id: 'empire', title: 'Consolidation', goal: 'Acquire five competitors', target: 5, read: g => total(g, s => s.strategy.acquisitions.length) },
        { id: 'margin', title: 'Making money', goal: 'Earn £25,000 in lifetime profit', target: 25000, read: profits },
        { id: 'fortune', title: 'Six figures', goal: 'Earn £100,000 in lifetime profit', target: 100000, read: profits },
        { id: 'scale', title: 'Scaling up', goal: 'Reach a £100k valuation', target: 100000, read: valueOfCompany },
        { id: 'tenmillion', title: 'Eight figures', goal: 'Reach a £10m valuation', target: 10000000, read: valueOfCompany },
        { id: 'network', title: 'On the high street', goal: 'Open five UK locations', target: 5, read: g => g.cities.length },
        { id: 'international', title: 'First passport', goal: 'Open an overseas location', target: 1, read: g => g.strategy.countries.length + regionalLocationNames(g).length },
        { id: 'global', title: 'Everywhere', goal: 'Open all 30 locations', target: 30, read: g => g.cities.length + g.strategy.countries.length },
        { id: 'renown', title: 'Five stars', goal: 'Reach 100 reputation at one location', target: 100, read: g => Math.max(...sites(g).map(s => s.reputation)) },
        { id: 'comeback', title: 'Back on top', goal: 'Overtake a new challenger by market value', target: 1, read: g => Number(sites(g).some(s => {
            const rows = rankings(s);
            const player = rows.find(r => r.player);
            return rows.some(r => r.entered && r.score < player.score);
        })) },
        { id: 'year', title: 'First anniversary', goal: 'Trade for 52 weeks', target: 52, read: weeksTraded },
        { id: 'veteran', title: 'Still trading', goal: 'Trade for 104 weeks', target: 104, read: weeksTraded }
    ];
    function award(game) {
        const earned = [];
        for (const m of milestones) {
            if (!game.awards[m.id] && round(m.read(game)) >= m.target) {
                game.awards[m.id] = game.week;
                earned.push(m.title);
            }
        }
        return earned;
    }

    function decisions(game) {
        const options = [
            { id: 'standard', label: 'Keep the plan', detail: 'Use your listed prices and usual production costs.' }
        ];
        const staffed = sites(game).some(site => site.employees.length);
        if (sites(game).some(site => site.products.some(p => p.active))) {
            const price = { id: 'sale', label: 'Run a flash sale', detail: 'Cut prices 10% for this week and attract 20% more demand.', price: 0.9, demand: 1.2 };
            const quality = { id: 'quality', label: 'Focus on quality', detail: 'Reach 10% fewer customers. Earn 50% more reputation per sale, up to 0.75 points before high-reputation tapering.', demand: 0.9, reputation: 1.5 };
            const outreach = { id: 'outreach', label: 'Host a launch event', detail: 'Spend £250 to lift demand 40% this week.', cost: 250, demand: 1.4 };
            const premium = { id: 'premium', label: 'Offer premium support', detail: 'Charge 15% more per unit. Reach 15% fewer customers.', price: 1.15, demand: 0.85 };
            const rotation = game.event === 'slowdown' ? [price, quality] :
                [[price, outreach], [quality, premium], [outreach, quality], [premium, price]][(game.week - 1) % 4];
            options.push(...rotation);
            if (calendarWeek(game.week).week === 47) {
                options.push(
                    { id: 'black-friday-25', label: 'Black Friday · 25% off', detail: 'Cut prices by 25% and double demand before the effect of lower prices.', price: 0.75, demand: 2 },
                    { id: 'black-friday-50', label: 'Black Friday · 50% off', detail: 'Halve prices and triple demand before the effect of lower prices.', price: 0.5, demand: 3 }
                );
            }
            if (staffed) options.push({ id: 'rest', label: 'Shorten shifts', detail: 'Improve morale by 12. Demand falls 15% and wages stay the same.', morale: 12, demand: 0.85 });
        } else if (staffed) {
            options.push({ id: 'morale', label: 'Run a team workshop', detail: 'Pay £100 to add 12 morale while sales are on hold.', cost: 100, morale: 12 });
        }
        return purchasesFrozen(game.week) ? options.filter(option => !option.cost) : options;
    }

    function advance(game, random = Math.random, choice = 'standard') {
        if (!siteAllowed(game, game.activeLocation)) return null;
        if (game.bankrupt) return null;
        const plan = decisions(game).find(o => o.id === choice);
        if (!plan || (plan.cost && game.money < plan.cost)) return null;
        // A single company decision, paid once from the location where it was made.
        if (plan.cost) transaction(game, plan.label, -plan.cost);
        if (packAllowed(game,'careers')) careerReview(game);
        if (packAllowed(game,'financial-district')) settleInvestments(game);
        if (packAllowed(game,'antarctica')) {
            for (const contract of game.strategy.antarctica.contracts) {
                if (contract.status==='Active' && contract.due<=game.week) contract.status='Missed';
            }
            if (game.strategy.antarcticaCities.length) game.strategy.antarctica.season = calendarWeek(game.week+1).week <= 13 || calendarWeek(game.week+1).week >= 40 ? 'Summer' : 'Winter';
        }
        const names = tradingLocations(game);
        const pool = [];
        const season = seasonalEvent(game);
        const chocolateOrders = calendarWeek(game.week).week === 15 ? easterOrders(game) : null;
        for (const name of names) {
            const saved = locationStateFor(game, name);
            // All locations trade against the same week and economy. Keep the
            // selected workspace fixed, even when closing other locations.
            const site = name === game.activeLocation ? game : {
                ...saved, week: game.week, industry: game.industry, expansions: game.expansions, difficulty: saved.difficulty,
                locationName: name,
                strategy: { ...game.strategy, ...saved.strategy }
            };
            tradeWeek(site, random, plan, season, chocolateOrders);
            if (names.length > 1) site.event = drawEvent(pool, random, site.event);
            if (site !== game) game.otherLocations[stableLocationKey(name)] = locationState(site);
        }
        game.deficitWeeks = totalCash(game) < 0 ? game.deficitWeeks + 1 : 0;
        game.bankrupt = game.deficitWeeks >= 3;
        closeEconomy(game, game.lastWeek, random);
        closeInvestors(game);
        for (const title of award(game)) game.lastWeek.news.push('Achievement unlocked · ' + title);
        if (names.length === 1) game.event = nextEvent(game, random);
        game.strategy.exchangeRates = rollExchangeRates(random);
        game.week++;
        openCalendarWeek(game, random);
        if (branchSaleActive(game)) game.lastWeek.news.push(BRANCH_SALE_NEWS);
        if (game.history.length) game.history[game.history.length - 1].result = restoreResult(game.lastWeek);
        return game.lastWeek;
    }

    function tradeWeek(game, random, plan, season, chocolateOrders) {
        const week = { week: game.week, news: [], missed: 0, sold: 0, revenue: 0, production: 0, tax: 0, wages: payroll(game) };
        autoRestock(game, week);
        closeContracts(game, week);
        if (plan.id !== 'standard') week.news.push('Weekly decision · ' + plan.label);
        const event = events[game.event];
        if (game.event !== 'normal') week.news.push(event.name + ' · ' + event.description);
        if (season) week.news.push(season.name + ' · ' + (calendarWeek(game.week).week === TAX_YEAR_END ?
            'Tax is settled locally; see the company’s tax-year summary in Finances.' : season.description));
        const staff = role => staffPower(game, role);
        const development = 1 + Math.min(0.5, staff('Product development') * 0.08);
        const marketing = (1 + Math.min(1, staff('Marketing') * 0.2)) *
            (game.industry === 'Entertainment' ? 1.5 : 1);
        const campaignDemand = game.campaigns.reduce((sum, c) => sum + (c.weeksRemaining ? c.boost : 0), 0);
        const market = regionalByName.get(game.locationName || game.activeLocation);
        const reach = strategyReach(game) * economyDemand(game) * (market?.demand || 1) * (market?.growth || 1) * (market?.purchasingPower || 1) *
            (1 + game.expansions * 0.12) * development;

        // Products share an audience. Additional choices attract some extra
        // customers, but a single campaign or salesperson is counted only once.
        const active = game.products.filter(p => p.active);
        const variety = 1 + 0.8 * (1 - 1 / Math.max(1, active.length));
        const returning = Math.min(0.30, 0.10 * staff('Customer support')) * Math.min(100, game.lastWeek?.sold || 0);
        const customers = (15 + random() * 8 + game.reputation / 4) * variety + returning +
            campaignDemand * marketing + staff('Sales') * 10;
        const seasonal = game.industry === 'Fashion & Clothing' && game.week % 4 === 0;
        if (seasonal) week.news.push('Fashion season · 40% more demand.');
        const quality = 1 + Math.min(0.4, 0.12 * staff('Quality assurance'));
        const perProduct = (plan.demand || 1) * (seasonal ? 1.4 : 1) * (event.demand || 1) *
            (season?.demand || 1) * reach * quality * customers / Math.max(1, active.length);
        let carry = 0;
        for (const p of game.products) {
            p.lastSold = 0;
            p.missed = 0;
            if (!p.active) continue;
            const price = Math.max(0.01, round(p.price * (plan.price || 1)));
            const ratio = price / referencePrice(p.developmentCost, game, p);
            const demand = perProduct * featureAppeal(p) * (p.tier >= 3 ? 1.25 : 1) * 2 /
                ((1 + Math.pow(ratio, 2.4)) * Math.pow(p.priceScale, 0.9));
            // A fractional order from another product must never turn an
            // unaffordable listing into an accidental windfall.
            if (ratio > 10) continue;
            const regularOrders = Math.floor(demand + carry);
            carry += demand - regularOrders;
            const wanted = chocolateOrders?.get(p) ?? regularOrders;
            const units = p.stockOnly ? Math.min(wanted, p.stock - reservedStock(game,p)) : wanted;
            p.missed = wanted - units;
            week.missed += p.missed;
            if (!units) continue;
            const income = round(units * price);
            p.lastSold = units;
            p.unitsSold += units;
            p.revenue = round(p.revenue + income);
            transaction(game, p.name + ': ' + units + (units === 1 ? ' unit sold' : ' units sold'), income);
            const production = fulfil(game, p, units);
            week.sold += units;
            week.revenue = round(week.revenue + income);
            week.production = round(week.production + production);
        }
        if (week.wages) transaction(game, 'Weekly employee wages', -week.wages);
        for (const c of game.campaigns) if (c.weeksRemaining > 0) c.weeksRemaining--;
        progressResearch(game, week);
        settleBank(game, week);
        updateMorale(game, week, plan.morale || 0);
        const previous = game.reputation;
        const publicity = week.sold ? Math.min(0.15, 0.075 * staff('Public relations')) : 0;
        const reputationGain = Math.min(0.75, week.sold * (plan.reputation || 1) * (game.industry === 'Health & Fitness' ? 0.0375 : 0.03));
        const taper = Math.max(0.4, 1 - Math.max(0, previous - 60) * 0.015);
        game.reputation = round(Math.min(100, previous + (publicity + reputationGain) * taper));
        week.reputationChange = round(game.reputation - previous);
        tradeRivals(game, week.sold, random);
        rivalStrategy(game);
        learnFromRivals(game);
        enterRival(game, week);
        closeSupply(game, week, random);
        settleTax(game, week);
        recordHistory(game, week);
        game.lastWeek = week;
    }

    function quote(value) {
        const s = String(value);
        const safe = /^\s*[=+@-]/.test(s) ? "'" + s : s;
        return '"' + safe.replace(/"/g, '""') + '"';
    }
    function marketCSV(rows) {
        const lines = rows.map(r => [r.rank, quote(r.name), r.difficulty ?? '', r.averagePrice?.toFixed(2) ?? '',
            r.reputation.toFixed(2), r.lines, r.lastSold, r.share == null ? '' : r.share.toFixed(2),
            r.unitsSold, r.revenue.toFixed(2), r.score.toFixed(2), r.quality?.toFixed(2) ?? ''].join(','));
        return ['Rank,Company,AI rating (out of 5),Average price (GBP),Reputation,Active lines,Last week units,Share (%),Total units,Revenue (GBP),Market value (GBP),Quality (out of 100)', ...lines].join('\r\n');
    }

    function exportCSV(game) {
        const rows = game.finances.transactions.slice().reverse().map(t =>
            [quote(t.date), quote(t.description), t.amount.toFixed(2)].join(','));
        return ['Week,Description,Amount', ...rows].join('\r\n');
    }

    // Fictional company ownership and market simulation.
    // Fictional GBP per unit of local currency. Use integer ticks so both endpoints are possible.
    const currencies = {
        EUR: { min: 0.73, max: 1.55, digits: 2 },
        USD: { min: 0.65, max: 1.38, digits: 2 },
        JPY: { min: 0.0040, max: 0.0085, digits: 4 },
        CNY: { min: 0.08, max: 0.17, digits: 2 },
        CAD: { min: 0.45, max: 0.96, digits: 2 },
        AUD: { min: 0.40, max: 0.85, digits: 2 },
        CHF: { min: 0.70, max: 1.40, digits: 2 },
        SEK: { min: 0.05, max: 0.15, digits: 3 },
        KRW: { min: 0.00055, max: 0.00075, digits: 6 },
        INR: { min: 0.0085, max: 0.0125, digits: 5 },
        SGD: { min: 0.54, max: 0.68, digits: 3 },
        MYR: { min: 0.16, max: 0.22, digits: 3 },
        THB: { min: 0.020, max: 0.028, digits: 4 },
        VND: { min: 0.000028, max: 0.000045, digits: 7 },
        IDR: { min: 0.000045, max: 0.000070, digits: 7 },
        PHP: { min: 0.012, max: 0.018, digits: 4 },
        TWD: { min: 0.022, max: 0.030, digits: 4 },
        HKD: { min: 0.095, max: 0.105, digits: 4 },
        MXN: { min: 0.035, max: 0.055, digits: 4 },
        BRL: { min: 0.13, max: 0.21, digits: 2 },
        ARS: { min: 0.0007, max: 0.0018, digits: 4 },
        CLP: { min: 0.00085, max: 0.00125, digits: 5 },
        COP: { min: 0.00016, max: 0.00028, digits: 6 },
        PEN: { min: 0.21, max: 0.29, digits: 2 },
        UYU: { min: 0.018, max: 0.028, digits: 3 },
        PYG: { min: 0.0001, max: 0.00016, digits: 6 },
        ZAR: { min: 0.038, max: 0.058, digits: 3 },
        EGP: { min: 0.015, max: 0.026, digits: 3 },
        NGN: { min: 0.0005, max: 0.0009, digits: 5 },
        KES: { min: 0.0055, max: 0.0085, digits: 4 },
        MAD: { min: 0.075, max: 0.105, digits: 3 },
        GHS: { min: 0.048, max: 0.078, digits: 3 },
        ETB: { min: 0.012, max: 0.022, digits: 3 },
        TZS: { min: 0.00028, max: 0.00042, digits: 6 },
        RWF: { min: 0.00062, max: 0.00082, digits: 6 },
        XOF: { min: 0.00115, max: 0.00145, digits: 5 },
        NZD: { min: 0.42, max: 0.58, digits: 2 },
        FJD: { min: 0.32, max: 0.42, digits: 2 },
        PGK: { min: 0.21, max: 0.31, digits: 2 },
        GBP: { min: 1, max: 1, digits: 2 }
    };
    function rollExchangeRates(random = Math.random) {
        return Object.fromEntries(Object.entries(currencies).map(([code, {min, max, digits}]) => {
            const scale = 10 ** digits;
            const low = Math.round(min * scale), high = Math.round(max * scale);
            const tick = low + Math.floor(random() * (high - low + 1));
            return [code, Math.min(tick, high) / scale];
        }));
    }
    function restoreExchangeRates(saved) {
        // Pre-update saves start at the midpoint until the next week. Reloading never rerolls a quote.
        const rates = rollExchangeRates(() => 0.5);
        for (const [code, {min, max, digits}] of Object.entries(currencies)) {
            const rate = saved?.[code];
            if (Number.isFinite(rate) && rate >= min && rate <= max) rates[code] = Number(rate.toFixed(digits));
        }
        return rates;
    }
    const countries = [
        { name: 'Ireland', localCost: 20880, currency: 'EUR', preference: 'Technology' },
        { name: 'Canada', localCost: 44720, currency: 'CAD', preference: 'Health & Fitness' },
        { name: 'Japan', localCost: 6650000, currency: 'JPY', preference: 'Automotive' },
        { name: 'France', localCost: 25520, currency: 'EUR', preference: 'Fashion & Clothing' },
        { name: 'United States', localCost: 45000, currency: 'USD', preference: 'Entertainment' },
        { name: 'China', localCost: 300000, currency: 'CNY', preference: 'Retail' },
        { name: 'Australia', localCost: 52000, currency: 'AUD', preference: 'Food & Drink' }
    ];
    function marketQuote(game, country) {
        const rate = game.strategy.exchangeRates[country.currency];
        return { rate, cost: round(country.localCost * rate) };
    }
    const suppliers = [
        { name: 'Local Works', factor: 1, reliability: 1, weeks: 1 },
        { name: 'Value Manufacturing', factor: 0.8, reliability: 0.75, weeks: 3 },
        { name: 'Express Supply', factor: 1.15, reliability: 0.98, weeks: 1 }
    ];
    const featureOptions = [
        { name: 'Standard finish', cost: 1, appeal: 1 },
        { name: 'Premium materials', cost: 1.2, appeal: 1.18 },
        { name: 'Repairable design', cost: 1.12, appeal: 1.12 },
        { name: 'Compact packaging', cost: 0.95, appeal: 1.04 }
    ];
    const investors = [
        { name: 'Seed Partners', amount: 10000, percent: 10 },
        { name: 'Growth Capital', amount: 30000, percent: 20 },
        { name: 'Venture Group', amount: 60000, percent: 30 }
    ];
    const contractOffers = [
        { name: 'Retail order', quantity: 20, multiplier: 1.15, weeks: 3 },
        { name: 'Distributor order', quantity: 45, multiplier: 1.25, weeks: 4 },
        { name: 'Regional order', quantity: 80, multiplier: 1.35, weeks: 6 }
    ];
    function restoreFeatures(f) {
        return Math.min(featureOptions.length - 1, count(f));
    }
    function restoreStrategy(s = {}) {
        s = s || {};
        return {
            exchangeRates: restoreExchangeRates(s.exchangeRates),
            countries: Array.isArray(s.countries) ? countries.filter(c => s.countries.includes(c.name)).map(c => c.name) : [],
            ...Object.fromEntries(expansionRegions.map(region => [region.saveKey, Array.isArray(s[region.saveKey]) ?
                [...new Set(s[region.saveKey].filter(id => region.cities.some(city => city.id === id)))] : []])),
            supplier: Math.min(suppliers.length - 1, count(s.supplier)),
            orders: list(s.orders).map(o => ({ product: text(o.product), quantity: count(o.quantity),
                weeks: count(o.weeks), cost: round(number(o.cost)), reliability: number(o.reliability, 1), grantUsed: round(clamp(number(o.grantUsed), Math.max(0, number(o.cost)))) })),
            contracts: list(s.contracts).map(c => ({ id: text(c.id), product: text(c.product),
                quantity: count(c.quantity), price: number(c.price), due: count(c.due), status: text(c.status, 'Active') })),
            ownership: Math.min(100, Math.max(0, number(s.ownership, 100))),
            shareholders: list(s.shareholders).map(x => ({ name: text(x.name), percent: number(x.percent) })),
            listed: Boolean(s.listed), shares: Math.max(1000, count(s.shares)),
            portfolio: [...new Map(list(s.portfolio).filter(h => /^(rival-[a-z]+|entrant-\d+)$/.test(h.id) && count(h.quantity) > 0)
                .map(h => [h.id, { id: h.id, name: h.id.startsWith('entrant-') ? challengerName(Number(h.id.slice(8))) : text(h.name), quantity: Math.min(1000, count(h.quantity)),
                    cost: round(Math.max(0, number(h.cost))), lastPrice: round(Math.max(0.01, number(h.lastPrice, 1))) }])).values()],
            sharePrice: Math.max(0, number(s.sharePrice)), index: Math.max(0, number(s.index, 100)) || 100,
            inflation: number(s.inflation, 2), rates: number(s.rates, 4), cycle: text(s.cycle, 'Stable'),
            acquisitionValues: s.acquisitionValues || {},
            acquisitions: Array.isArray(s.acquisitions) ? s.acquisitions.filter(x => typeof x === 'string') : [],
            department: text(s.department, 'Operations'), interviews: list(s.interviews).map(x => ({
                name: text(x.name), role: text(x.role), score: count(x.score), salary: number(x.salary)
            })),
            ...(s.careerMode?.version === 1 ? {careerMode:s.careerMode} : {}),
            career: s.career && typeof s.career === 'object' ? {
                level: Math.min(careerLevels.length-1, count(s.career.level)),
                experience: count(s.career.experience),
                savings: round(number(s.career.savings)),
                salary: round(number(s.career.salary)),
                employer: text(s.career.employer, ''),
                role: text(s.career.role, ''),
                skills: Array.isArray(s.career.skills) ? s.career.skills.filter(x=>typeof x==='string').slice(0,20) : [],
                qualifications: Array.isArray(s.career.qualifications) ? s.career.qualifications.filter(x=>typeof x==='string').slice(0,20) : [],
                achievements: Array.isArray(s.career.achievements) ? s.career.achievements.filter(x=>typeof x==='string').slice(0,20) : []
            } : { level:0,experience:0,savings:0,salary:0,employer:'',role:'',skills:[],qualifications:[],achievements:[] },
            industrial: s.industrial && typeof s.industrial==='object' ? {
                factories:list(s.industrial.factories).map(x=>({name:text(x.name),type:text(x.type,'Workshop'),layout:factoryLayout(x.layout),capacity:count(x.capacity),efficiency:Math.min(100,number(x.efficiency,75)),condition:Math.min(100,number(x.condition,100)),energy:round(number(x.energy)),maintenance:round(number(x.maintenance))})),
                materials:s.industrial.materials&&typeof s.industrial.materials==='object'?Object.fromEntries(Object.entries(s.industrial.materials).map(([k,v])=>[k,count(v)])):{},
                research:Array.isArray(s.industrial.research)?s.industrial.research.filter(x=>typeof x==='string').map(x=>text(x)).filter(Boolean).slice(0,30):[]
            } : { factories:[],materials:{},research:[] },
            financial: s.financial && typeof s.financial==='object' ? {
                cashReserves:round(number(s.financial.cashReserves)),bonds:list(s.financial.bonds).map(x=>({name:text(x.name),value:round(number(x.value)),rate:number(x.rate),weeks:count(x.weeks),interest:round(number(x.interest,number(x.value)*number(x.rate)/100))})),
                deposits:list(s.financial.deposits).map(x=>({name:text(x.name),value:round(number(x.value)),rate:number(x.rate),weeks:count(x.weeks),interest:round(number(x.interest,number(x.value)*number(x.rate)/100))})),
                forecast:text(s.financial.forecast,'')
            } : {cashReserves:0,bonds:[],deposits:[],forecast:''},
            corporate: s.corporate && typeof s.corporate==='object' ? {
                grantClaimed:Boolean(s.corporate.grantClaimed),subsidiaries:list(s.corporate.subsidiaries).map(x=>({name:text(x.name),cash:round(number(x.cash)),profit:round(number(x.profit)),target:round(number(x.target))})),
                executives:s.corporate.executives&&typeof s.corporate.executives==='object'?Object.fromEntries(Object.entries(s.corporate.executives).map(([role,value])=>[role,text(value)])):{},
                departments:s.corporate.departments&&typeof s.corporate.departments==='object'?Object.fromEntries(Object.entries(s.corporate.departments).map(([name,value])=>[name,round(number(value))])):{}
            } : {grantClaimed:false,subsidiaries:[],executives:{},departments:{}},
            antarctica:s.antarctica&&typeof s.antarctica==='object'?{
                season:text(s.antarctica.season,'Summer'),contracts:list(s.antarctica.contracts).map(x=>({name:text(x.name),value:round(number(x.value)),quantity:count(x.quantity),quality:count(x.quality),due:count(x.due),status:text(x.status,'Active'),location:text(x.location,'')})),
                infrastructure:list(s.antarctica.infrastructure).map(x=>({name:text(x.name),condition:Math.min(100,number(x.condition,100)),cost:round(number(x.cost)),maintenance:round(number(x.maintenance))})),
                compliance:Math.min(100,number(s.antarctica.compliance,50)),reputation:Math.min(100,number(s.antarctica.reputation,0)),
                deliveries:list(s.antarctica.deliveries).map(x=>({name:text(x.name),quantity:count(x.quantity),due:count(x.due)}))
            }:{season:'Summer',contracts:[],infrastructure:[],compliance:50,reputation:0,deliveries:[]}
        };
    }
    function featureCost(p) { return featureOptions[restoreFeatures(p?.features)].cost; }
    function featureAppeal(p) { return featureOptions[restoreFeatures(p?.features)].appeal; }
    function setFeature(game, p, index) {
        if (game.bankrupt || !game.products.includes(p) || !Number.isInteger(index) ||
            !featureOptions[index] || p.stock > 0) return false;
        p.features = index;
        return true;
    }
    function enterCountry(game, index) {
        const c = countries[index];
        if (!canPurchase(game) || !overseasUnlocked(game) || !Number.isInteger(index) || !c ||
            game.strategy.countries.includes(c.name)) return false;
        const { cost } = marketQuote(game, c);
        if (!validAmount(cost, 0.01, transferableCash(game))) return false;
        award(game);
        transaction(game, 'International expansion: ' + c.name, -cost, false, false);
        addBranch(game, c.name);
        game.strategy.countries.push(c.name);
        // Keep the same market order as saved games after restoring.
        game.strategy.countries = countries.filter(item => game.strategy.countries.includes(item.name)).map(item => item.name);
        return true;
    }
    const expansionRegionConfig = Object.fromEntries(expansionRegions.map(region=>[region.id, {key:region.saveKey,label:region.name,cities:region.cities}]));
    function expansionPackForLocation(name) {
        return regionalByName.get(name)?.locationId?.split(':')[0] || null;
    }
    function enterExpansionCity(game, pack, id, verifiedAccess = false) {
        const region = Object.hasOwn(expansionRegionConfig, pack) && expansionRegionConfig[pack];
        const city = region && region.cities.find(item => item.id === id);
        if (!verifiedAccess || !game || !packAllowed(game, pack) || !canPurchase(game) || !overseasUnlocked(game) ||
            !city || game.strategy[region.key].includes(id) || locationNames(game).includes(city.name)) return false;
        const { cost } = marketQuote(game, { currency: city.currency, localCost: city.entryFee });
        if (!validAmount(cost, 0.01, transferableCash(game))) return false;
        award(game);
        transaction(game, region.label + ' expansion: ' + city.name, -cost, false, false);
        addBranch(game, city.name);
        game.strategy[region.key].push(id);
        return true;
    }
    const enterEuropeCity = (g,id,v) => enterExpansionCity(g,'europe',id,v);
    const enterAsiaCity = (g,id,v) => enterExpansionCity(g,'asia',id,v);
    const enterNorthAmericaCity = (g,id,v) => enterExpansionCity(g,'north-america',id,v);
    const enterSouthAmericaCity = (g,id,v) => enterExpansionCity(g,'south-america',id,v);
    const enterAfricaCity = (g,id,v) => enterExpansionCity(g,'africa',id,v);
    const enterOceaniaCity = (g,id,v) => enterExpansionCity(g,'oceania',id,v);
    const enterAntarcticaCity = (g,id,v) => enterExpansionCity(g,'antarctica',id,v);
    function antarcticaContract(game,name,value,quantity,quality,weeks){
        if (!game || !canPurchase(game) || expansionPackForLocation(game.activeLocation) !== 'antarctica' ||
            !text(name).trim() || !validAmount(Number(value),100,10000000) ||
            !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(quality) || quality < 1 || quality > 100 ||
            !Number.isSafeInteger(weeks) || weeks < 1 || game.strategy.antarctica.contracts.some(c=>c.status==='Active')) return false;
        game.strategy.antarctica.contracts.push({name:text(name).trim().slice(0,60),value:round(Number(value)),quantity,quality,
            due:game.week+weeks,status:'Active',location:game.activeLocation});
        return true;
    }
    function deliverPolarContract(game) {
        if (!game || game.bankrupt || expansionPackForLocation(game.activeLocation) !== 'antarctica') return false;
        const c = game.strategy.antarctica.contracts.find(c=>c.status==='Active' && c.location===game.activeLocation && c.due>=game.week);
        if (!c) return false;
        const stock = game.products.filter(p=>Math.min(100,50+[0,20,12,0][restoreFeatures(p.features)]+(p.tier>=2?30:0))>=c.quality);
        if (stock.reduce((n,p)=>n+p.stock-reservedStock(game,p),0)<c.quantity) return false;
        let remaining=c.quantity;
        for (const p of stock) {
            const quantity=Math.min(remaining,p.stock-reservedStock(game,p));
            if (!quantity) continue;
            const cost=round(p.stockValue*quantity/p.stock);
            p.stock-=quantity;
            p.stockValue=round(p.stockValue-cost);
            recordCost(game,cost);
            p.unitsSold+=quantity;
            remaining-=quantity;
            if (!remaining) break;
        }
        transaction(game,'Polar research contract: '+c.name,c.value);
        c.status='Completed';
        game.strategy.antarctica.reputation=Math.min(100,game.strategy.antarctica.reputation+5);
        return true;
    }
    function strategyReach(game) {
        return 1 + game.strategy.countries.reduce((n, name) => {
            const c = countries.find(c => c.name === name);
            return n + 0.15 + (c?.preference === game.industry ? 0.1 : 0);
        }, 0) + game.strategy.acquisitions.length * 0.1;
    }
    function chooseSupplier(game, index) {
        if (game.bankrupt || !Number.isInteger(index) || !suppliers[index]) return false;
        game.strategy.supplier = index;
        return true;
    }
    function supplyFactor(game) {
        const market = regionalByName.get(game.locationName || game.activeLocation);
        return suppliers[game.strategy.supplier].factor * (1 - Math.min(0.20, 0.04 * staffPower(game,'Procurement'))) *
            (market?.shippingCost || 1) * (market?.customs || 1);
    }
    function deliveryWeeks(game, supplier) {
        return Math.max(1, supplier.weeks + ((regionalByName.get(game.locationName || game.activeLocation)?.deliveryWeeks || 1)-1) - Math.floor(staffPower(game, 'Logistics')));
    }
    function orderSupply(game, p, quantity) {
        const supplier = suppliers[game.strategy.supplier];
        const reserved = game.strategy.orders.reduce((n,o) => n + o.quantity, 0);
        if (!canPurchase(game) || !game.products.includes(p) || !Number.isSafeInteger(quantity) ||
            quantity < 1 || stocked(game) + reserved + quantity > capacity(game)) return false;
        const cost = round(quantity * p.unitCost * supplyFactor(game));
        if (!validAmount(cost, 0.01, game.money)) return false;
        const grantUsed = round(Math.min(game.restrictedCash || 0, cost));
        transaction(game, 'Supplier order: ' + p.name, -cost, true);
        game.strategy.orders.push({ product: p.id, quantity, weeks: deliveryWeeks(game, supplier), cost,
            reliability: supplier.reliability, grantUsed });
        return true;
    }
    function closeSupply(game, week, random) {
        game.strategy.orders = game.strategy.orders.filter(o => {
            if (--o.weeks > 0) return true;
            const p = game.products.find(p => p.id === o.product);
            if (!p || random() >= (o.reliability ?? suppliers[game.strategy.supplier].reliability)) {
                transaction(game, 'Supplier refund', o.cost, true, false);
                game.restrictedCash = round(Math.min(Math.max(0, game.money), (game.restrictedCash || 0) + (o.grantUsed || 0)));
                week.news.push('Supplier order refunded after a delivery failure.');
                return false;
            }
            p.stock += o.quantity;
            p.stockValue = round(p.stockValue + o.cost);
            week.news.push('Supplier delivered ' + o.quantity + ' units of ' + p.name + '.');
            return false;
        });
    }
    function bid(game, index, productId, markup = 1) {
        const o = contractOffers[index], p = game.products.find(p => p.id === productId);
        if (game.bankrupt || !o || !p || ![1, 1.1, 1.2].includes(markup) || game.strategy.contracts.some(c => c.status === 'Active' && c.product === p.id)) return false;
        // Higher bids pay more when accepted, with a greater chance of rejection.
        const accepted = Math.random() < (markup === 1 ? 1 : markup === 1.1 ? 0.75 : 0.45);
        game.strategy.contracts.push({ id:id('contract'), product:p.id, quantity:o.quantity,
            price:round(p.price * o.multiplier * markup), due:game.week + o.weeks - 1,
            status:accepted ? 'Active' : 'Declined' });
        return accepted;
    }
    function closeContracts(game, week) {
        for (const c of game.strategy.contracts) {
            if (c.status !== 'Active' || c.due > game.week) continue;
            const p = game.products.find(p => p.id === c.product);
            if (!p || p.stock < c.quantity) {
                c.status = 'Missed';
                week.news.push('Contract missed. Reserve enough stock before the deadline.');
                continue;
            }
            const cost = round(p.stockValue * c.quantity / p.stock);
            p.stock -= c.quantity;
            p.stockValue = round(p.stockValue - cost);
            recordCost(game, cost);
            const income = round(c.quantity * c.price);
            transaction(game, 'Contract delivery: ' + p.name, income);
            p.unitsSold += c.quantity;
            p.revenue = round(p.revenue + income);
            week.revenue = round(week.revenue + income);
            week.sold += c.quantity;
            week.production = round(week.production + cost);
            c.status = 'Completed';
            week.news.push('Contract delivered: ' + p.name + '.');
        }
    }
    function invest(game, index) {
        const offer = investors[index], s = game.strategy;
        if (game.bankrupt || s.listed || !offer || s.ownership - offer.percent < 50) return false;
        s.ownership -= offer.percent;
        s.shareholders.push({name:offer.name, percent:offer.percent});
        transaction(game, 'Equity investment: ' + offer.name, offer.amount, true);
        return true;
    }
    function listCompany(game) {
        const s = game.strategy;
        if (game.bankrupt || s.listed || s.ownership < 60 || valueOfCompany(game) < 100000) return false;
        const valuation = valueOfCompany(game);
        s.listed = true;
        s.sharePrice = round(valuation / s.shares);
        s.shares += 250;
        s.ownership = round(s.ownership * 1000 / s.shares);
        s.shareholders = s.shareholders.map(x => ({ ...x, percent: round(x.percent * 1000 / s.shares) }));
        s.shareholders.push({name:'Public shareholders', percent:20});
        transaction(game, 'Public listing · new shares', round(250 * s.sharePrice), true);
        return true;
    }
    function issueShares(game) {
        const s = game.strategy;
        if (game.bankrupt || !s.listed || s.sharePrice <= 0) return false;
        const factor = s.shares / (s.shares + 100);
        if (s.ownership * factor < 50) return false;
        s.ownership = round(s.ownership * factor);
        s.shareholders = s.shareholders.map(x => ({ ...x, percent: round(x.percent * factor) }));
        const publicStake = s.shareholders.find(x => x.name === 'Public shareholders');
        if (publicStake) publicStake.percent = round(publicStake.percent + 100 * (1 - factor));
        s.shares += 100;
        transaction(game, 'Public share issue', round(100 * s.sharePrice), true);
        return true;
    }
    function stockMarket(game) {
        const companies = new Map();
        for (const site of sites(game)) {
            for (const rival of activeRivals(site)) {
                const row = companies.get(rival.id) || { id: rival.id, name: rival.name, locations: 0, revenue: 0, reputation: 0, lines: 0, sales: 0 };
                row.locations++;
                row.revenue += rival.revenue;
                row.reputation += rival.reputation;
                row.lines += rival.lines;
                row.sales += rival.lastSold * rival.averagePrice;
                companies.set(rival.id, row);
            }
        }
        return [...companies.values()].map(r => ({
            id: r.id, name: r.name, active: true,
            price: round(Math.max(0.01, 5 + r.reputation / r.locations * 0.3 + r.lines / r.locations * 2 + r.sales / r.locations / 250)),
            shares: 1000
        })).sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    }

    function portfolioRows(game) {
        const market = new Map(stockMarket(game).map(row => [row.id, row]));
        return game.strategy.portfolio.map(h => {
            const row = market.get(h.id);
            const price = row?.price ?? h.lastPrice;
            const value = round(h.quantity * price);
            return { ...h, price, active: Boolean(row), value, gain: round(value - h.cost) };
        });
    }
    const portfolioValue = game => game.strategy.portfolio.length ? round(portfolioRows(game).reduce((sum, h) => sum + h.value, 0)) : 0;

    function tradeStock(game, id, quantity, side) {
        if (game.bankrupt || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) return false;
        const portfolio = game.strategy.portfolio;
        const holding = portfolio.find(h => h.id === id);
        const quote = stockMarket(game).find(row => row.id === id);
        if (side === 'buy') {
            if (!canPurchase(game) || !quote || quantity + (holding?.quantity || 0) > quote.shares) return false;
            const cost = round(quantity * quote.price);
            if (!validAmount(cost, 0.01, transferableCash(game))) return false;
            transaction(game, 'Shares purchased: ' + quote.name, -cost, true, false);
            if (holding) {
                holding.quantity += quantity;
                holding.cost = round(holding.cost + cost);
                holding.lastPrice = quote.price;
            } else portfolio.push({ id, name: quote.name, quantity, cost, lastPrice: quote.price });
        } else if (side === 'sell') {
            if (!holding || quantity > holding.quantity) return false;
            const price = quote?.price ?? holding.lastPrice;
            transaction(game, 'Shares sold: ' + holding.name, round(quantity * price), true, false);
            if (quantity === holding.quantity) portfolio.splice(portfolio.indexOf(holding), 1);
            else {
                holding.cost = round(holding.cost * (holding.quantity - quantity) / holding.quantity);
                holding.quantity -= quantity;
                holding.lastPrice = price;
            }
        } else return false;
        return true;
    }
    function closeInvestors(game) {
        const s = game.strategy;
        const quotes = new Map(stockMarket(game).map(row => [row.id, row.price]));
        for (const holding of s.portfolio) if (quotes.has(holding.id)) holding.lastPrice = quotes.get(holding.id);
        if (s.listed) s.sharePrice = round(valueOfCompany(game) / s.shares);
    }
    function economyFactor(game) { return 1 + Math.max(0, game.strategy.inflation - 2) / 100; }
    function economyDemand(game) { return game.strategy.cycle === 'Recession' ? 0.8 : game.strategy.cycle === 'Expansion' ? 1.15 : 1; }
    function closeEconomy(game, week, random) {
        if (game.week % 4) return;
        const s = game.strategy;
        s.cycle = ['Recession','Stable','Expansion'][Math.min(2, Math.floor(random()*3))];
        s.inflation = s.cycle === 'Recession' ? 4 : s.cycle === 'Expansion' ? 3 : 2;
        s.rates = s.inflation + 2;
        s.index = round(s.index * (1 + s.inflation / 1300));
        week.news.push('Economy · ' + s.cycle + ' · inflation ' + s.inflation + '%.');
    }
    function rivalStrategy(game) {
        for (const [i,r] of game.competitors.entries()) {
            if (game.strategy.acquisitions.includes(r.id)) continue;
            const style = tactics.includes(r.tactic) ? tactics.indexOf(r.tactic) : i % tactics.length;
            if (game.week % (4+style) === 0) {
                r.reputation = Math.min(100, round(r.reputation + 1 + style));
                if (game.strategy.cycle === 'Expansion' && style === 0) r.lines++;
                r.move = r.strategy + ' investment';
            }
        }
    }
    // Rival performance is observed after trading. Copy the best-performing
    // peer's approach periodically and retain learned efficiency across saves.
    function learnFromRivals(game) {
        const rivals = activeRivals(game);
        if (rivals.length < 2) return;
        const observations = rivals.map(r => ({
            r, performance: r.lastSold * r.averagePrice, tactic: r.tactic, lines: r.lines
        })).sort((a,b) => b.performance - a.performance);
        const leader = observations[0];
        if (leader.performance <= 0) return;
        const speed = { Expert: 0.08, High: 0.06, Standard: 0.04, Easy: 0.025 }[normalizeDifficulty(game.difficulty)];
        for (const peer of observations.slice(1)) {
            const gap = 1 - peer.performance / leader.performance;
            if (gap <= 0.03) continue;
            const before = clamp(number(peer.r.learning), 1);
            peer.r.learning = round(Math.min(1, before + speed * (0.5 + gap)));
            if (game.week % 3 === 0) {
                peer.r.tactic = leader.tactic;
                if (peer.r.lines < leader.lines) peer.r.lines++;
                peer.r.move = 'Learning from ' + leader.r.name;
            } else if (peer.r.learning > before) {
                peer.r.move += ' · Improving operations';
            }
        }
    }

    function acquire(game, index) {
        const r = game.competitors[index], s = game.strategy;
        if (!canPurchase(game) || !r || s.acquisitions.includes(r.id)) return false;
        const price = acquisitionPrice(game, index);
        if (transferableCash(game) < price) return false;
        transaction(game, 'Acquisition: ' + r.name, -price, true, false);
        s.acquisitions.push(r.id);
        s.acquisitionValues[r.id] = price;
        game.reputation = Math.min(100, round(game.reputation + 3));
        game.products.push({id:id('acquired'), name:r.name + ' range', category:'Other', design:appearance('Other'),
            description:'Acquired product range', developmentCost:0, unitCost:round(r.averagePrice * 0.4),
            price:r.averagePrice, priceScale:sector(game).scale, features:0, tier:0, research:0,
            stock:0, stockValue:0, stockOnly:false, missed:0, autoRestock:null, unitsSold:0, lastSold:0, revenue:0, active:true });
        syncCatalogue(game);
        return true;
    }
    function acquisitionPrice(game,index) {
        const r = game.competitors[index];
        return round(Math.max(25000, r.revenue * 0.5 + r.reputation * 400));
    }
    function interview(game, role) {
        if (!canPurchase(game) || !Object.hasOwn(salaries, role) || game.money < 150) return false;
        transaction(game, 'Recruitment interviews', -150);
        game.strategy.interviews.push({name:'Candidate ' + (game.strategy.interviews.length + 1),
            role, score:60 + Math.floor(Math.random()*36), salary:salaries[role]});
        return true;
    }
    function hireCandidate(game,index) {
        const c = game.strategy.interviews[index];
        if (!c || !hire(game,c.name,c.role,c.salary)) return false;
        game.employees.at(-1).skill = Math.min(3, Math.floor((c.score-50)/15));
        game.strategy.interviews.splice(index,1);
        return true;
    }
    const careerLevels = ['Trainee','Junior employee','Employee','Senior employee','Supervisor','Assistant manager','Department manager','Regional manager','Director','Executive','CEO'];
    function startCareer(game) {
        if (!game || game.strategy.career.employer) return false;
        game.strategy.career = { level:0, experience:0, savings:0, salary:0, employer:'', role:'', skills:[], qualifications:[], achievements:[] };
        return true;
    }
    function applyCareerJob(game, role, salary, employer) {
        const career=game?.strategy?.career;
        if (!career || !text(role).trim() || !text(employer).trim() || !validAmount(Number(salary),100,100000)) return false;
        career.employer=text(employer).trim().slice(0,60);
        career.role=text(role).trim().slice(0,40);
        career.salary=round(Number(salary));
        career.level=Math.max(career.level,career.level===0?1:career.level);
        return true;
    }
    function trainCareerSkill(game, skill) {
        const career=game?.strategy?.career;
        if (!career || !['Leadership','Communication','Finance','Marketing','Negotiation','Product development','Procurement','Strategy','Operations'].includes(skill)) return false;
        if (career.savings<500||career.skills.includes(skill)) return false;
        career.savings=round(career.savings-500);
        career.skills.push(skill);
        career.qualifications.push(skill+' qualification');
        career.experience=count(career.experience+100);
        return true;
    }
    function careerReview(game) {
        const career=game?.strategy?.career;
        if (!career?.employer) return false;
        career.experience=count(career.experience+25);
        career.savings=round(career.savings+career.salary/52);
        if (career.experience>=career.level*250 && career.level<careerLevels.length-1) {
            career.level=count(career.level+1);
            career.salary=round(career.salary*1.08);
            career.achievements.push(career.level===1?'First Job':career.level===2?'First Promotion':'Qualified Professional');
        }
        return true;
    }
    function factoryLayout(saved) {
        const stations = ['Press','Assembly','Packing'];
        return Array.isArray(saved) && saved.length === 3 && stations.every(x => saved.includes(x))
            ? saved.slice() : stations;
    }
    function buildFactory(game, name, type) {
        if (!game || !canPurchase(game) || !text(name).trim()) return false;
        const industrial=game.strategy.industrial;
        const cost={Workshop:25000,Medium:75000,Large:150000,Automated:300000,Complex:600000}[type];
        if (!cost || !validAmount(cost,0.01,transferableCash(game))) return false;
        transaction(game,'Build '+type+' factory',-cost,false,false);
        industrial.factories.push({name:text(name).trim().slice(0,60),type,layout:factoryLayout(),capacity:count(cost/500),efficiency:75,condition:100,energy:round(cost/10000),maintenance:round(cost*0.01)});
        return true;
    }
    function sourceIndustrialMaterial(game, material, quantity) {
        if (!game || !canPurchase(game) || !Number.isSafeInteger(quantity) || !['Metals','Plastics','Wood','Glass','Textiles','Electronics','Packaging'].includes(material)||count(quantity)<1) return false;
        const cost=count(quantity)*25;
        if (!validAmount(cost,0.01,transferableCash(game))) return false;
        transaction(game,'Source '+material,-cost,false,false);
        const industrial=game.strategy.industrial;
        industrial.materials[material]=count((industrial.materials[material]||0)+quantity);
        return true;
    }
    function researchIndustrial(game, technique) {
        if (!game || !text(technique).trim()) return false;
        const industrial=game.strategy.industrial;
        if (industrial.research.includes(technique)) return false;
        if (!validAmount(5000,0.01,transferableCash(game))) return false;
        transaction(game,'Manufacturing R&D: '+technique,-5000,false,false);
        industrial.research.push(text(technique).slice(0,60));
        return true;
    }
    function settleInvestments(game) {
        const finance = game.strategy.financial;
        for (const kind of ['deposits', 'bonds']) {
            finance[kind] = finance[kind].filter(item => {
                if (--item.weeks > 0) return true;
                if (kind === 'deposits') finance.cashReserves = Math.max(0, round(finance.cashReserves - item.value));
                transaction(game, item.name + ' principal', item.value, true, false);
                transaction(game, item.name + ' interest', item.interest, false, false);
                return false;
            });
        }
    }

    function depositFinancialCash(game, amount, weeks) {
        const financial=game?.strategy?.financial;
        if (!financial||!canPurchase(game)||!validAmount(amount,100,transferableCash(game))||count(weeks)<1) return false;
        transaction(game,'Fixed-term deposit',-amount,true,false);
        financial.cashReserves=round(financial.cashReserves+amount);
        financial.deposits.push({name:'Fixed-term deposit',value:round(amount),rate:4,weeks:count(weeks),interest:round(amount*0.04*count(weeks)/52)});
        return true;
    }
    function buyCorporateBond(game, name, amount) {
        const financial=game?.strategy?.financial;
        if (!financial||!canPurchase(game)||!text(name).trim()||!validAmount(amount,100,transferableCash(game))) return false;
        transaction(game,'Corporate bond: '+name,-amount,true,false);
        financial.bonds.push({name:text(name).trim().slice(0,60),value:round(amount),rate:6,weeks:52,interest:round(amount*0.06)});
        return true;
    }
    function forecastFinancials(game) {
        const financial=game?.strategy?.financial;
        if(!financial) return false;
        const revenue=number(game.finances.revenue), expenses=number(game.finances.expenses);
        financial.forecast=`Estimated 52-week cash flow: £${round(revenue-expenses).toLocaleString('en-GB')}; forecast is fictional and uncertain.`;
        return true;
    }
    function claimCorporateGrant(game, verifiedAccess=false) {
        const corporate=game?.strategy?.corporate;
        if(!verifiedAccess||!corporate||!packAllowed(game,'corporate-empire')||corporate.grantClaimed) return false;
        corporate.grantClaimed=true;
        transaction(game,'Corporate Empire £100,000 grant',100000,true,false);
        return true;
    }
    function createSubsidiary(game,name,target) {
        const corporate=game?.strategy?.corporate;
        if(!corporate||!text(name).trim()||!validAmount(Number(target),100,100000000)) return false;
        corporate.subsidiaries.push({name:text(name).trim().slice(0,60),cash:0,profit:0,target:round(Number(target))});
        return true;
    }
    function assignExecutive(game, role, name) {
        const corporate=game?.strategy?.corporate;
        if(!corporate||!['CEO','CFO','COO','CMO','CTO','CHRO','Procurement chief'].includes(role)||!text(name).trim()) return false;
        corporate.executives[role]=text(name).trim().slice(0,60);
        return true;
    }
    function setDepartmentBudget(game, department, amount) {
        const corporate=game?.strategy?.corporate;
        if(!corporate||!['Finance','Marketing','HR','Procurement','R&D','Manufacturing','Logistics','Legal','Technology','Strategy'].includes(department)||!validAmount(amount,0.01,100000000)) return false;
        corporate.departments[department]=round(amount);
        return true;
    }
    const strategyAPI = { currencies, rollExchangeRates, marketQuote, countries, suppliers, featureOptions, investors, contractOffers, restoreFeatures,
        setFeature, enterCountry, enterExpansionCity, enterEuropeCity, enterAsiaCity, enterNorthAmericaCity, enterSouthAmericaCity, enterAfricaCity, enterOceaniaCity, enterAntarcticaCity, antarcticaContract, deliverPolarContract, chooseSupplier, orderSupply, bid, invest, listCompany, issueShares, acquire,
        acquisitionPrice, interview, hireCandidate, startCareer, applyCareerJob, trainCareerSkill, careerReview, careerLevels,
        buildFactory, sourceIndustrialMaterial, researchIndustrial, depositFinancialCash, buyCorporateBond, forecastFinancials,
        claimCorporateGrant, createSubsidiary, assignExecutive, setDepartmentBudget,
        strategyReach, economyDemand, stockMarket, portfolioRows, portfolioValue, tradeStock };
    return {
        strategyAPI, loanRate, loanQuote, settlement, reservedStock, decisions, upgrades, researchOffer, research, sectors, sector, rivalPressure, events, award, milestones, payment, borrow, payOff,
        calendarWeek, weekLabel, seasonalEvent, taxYearReport, taxRate, purchasesFrozen, branchSaleActive,
        appearance, designs, specifications, patterns, redesign, celebrities, celebrityChannel, difficulties, rivalRating, deliveryWeeks,
        grades, trainingCost, payAfterPromotion, train, promote, performance,
        batchDiscount, capacity, stocked, inventory, warehousePrice, growWarehouse, batchCost, manufacture, configureRestock, productionFactor,
        STARTING_CAPITAL, BRANCH_GRANT, LEDGER_LIMIT, salaries, channels, round, validAmount, migrate, valueOfCompany,
        ukCities, ukTarget, overseasTarget, formatTarget, ukUnlocked, overseasUnlocked, nameLocation,
        headquarters, locationNames, tradingLocations, syncCatalogue, locationsUnlocked, swapLocation, transfer, transferableCash, totalCash,
        expansionRegions, regionalCities, expansionRegion, expansionRegionConfig, expansionPackForLocation, europeCities: expansionCatalog.europe, asiaCities: expansionCatalog.asia, northAmericaCities: expansionCatalog.northAmerica, southAmericaCities: expansionCatalog.southAmerica, africaCities: expansionCatalog.africa, oceaniaCities: expansionCatalog.oceania, antarcticaCities: expansionCatalog.antarctica, careers: expansionCatalog.careers || [], locationStateFor,
        launch, campaign, campaignBoost, hire, payroll, expand, expansionCost, referencePrice, advance,
        rankings, marketRows, marketCSV, exportCSV
    };
})();

if (typeof module !== 'undefined') module.exports = Simulation;

