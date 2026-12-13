/* Local packaged build, no deployment. BASE_URL=http://127.0.0.1:8000 node this file. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const url = (process.env.BASE_URL || 'http://127.0.0.1:8000') + '/chongzhen/roleplay.html';
(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
  try {
    for (const [width,height] of [[1440,900],[390,844],[320,568]]) {
      const p = await browser.newPage({viewport:{width,height},hasTouch:width < 400,reducedMotion:'reduce'});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const action=(type,id)=>p.locator(`[data-action="${type}"]${id?'[data-id="'+id+'"]':''}`);
      const click=(type,id)=>action(type,id).click();
      const overflow=()=>p.evaluate(()=>document.documentElement.scrollWidth > innerWidth);
      await p.goto(url);
      assert.ok(await p.locator('#premiere').isVisible());
      assert.ok(!await p.locator('#playStage').isVisible());
      assert.ok(!await overflow());
      await click('start');
      assert.ok(await p.locator('#playStage').isVisible());
      assert.ok(await p.locator('body[data-static]').count());
      await click('talk','memorial');
      await p.reload();
      await click('continue');
      assert.match(await p.locator('#speech').innerText(),/密疏/);
      await click('talk','son');
      assert.ok(!await action('talk','debate').isEnabled());
      await click('city','south');
      assert.ok(await p.locator('#folio[open]').count());
      assert.match(await p.locator('#folio').innerText(),/南京/);
      assert.ok(!await overflow());
      await p.keyboard.press('Escape');
      async function authorize(choice) {
        await click('choose',choice);
        await click('talk','authority');
        await click('talk','reply');
        await click('choose','commission');
        assert.match(await p.locator('#sceneTitle').innerText(),/朱笔留在他手里/);
        assert.ok(!await overflow());
        return p.locator('#storyText').innerText();
      }
      const formal = await authorize('seal');
      await p.locator('#choices [data-action=restart]').click();
      await click('talk','memorial');
      await click('talk','son');
      const father = await authorize('listen');
      assert.notEqual(formal,father);
      assert.match(father,/偶尔也叫一声儿子/);
      await p.reload();
      await click('chronicle');
      assert.match(await p.locator('#folioBody').innerText(),/1 \/ 4/);
      assert.equal(await action('archive').count(),2);
      await action('archive').first().click();
      assert.match(await p.locator('#folioBody').innerText(),/偶尔也叫一声儿子/);
      assert.deepEqual(errors,[]);
      console.log(width+'px: premiere, storage, discussion limit, city briefing, distinct ending variants, journal');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
