// From the repository root, with Node.js and Google Chrome installed:
// npm install --prefix tests --no-save --package-lock=false playwright-core
// node tests/dashboard.cjs
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForSelector('#chart-main [data-series-line]');

    await page.evaluate(() => {
      const check = (ok, message) => { if (!ok) throw Error(message); };
      const svg = document.querySelector('#chart-main svg');
      const table = $('bottomComparisonRows');
      const path = svg.querySelector('[data-series-line="spy"]');
      const event = table.rows[1];
      const before = svg.querySelector('[data-cursor]').innerHTML;
      $('prev').click();
      check(path.isConnected && event.isConnected, 'Unchanged history was rebuilt');
      check(before !== svg.querySelector('[data-cursor]').innerHTML, 'Cursor did not move');
      check(table.rows[0].dataset.compareDate === DATA[last-1].date, 'Stale selected row');

      // Compare incremental updates to a fresh render, including same-size window shifts.
      function checkRender() {
        const snapshot = () => [svg.innerHTML,table.innerHTML,$('bottomComparisonDetails').innerHTML].join();
        const actual = snapshot();
        delete svg.dataset.plotKey;
        delete table.dataset.basis;
        renderSelection();
        check(actual === snapshot(), 'Stale chart or comparison table');
        check(!svg.innerHTML.includes('NaN'), 'Invalid SVG coordinates');
      }
      for (const args of [[0,last,'all'],[last-35,last,'36'],[40,100],[41,101],[0,1]]) {
        setRange(...args);
        for (const rolling of [false,true]) {
          if (state.rolling !== rolling) $('rollingToggle').click();
          const csv = buildCsv().split('\r\n').slice(1);
          check(csv.length === state.n, 'CSV range');
          for (const i of [start(),Math.round((start()+end())/2),end()]) {
            select(i);
            checkRender();
            const fields = csv[i-start()].split(',');
            const from = !rolling || state.preset === 'custom' ? start() : Math.max(0,i-state.n+1);
            const sample = DATA.slice(from,(rolling ? i : end())+1);
            check(fields[0] === DATA[i].date && +fields.at(-1) === sample.length, 'CSV basis');
            metrics().forEach(({key,q,p,latestRank},j) => {
              const values = sample.map(row => row[key]).sort((a,b) => a-b);
              const expected = 100*values.filter(v => v <= DATA[i][key]).length/values.length;
              check(p === expected && fields[3+j] === expected.toFixed(2), 'Rank mismatch');
              const terminalCount = rows().filter(row => row[key] <= DATA[end()][key]).length;
              check(latestRank === 100*terminalCount/state.n, 'End-month rank');
              [0.3,0.5,0.7].forEach((percent,k) => {
                const pos = percent*(values.length-1), lo = Math.floor(pos);
                const value = values[lo]*(1-pos+lo) + values[Math.ceil(pos)]*(pos-lo);
                check(Math.abs(q[k]-value) < 1e-9, 'Quantile mismatch');
              });
            });
          }
        }
      }
      resetRange();
      for (const key of ['pe','fcf','spy','gap','spyLinear','pe','fcf','spy','gap']) {
        toggleChartSeries(key);
        checkRender();
        select(state.i === 0 ? last : 0);
        checkRender();
      }
      setGapK(4);
      checkRender();
      setGapScale('linear');
      checkRender();
    });

    for (const width of [320,360,390,430,768,1280]) {
      await page.setViewportSize({width,height:800});
      await page.evaluate(() => {
        for (const n of [2,3,4,5,6,7,36,60,120,DATA.length]) {
          setRange(last-n+1,last);
          renderSelection();
          const ticks = [...document.querySelectorAll('#chart-main [data-date-label]')];
          if (ticks.length < 2 || !DATA[start()].date.startsWith(ticks[0].textContent) ||
              !DATA[end()].date.startsWith(ticks.at(-1).textContent)) throw Error('Missing date endpoints');
          const bounds = ticks.map(el => el.getBoundingClientRect());
          if (bounds.some((rect,i) => i && rect.left < bounds[i-1].right))
            throw Error('Overlapping dates at ' + innerWidth + 'px and ' + n + ' months');
        }
      });
    }
    assert.deepEqual(errors, []);
    console.log('Dashboard checks passed');
  } finally {
    await browser.close();
  }
}
run().catch(err => {console.error(err); process.exitCode = 1;});
