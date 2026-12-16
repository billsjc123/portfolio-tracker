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

test('range charts rebase profit and return on the selected start date', () => {
    const template = fs.readFileSync(path.join(ROOT, 'data/dashboard.template.html'), 'utf8');
    const inlineScript = template.match(/<script>([\s\S]*?)<\/script>/)[1];
    const body = inlineScript.replace(/try\{[\s\S]*$/, '');
    const context = vm.createContext({
        HISTORY_MAIN: { snapshots: [] }, HISTORY_AW: { snapshots: [] }, TRADES: { trades: [] },
        CONFIG: { holdings: { cn: [], hk: [], us: [] }, cash: { rmb: 0, hkd: 0, usd: 0 } },
        RESEARCH_PAGES: [], chartRangeState: {}, window: {}, document: { getElementById: () => null, querySelectorAll: () => [] },
        location: { hash: '' }, console
    });
    new vm.Script(body).runInContext(context);
    const values = [100, 140, 120, 180];
    const snapshots = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'].map(date => ({ date }));
    context.chartRangeState.m = { min: snapshots[0].date, max: snapshots[3].date };
    context.HISTORY_MAIN.snapshots = snapshots;
    context.calcMain = snap => {
        const value = values[snapshots.indexOf(snap)];
        return { cumulativePnlCNY: value, totalValueCNY: 1000 + value };
    };
    context.yieldFilterMain = 3;
    context.customStartMain = '';
    context.customEndMain = '';
    const recent = vm.runInContext('mainRangeResult()', context);
    assert.deepEqual(recent.points.map(point => point.pnl), [0, -20, 40]);
    assert.deepEqual(recent.points.map(point => point.yield), [0, -2, 4]);
    assert.equal(recent.start, '2026-01-02');
    context.yieldFilterMain = -1;
    context.customStartMain = '2026-01-02';
    context.customEndMain = '2026-01-03';
    const custom = vm.runInContext('mainRangeResult()', context);
    assert.deepEqual(custom.points.map(point => point.pnl), [0, -20]);
    assert.equal(custom.end, '2026-01-03');
    context.yieldFilterMain = 0;
    context.customStartMain = '';
    context.customEndMain = '';
    assert.deepEqual(vm.runInContext('mainRangeResult().points.map(function(p){return p.pnl})', context), values);
});
