const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { renderDashboard } = require('../scripts/render-dashboard');

const ROOT = path.resolve(__dirname, '..');

test('renderer injects the one-page source without a second research summary', () => {
    const template = fs.readFileSync(path.join(ROOT, 'data/dashboard.template.html'), 'utf8');
    const html = renderDashboard({
        template,
        config: { holdings: { cn: [], hk: [], us: [] } },
        historyMain: { snapshots: [] },
        historyAW: { snapshots: [] },
        trades: { trades: [] },
        researchPages: [{ instrumentId: 'HK:00700.XHKG', companyName: '腾讯控股', updatedAt: '2026-09-22', markdown: '## 估值与操作\n\nBase 491.98 港元' }]
    });
    assert.match(html, /var RESEARCH_PAGES = \[/);
    assert.match(html, /HK:00700\.XHKG/);
    assert.match(html, /腾讯控股/);
    assert.match(html, /491\.98/);
    assert.doesNotMatch(html, /RESEARCH_SUMMARIES/);
    assert.throws(() => renderDashboard({ template: '<html></html>', config: {}, historyMain: {}, historyAW: {}, trades: {}, researchPages: [] }), /缺少研报注入位置/);
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(inlineScript);
    assert.doesNotThrow(() => new vm.Script(inlineScript[1]));
});

test('template links holdings to company details and turns research into a watchlist', () => {
    const template = fs.readFileSync(path.join(ROOT, 'data/dashboard.template.html'), 'utf8');
    assert.match(template, /switchTab\('research'\)/);
    assert.match(template, /观察仓/);
    assert.match(template, /openCompanyDetail/);
    assert.match(template, /id="page-company"/);
    assert.doesNotMatch(template, /关键价位/);
    assert.match(template, /查看完整一页纸、估值与观察清单/);
    assert.match(template, /RESEARCH_PAGES\.filter\(function\(page\)\{return !researchPosition\(page\);\}\)/);
    assert.match(template, /未持有 · 研报更新于/);
    assert.match(template, /快照价 · /);
    assert.match(template, /researchReader\(page\)/);
    assert.match(template, /所有视图共用同一份研报正文/);
    assert.match(template, /暂无一页纸研报/);
    assert.match(template, /持仓数量/);
    assert.match(template, /renderOnePageMarkdown/);
    assert.match(template, /function researchSection/);
    assert.match(template, /function researchReader/);
    assert.match(template, /公司一页纸/);
    assert.match(template, /labels\.actions='操作建议'/);
    assert.match(template, /researchSubsection\(page\.markdown,'估值与操作','操作计划'\)/);
    assert.match(template, /观察清单/);
    assert.match(template, /最近变化/);
    assert.match(template, /research-toc/);
    assert.match(template, /research-reader-standalone/);
    assert.match(template, /one-page-watch/);
    assert.match(template, /one-page-changes/);
    assert.match(template, /<table><thead><tr>/);
    assert.match(template, /所有视图共用同一份研报正文/);
});

test('initial current portfolio table uses configured holdings, not the last historical snapshot holdings', () => {
    const template = fs.readFileSync(path.join(ROOT, 'data/dashboard.template.html'), 'utf8');
    assert.match(template, /if\(mainSnap\) renderMain\(calcMain\(mainSnap,true,true\)\);/);
});

function rangeDashboard() {
    const template = fs.readFileSync(path.join(ROOT, 'data/dashboard.template.html'), 'utf8');
    const holdings = { cn: [{ code: 'sh600036', qty: 10, cost: 50 }], hk: [], us: [] };
    const snapshots = [58, 62, 60, 66].map((price, i) => ({
        date: ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-06'][i],
        prices: { sh600036: price }, changePct: {}, realizedPnL_CNY: 20,
        portfolioState: { holdings, cash: { rmb: 520, hkd: 0, usd: 0 } }
    }));
    const html = renderDashboard({
        template,
        config: {
            holdings: { cn: [], hk: [], us: [] }, cash: { rmb: 2000, hkd: 0, usd: 0 },
            allweather: { holdings: holdings.cn, funds: [], cash: { rmb: 500 } }
        },
        historyMain: { snapshots }, historyAW: { snapshots }, trades: { trades: [] }, researchPages: []
    });
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const elements = {};
    const context = vm.createContext({
        window: {}, document: { getElementById: id => elements[id] ??= {}, querySelectorAll: () => [] },
        location: { hash: '' }, console
    });
    vm.runInContext(inlineScript.slice(0, inlineScript.lastIndexOf('\ntry{')), context);
    return { context, elements };
}

test('research tables scroll independently from surrounding text and keep every column', () => {
    const { context } = rangeDashboard();
    const row = Array.from({ length: 12 }, (_, i) => 'Q' + i);
    const table = [row, row.map(() => '---'), row].map(cells => '|' + cells.join('|') + '|').join('\n');
    const article = context.renderOnePageMarkdown('上文\n' + table + '\n下文');
    assert.match(article, /^<p>上文<\/p><div class="research-table-scroll" [^>]*tabindex="0"><table>/);
    assert.equal((article.match(/<td>/g) || []).length, row.length);
    assert.ok(article.endsWith('<td>Q11</td></tr></tbody></table></div><p>下文</p>'));
});

test('research navigation targets the rendered sections even after subheadings', () => {
    const { context } = rangeDashboard();
    const markdown = '# Title\n## First\n### Detail\n### Example\n## Second\n### Detail\n## Third';
    const article = context.renderOnePageMarkdown(markdown);
    const headings = context.researchHeadings(markdown);
    assert.equal(headings.length, 3);
    for (const { title, id } of headings) {
        assert.ok(article.includes(`<h2 id="${id}">${title}</h2>`), title);
    }
});

test('all-time charts use frozen holdings, cash and realized profit for each date', () => {
    const { context, elements } = rangeDashboard();
    const points = context.mainRangeResult().points;
    assert.deepEqual(Array.from(points, p => p.pnl), [100, 140, 120, 180]);
    for (const p of points) assert.equal(p.yield, p.pnl / (1000 + p.pnl) * 100);
    context.drawPnLChart();
    context.drawYieldChart();
    assert.match(elements['m-rangeSummary'].innerHTML, /¥\+180.00.*\+15.25%/);
    for (const id of ['m-pnlSvg', 'm-yieldSvg']) {
        assert.match(elements[id].innerHTML, /<path/);
        assert.doesNotMatch(elements[id].innerHTML, /NaN|Infinity|undefined|---/);
    }
    assert.deepEqual(Array.from(context.awRangeResult().points, p => p.pnl), [80, 120, 100, 160]);
});

test('range charts rebase profit and return on the selected start date', () => {
    const { context } = rangeDashboard();
    context.yieldFilterMain = 3;
    const recent = context.mainRangeResult();
    assert.deepEqual(Array.from(recent.points, p => p.pnl), [0, -20, 40]);
    assert.deepEqual(Array.from(recent.points, p => p.yield), [0, -2, 4]);
    assert.equal(recent.start, '2026-01-02');
    assert.equal(recent.end, '2026-01-06');
    context.yieldFilterMain = -1;
    context.customStartMain = '2026-01-02';
    context.customEndMain = '2026-01-03';
    const custom = context.mainRangeResult();
    assert.deepEqual(Array.from(custom.points, p => p.pnl), [0, -20]);
    assert.equal(custom.end, '2026-01-03');
    context.yieldFilterAW = 3;
    assert.deepEqual(Array.from(context.awRangeResult().points, p => p.yield), [0, -2, 4]);
    context.yieldFilterMain = 0;
    context.customStartMain = '';
    context.customEndMain = '';
    assert.deepEqual(Array.from(context.mainRangeResult().points, p => p.pnl), [100, 140, 120, 180]);
});
