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

    await page.evaluate(() => {
      function checkWindow(lo,hi) {
        for (const [id,a,b,selected] of [
          ['jump',lo,hi,state.i],['rangeFrom',0,hi-1,lo],['rangeTo',lo+1,last,hi]
        ]) {
          const menu = $(id);
          if (menu.value !== String(selected) || menu.options.length !== b-a+1 ||
              [...menu.options].some((opt,j) => +opt.value !== a+j || opt.text !== DATA[a+j].date))
            throw Error('Invalid date menu: ' + id);
        }
        if (buildCsv().split('\r\n').length !== hi-lo+2) throw Error('Stale export range');
        const current = DATA[state.i];
        for (const key of ['pe','fcf','spy']) {
          const card = $('card-'+key);
          const expected = key === 'spy' ? '$'+f(current.spy) : f(current[key]);
          if (card.querySelector('.metric-value b').textContent !== expected) throw Error('Stale card');
          const cx = Number(card.querySelector('circle').getAttribute('cx'));
          if (Math.abs(cx - (4+132*(state.i-lo)/(hi-lo))) > 1e-6) throw Error('Stale sparkline');
        }
      }
      setRange(40,100);
      const retained = $('jump').options[10];
      setRange(41,101);
      checkWindow(41,101);
      if (retained !== $('jump').options[9]) throw Error('Menu rebuilt');
      setRange(0,1);
      checkWindow(0,1);
      $('rangeReset').click();
      checkWindow(0,last);
      $('rangeHandleStart').dispatchEvent(new KeyboardEvent('keydown',{key:'PageUp'}));
      checkWindow(12,last);

      // The final release can arrive before the pending animation frame.
      const box = $('rangeOverview').getBoundingClientRect();
      function pointer(id,type,i) {
        $(id).dispatchEvent(new PointerEvent(type,{pointerId:23,bubbles:true,
          clientX:box.left+box.width*i/last,clientY:box.top+box.height/2}));
      }
      pointer('rangeHandleStart','pointerdown',12);
      pointer('rangeTrack','pointermove',18);
      pointer('rangeTrack','pointerup',24);
      checkWindow(24,last);
      resetRange();
    });
    await page.selectOption('#rangeFrom','12');
    await page.selectOption('#rangeTo','23');
    await page.selectOption('#jump','15');
    assert.equal(await page.inputValue('#slider'),'15');
    const download = page.waitForEvent('download');
    await page.locator('#download').click();
    assert.equal((await download).suggestedFilename(),
      await page.evaluate(() => 'SP500_'+DATA[12].date+'_'+DATA[23].date+'_估值模型.csv'));
    await page.evaluate(() => resetRange());

    for (const width of [320,360,390,430,768,1100,1280]) {
      await page.setViewportSize({width,height:800});
      await page.evaluate(() => {
        for (const n of [2,3,4,5,6,7,36,60,120,DATA.length]) {
          setRange(last-n+1,last);
          renderSelection();
          if (document.documentElement.scrollWidth > innerWidth) throw Error('Horizontal overflow');
          const ticks = [...document.querySelectorAll('#chart-main [data-date-label]')];
          if (ticks.length < 2 || !DATA[start()].date.startsWith(ticks[0].textContent) ||
              !DATA[end()].date.startsWith(ticks.at(-1).textContent)) throw Error('Missing date endpoints');
          const bounds = ticks.map(el => el.getBoundingClientRect());
          if (bounds.some((rect,i) => i && rect.left < bounds[i-1].right))
            throw Error('Overlapping dates at ' + innerWidth + 'px and ' + n + ' months');
        }
      });
    }
    await page.setViewportSize({width:390,height:844});
    await page.locator('#theme').click();
    await page.locator('#chartFullscreen').click();
    await page.waitForSelector('#chartShell.chart-expanded');
    await page.locator('#chartPeriod [data-n="36"]').click();
    assert.equal(await page.locator('#jump option').count(),36);
    await page.locator('#chartFullscreen').click();
    await page.waitForSelector('#chartShell:not(.chart-expanded)');
    assert.deepEqual(errors, []);
    console.log('Dashboard checks passed');
  } finally {
    await browser.close();
  }
}
run().catch(err => {console.error(err); process.exitCode = 1;});
