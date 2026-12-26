'use strict';

let warehouseProduct;

function warehousePage() {
    const used = sim.stocked(game);
    const capacity = sim.capacity(game);
    const cost = sim.warehousePrice(game);
    const selected = Math.max(0, game.products.indexOf(warehouseProduct));
    const cards = game.products.map(p => `<article class="item-card">
        <div class="item-card-heading"><h3>${esc(p.name)}</h3><span class="status ${p.stock ? 'status-live' : ''}">${units(p.stock)} in stock</span></div>
        <div class="detail-grid compact-grid">
            ${detail('Stock value', cash(p.stockValue))}${detail('Last week', units(p.lastSold) + ' sold')}
            ${detail('Missed orders', units(p.missed), p.missed ? 'negative' : '')}
            ${detail('When empty', p.stockOnly ? 'Stop selling' : 'Make to order')}
        </div>
        <div class="button-row">
            <button class="secondary-button" data-action="stock-mode" data-id="${esc(p.id)}">${p.stockOnly ? 'Allow orders when empty' : 'Sell stock only'}</button>
            <button class="secondary-button" data-action="manage-restock" data-id="${esc(p.id)}">Auto-restock · ${p.autoRestock ? 'On' : 'Off'}</button>
        </div>
    </article>`);
    return header('SUPPLY &amp; STORAGE', 'Warehouse') + `
        <section class="content-panel">
            <p class="eyebrow">STORAGE</p><h2>${units(used)} of ${units(capacity)} spaces used</h2>
            <progress aria-label="Warehouse space used" value="${used}" max="${capacity}"></progress>
            <div class="detail-grid">${detail('Stock value', cash(sim.inventory(game)))}
                ${detail('Available cash', cash(game.money))}${detail('Free spaces', units(capacity - used))}</div>
            <button class="secondary-button spaced" data-action="warehouse-upgrade" ${game.money < cost ? 'disabled' : ''}>Add 250 spaces · ${cash(cost)}</button>
        </section>
        ${cards.length ? `<div class="warehouse-workflows">
            <form class="setup-panel" id="batch" novalidate>
                <h2>Make a batch</h2><p class="muted">Pay up front to save ${sim.batchDiscount(game)}% on production. Orders use stored units first.
                By default, extra units are made to order at the normal cost.</p>
                <label for="batchItem">Product</label><select id="batchItem">
                    ${game.products.map((p, i) => `<option value="${i}"${i === selected ? ' selected' : ''}>${esc(p.name)} · ${units(p.stock)} in stock</option>`).join('')}
                </select>
                <label for="batchSize">Units to make</label>
                <input type="number" min="1" step="1" max="${capacity - used}" value="${Math.min(25, capacity - used)}" id="batchSize">
                <p id="batchGuide" class="muted preview" aria-live="polite"></p>
                <button>Manufacture batch</button><p id="errorMessage" role="alert"></p>
            </form>
            <section class="setup-panel" aria-labelledby="warehouseRestockTitle">
                <h2 id="warehouseRestockTitle">Auto-restock</h2>
                <p class="muted">Uses the product selected in Make a batch. When stock is low, it pays from this location’s pot before trading for 5% more than a manual batch.</p>
                <div id="restockEditor">${restockControls(game.products[selected], selected, capacity)}</div>
                <div class="spaced">
                    <h3>Active auto-restocks</h3>
                    ${game.products.filter(p => p.autoRestock).map(p => `<details class="item-card spaced">
                        <summary style="cursor:pointer"><strong>${esc(p.name)}</strong> · ${units(p.autoRestock.quantity)} units per batch</summary>
                        <div class="detail-grid compact-grid spaced">
                            ${detail('Restock at or below', units(p.autoRestock.threshold))}
                            ${detail('Units per batch', units(p.autoRestock.quantity))}
                            ${detail('Current stock', units(p.stock))}
                            ${detail('Estimated batch cost', cash(sim.batchCost(game, p, p.autoRestock.quantity, true)))}
                        </div>
                        <p class="muted">Includes the 5% automatic restock surcharge. Subject to cash, capacity and purchase restrictions.</p>
                        <button type="button" class="secondary-button" data-action="manage-restock" data-id="${esc(p.id)}">Edit auto-restock</button>
                    </details>`).join('') || '<p class="muted">No active auto-restocks yet.</p>'}
                </div>
            </section>
        </div>
        <section class="lower-section"><div class="section-heading"><h2>Stock by product</h2></div>
            <div class="item-grid">${cards.join('')}</div></section>` :
        '<section class="content-panel">Launch a product to start manufacturing.<br><button data-action="new-product">Develop a product ↗</button></section>'}`;
}

function restockControls(product, index, capacity) {
    const settings = product.autoRestock;
    return `<form id="restock-${index}">
            <div class="item-card-heading spaced">
                <strong>${esc(product.name)}</strong><span class="status ${settings ? 'status-live' : ''}">${settings ? 'On' : 'Off'}</span>
            </div>
            <div class="form-grid city-grid">
                <div><label for="restockThreshold-${index}">Restock at or below</label>
                    <input type="number" id="restockThreshold-${index}" min="0" max="${capacity - 1}" step="1" value="${settings?.threshold ?? 10}" required></div>
                <div><label for="restockQuantity-${index}">Units per batch</label>
                    <input type="number" id="restockQuantity-${index}" min="1" max="${capacity}" step="1" value="${settings?.quantity ?? 25}" required></div>
            </div>
            ${settings ? `<p class="muted">Current automatic batch price · ${cash(sim.batchCost(game, product, settings.quantity, true))}</p>` : ''}
            <div class="button-row"><button>Save auto-restock</button>
                ${settings ? `<button type="button" class="secondary-button" data-action="stop-restock" data-id="${esc(product.id)}">Turn off</button>` : ''}
            </div>
        </form>`;
}

function selectWarehouseProduct(index) {
    warehouseProduct = game.products[index];
    byId('batchItem').value = String(index);
    byId('restockEditor').innerHTML = restockControls(warehouseProduct, index, sim.capacity(game));
    batchGuide();
}

function saveAutoRestock(index) {
    const threshold = value('restockThreshold-' + index);
    const quantity = value('restockQuantity-' + index);
    const product = game.products[index];
    if (threshold === '' || quantity === '' || !sim.configureRestock(game, product, { threshold: Number(threshold), quantity: Number(quantity) })) {
        return message('notice', 'Enter whole numbers that fit this warehouse’s capacity.', 'error');
    }
    finish('warehouse', 'Auto-restock enabled for ' + product.name + '.');
}

function batchGuide() {
    const p = game.products[Number(byId('batchItem').value) || 0];
    const n = Number(byId('batchSize').value);
    const free = sim.capacity(game) - sim.stocked(game);
    byId('batchGuide').textContent = !free ? 'Warehouse full. Sell some stock or add more space.'
        : !Number.isInteger(n) || n < 1 || n > free ? 'Choose a whole number from 1 to ' + units(free) + '.'
        : 'Batch cost ' + cash(sim.batchCost(game, p, n)) + ' · You will have ' + units(p.stock + n) + ' in stock.';
}

function orderBatch() {
    const p = game.products[Number(value('batchItem'))];
    const n = Number(value('batchSize'));
    if (!sim.manufacture(game, p, n)) return formError('Check your available cash and free spaces. Enter a whole number of units.');
    finish('warehouse', 'Added ' + units(n) + ' units of ' + p.name + ' to stock.');
}

function cashWarning() {
    if (game.bankrupt) return `<div class="notice error"><strong>Bankrupt · Trading has stopped</strong>
        <p>The company ended three weeks in a row below £0. Review your finances or <a href="#business">start over in My Business</a>. Your records are still available.</p></div>`;
    if (sim.totalCash(game) < 0 || game.deficitWeeks) {
        return `<div class="notice error">Weeks ending below £0 across all pots · ${game.deficitWeeks}/3.
            Finish this week with at least £0 combined to clear the warning. <a href="#finances">Review cash and loans</a></div>`;
    }
    if (game.money < 0) return `<div class="notice error">This location is below £0.
        <a href="#locations">Transfer money from another branch or the shared pot</a> to cover the shortfall.</div>`;
    return '';
}

function bankPanel() {
    const borrowerKey = Object.keys(game.otherLocations).find(name => game.otherLocations[name].loan);
    const borrower = borrowerKey && (game.otherLocations[borrowerKey].locationName || borrowerKey);
    if (borrower) return `<section class="content-panel"><h2>Business loan</h2>
        <p class="muted">One loan per company. <a href="#locations">Swap location</a> to ${esc(borrower)} to manage it.</p></section>`;
    const loan = game.loan;
    const due = sim.payment(loan);
    return `<section class="content-panel bank"><p class="eyebrow">BANKING</p>
        <h2>${loan ? 'Outstanding loan' : 'Business loan application'}</h2>
        ${loan ? `<p class="muted">${loan.purpose ? esc(loan.purpose) + ' · ' : ''}${(loan.rate*100).toFixed(2)}%
            ${loan.interestLeft == null ? 'per week on the remaining balance (original terms)' :
                'fixed over ' + loan.weeks + ' weeks on ' + cash(loan.amount) + '. Early repayment includes the remaining interest.'}</p>
            <div class="detail-grid compact-grid">
                ${detail('Principal left',cash(loan.balance))}${detail('Weeks left', loan.weeksLeft)}
                ${detail('Next payment', cash(due.total))}${detail('Interest in next payment',cash(due.interest))}
            </div>
            <button data-action="payoff" ${game.money < sim.settlement(loan) ? 'disabled' : ''}>Pay off loan · ${cash(sim.settlement(loan))}</button>`
        : game.bankrupt ? '<p class="muted">Trading has stopped.</p>' : `
            <p class="muted">${esc(game.difficulty)} difficulty: current offers are ${rateText(sim.loanRate(5000, game))} below £10,000 and ${rateText(sim.loanRate(10000, game))} from £10,000.
                New rates depend on local difficulty and the economy (reviewed every four weeks). Your rate is fixed for the full term when you borrow.
                Weekly payments come from ${esc(game.activeLocation)}. Paying early still costs the full interest.</p>
            <form id="loanApplication" class="setup-panel" novalidate>
                <label for="loanPurpose">What will you use the money for?</label>
                <input id="loanPurpose" required maxlength="120" placeholder="e.g. Buy stock for the next launch">
                <div class="form-grid city-grid">
                    <div><label for="loanAmount">Amount (£100 to £1m)</label>
                        <input id="loanAmount" type="number" min="100" max="1000000" step="any" value="5000" required></div>
                    <div><label for="loanWeeks">Term (1 to 104 weeks)</label>
                        <input id="loanWeeks" type="number" min="1" max="104" step="1" value="12" required></div>
                </div>
                <div id="loanGuide" aria-live="polite">${loanGuide(5000,12)}</div>
                <button>Review application ↗</button>
                <p id="errorMessage" role="alert"></p>
            </form>`}
    </section>`;
}

function rateText(rate) {
    return (rate * 100).toFixed(0) + '%';
}

function loanGuide(amount, weeks) {
    const loan = sim.loanQuote(amount, weeks, game);
    if (!loan) return '<p class="negative preview">Enter £100 to £1 million in pounds and pence and a whole number of weeks from 1 to 104.</p>';
    return `<div class="detail-grid compact-grid">
        ${detail('Fixed rate', rateText(loan.rate))}${detail('Total interest', cash(loan.interestLeft))}
        ${detail('First payment', cash(sim.payment(loan).total))}${detail('Total to repay', cash(sim.settlement(loan)))}
    </div>`;
}

function applyForLoan() {
    const purpose = value('loanPurpose');
    const amount = Number(value('loanAmount')), weeks = Number(value('loanWeeks'));
    const loan = sim.loanQuote(amount, weeks, game);
    if (!purpose || purpose.length > 120) return formError('Describe the purpose of the loan in up to 120 characters.');
    if (!loan) return formError('Check the amount and number of weeks.');
    ask('Borrow ' + cash(amount) + '?',
        `${purpose} · ${weeks} weeks at ${rateText(loan.rate)} fixed interest. Repay ${cash(sim.settlement(loan))} in total, including ${cash(loan.interestLeft)} interest. The first payment of ${cash(sim.payment(loan).total)} is due when you advance.`,
        'Take loan', () => {
            if (sim.loanQuote(amount, weeks, game)?.rate !== loan.rate) {
                return finish('finances', 'Loan rates have changed. Review the new offer.');
            }
            if (sim.borrow(game, {purpose,amount,weeks})) finish('finances','Loan received. ' + cash(amount) + ' added to the local pot.');
            else formError('A company can have only one loan at a time.');
        });
}

function achievementsPage() {
    const total = sim.milestones.length;
    const count = Object.keys(game.awards).length;
    const cards = sim.milestones.map(m => {
        const earned = game.awards[m.id];
        const progress = Math.max(0, Math.min(100, m.read(game) * 100 / m.target));
        return `<article data-earned="${Boolean(earned)}" class="item-card ${earned ? 'player-card' : ''}">
            <div class="item-card-heading"><h3>${m.title}</h3><span class="status ${earned ? 'status-live' : ''}">
                ${earned ? '✓ ' + sim.weekLabel(earned) : Math.floor(progress) + '%'}</span></div>
            <p class="muted">${m.goal}</p>
            <progress aria-label="${m.goal}" value="${earned ? 100 : progress}" max="100"></progress>
        </article>`;
    });
    return header('COMPANY MILESTONES', 'Achievements') + `
        <section class="content-panel"><p class="eyebrow">YOUR PROGRESS</p>
            <h2>${count} of ${total} unlocked</h2><p class="muted">Once you earn a milestone, it stays with this company.</p>
        </section>
        <div class="metrics" aria-label="Filter achievements">${['All','In progress','Unlocked'].map((label,i) => `<button data-action="awards" data-id="${i}" aria-pressed="${!i}">${label}</button>`).join('')}</div>
        <section class="item-grid" id="awardList">${cards.join('')}</section><p class="muted" id="awardEmpty" hidden>No achievements in this group yet.</p>`;
}

function marketAlert() {
    const local = game.event === 'normal' ? null : sim.events[game.event];
    const branchSale = sim.branchSaleActive(game) ?
        '<div class="notice"><strong>UK branch flash sale</strong> &nbsp; Open one branch for £20,000 this week. <a href="#locations">View locations</a></div>' : '';
    return [sim.seasonalEvent(game), local].filter(Boolean).map(event =>
        `<div class="notice"><strong>${sim.weekLabel(game.week)} · ${event.name}</strong> &nbsp; ${event.description}</div>`).join('') + branchSale;
}

function taxYearPanel() {
    const report = sim.taxYearReport(game);
    return `<section class="content-panel"><h2>Tax year summary</h2>
        <p class="muted">${esc(game.activeLocation)} · ${esc(game.difficulty)} difficulty · <strong>${sim.taxRate(game)}% local tax rate</strong>. Tax is paid from each local pot on positive tax-year profit at the end of week 17 each year.</p>
        ${report ? `<p class="muted">Recorded results across all locations from ${sim.weekLabel(report.start)} to ${sim.weekLabel(report.end)}.</p>
        <div class="detail-grid compact-grid">
            ${detail('Revenue', cash(report.revenue))}${detail('Expenses before tax', cash(sim.round(report.expenses-report.tax)))}
            ${detail('Profit before tax', cash(report.beforeTax), tone(report.beforeTax))}
            ${detail('Tax paid', cash(report.tax))}${detail('Profit after tax', cash(report.profit), tone(report.profit))}
        </div>` : '<p class="muted">Your first tax-year report will appear after week 17.</p>'}</section>`;
}

function researchPanel(p) {
    const offer = sim.researchOffer(game, p);
    const completed = sim.upgrades.slice(0, p.tier).map(item => item.name);
    return `<div class="description-block"><span>Research &amp; development · ${p.tier}/${sim.upgrades.length}</span>
        ${completed.length ? `<p class="positive">✓ ${completed.join(' · ')}</p>` : ''}
        ${!offer ? '<p>All upgrades unlocked.</p>' : `<p><strong>${offer.name}</strong> · ${offer.effect}</p>
        ${p.research ? `<p>In progress · ${p.research} ${p.research === 1 ? 'week' : 'weeks'} left</p>` :
            `<button class="secondary-button spaced" data-action="research" data-id="${esc(p.id)}" ${game.money < offer.cost ? 'disabled' : ''}>
                Research · ${cash(offer.cost)} · ${offer.weeks} ${offer.weeks === 1 ? 'week' : 'weeks'}</button>`}`}
        </div>`;
}

function planWeek() {
    const week = game.week;
    const locationCount = sim.tradingLocations(game).length;
    const event = sim.events[game.event];
    const seasonal = sim.seasonalEvent(game);
    const committed = sim.round(sim.payroll(game) + sim.payment(game.loan).total);
    const active = game.products.some(p => p.active);
    dialog.className = 'plan-week';
    dialog.innerHTML = `<form class="setup-panel">
        <p class="eyebrow">${sim.weekLabel(week).toUpperCase()} · TRADING PLAN</p>
        <h2 id="dialogTitle">How will you trade?</h2>
        <p class="muted"><strong>${esc(game.activeLocation)} · ${event.name}</strong> · ${event.description}</p>
        ${seasonal ? `<p class="muted"><strong>${seasonal.name}</strong> · ${seasonal.description}</p>` : ''}
        ${sim.purchasesFrozen(week) ? `<p class="muted">${purchaseMessage}</p>` : ''}
        <div class="detail-grid compact-grid">${detail('Local pot', cash(game.money))}${detail('Local wages &amp; loan due', cash(committed))}</div>
        ${active ? '' : '<p class="negative preview">No products are active here. Local wages, loans and campaigns will still run.</p>'}
        ${game.deficitWeeks === 2 ? '<p class="negative preview">Another week below £0 across all pots will end this business.</p>' : ''}
        <p class="muted preview">${locationCount > 1 ?
            `This plan applies to all ${locationCount} locations currently trading for one week. Each has its own event. Any plan fee comes out of the ${esc(game.activeLocation)} pot once.` :
            'Each choice lasts one week.'}</p>
        ${sim.decisions(game).map(plan => `
            <button class="option" type="submit" value="${plan.id}" ${plan.cost && plan.cost > game.money ? 'disabled' : ''}>
                <strong>${plan.label}</strong><span>${plan.detail}</span></button>`).join('')}
        <button type="button" class="secondary-button spaced" id="cancel" autofocus>Cancel</button>
    </form>`;
    byId('cancel').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = event => {
        event.preventDefault();
        if (game.week !== week || !event.submitter || !dialog.open) return;
        const result = sim.advance(game, Math.random, event.submitter.value);
        if (result) finish('dashboard');
    };
    dialog.showModal();
}

