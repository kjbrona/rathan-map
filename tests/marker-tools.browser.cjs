const assert = require('node:assert/strict');

module.exports = async function verifyMarkerTools(page, origin) {
  const seed = await page.evaluate(() => ({...markers.find(marker=>marker.type==='farmland')}));
  const handlers = page.listeners('dialog');
  page.removeAllListeners('dialog');
  let allowDuplicate = false, duplicateWarnings = 0;
  const dialogs = async dialog => {
    if (dialog.message().startsWith('Possible duplicate')) {
      duplicateWarnings++;
      return allowDuplicate ? dialog.accept() : dialog.dismiss();
    }
    return dialog.accept();
  };
  page.on('dialog', dialogs);
  try {
    await page.evaluate(seed=>openMarkerDialog({lat:seed.y,lng:seed.x},{category:seed.category,type:seed.type,name:'Duplicate test'}),seed);
    const count=await page.evaluate(()=>markers.length);
    await page.locator('#marker-save').click();
    assert.equal(duplicateWarnings,1);
    assert.equal(await page.evaluate(()=>markers.length),count);
    assert(await page.locator('#marker-dialog').isVisible());
    allowDuplicate=true;
    await page.locator('#marker-save').click();
    await page.waitForFunction(()=>pendingServerWrites===0);
    assert.equal(await page.evaluate(()=>markers.length),count+1);

    await page.evaluate(id=>selectMarker(id),seed.id);
    await page.locator('#edit-marker-name').fill('Recover this edit');
    await page.locator('#edit-marker-save').click();
    await page.waitForFunction(()=>pendingServerWrites===0);
    await page.evaluate(()=>{document.getElementById('account-disclosure').open=true;document.getElementById('marker-recovery-panel').open=true;renderMarkerRecovery()});
    await page.locator('#marker-recovery-list button').first().click();
    await page.waitForFunction(()=>!markerRecoveryBusy);
    assert.equal(await page.evaluate(id=>getMarkerById(id).name,seed.id),seed.name);
    await page.evaluate(id=>selectMarker(id),seed.id);
    await page.locator('#edit-marker-delete').click();
    await page.waitForFunction(()=>pendingServerWrites===0);
    assert.equal(await page.evaluate(id=>!!getMarkerById(id),seed.id),false);
    await page.evaluate(()=>renderMarkerRecovery());
    await page.locator('#marker-recovery-list button').first().click();
    await page.waitForFunction(()=>!markerRecoveryBusy);
    assert.equal(await page.evaluate(id=>getMarkerById(id).name,seed.id),seed.name);

    // Verify the public share button, then open the link in a fresh signed-out context.
    await page.evaluate(id=>selectMarker(id),seed.id);
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
    await page.locator('#copy-location-link').click();
    const link=await page.evaluate(()=>navigator.clipboard.readText());
    assert.equal(new URL(link).searchParams.get('marker'),seed.id);
    assert.equal(new URL(link).searchParams.get('server'),'new-server');
    const context=await page.context().browser().newContext();
    const viewer=await context.newPage();
    const errors=[];viewer.on('pageerror',error=>errors.push(error.message));
    await viewer.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
    await viewer.addInitScript(seed=>{
      localStorage.setItem('explorer-server-profiles',JSON.stringify([{id:'new-server',name:'New Server'}]));
      localStorage.setItem('rosalitarp-explorer-markers:server:new-server',JSON.stringify([seed]));
      localStorage.setItem('rosalitarp-explorer-markers',JSON.stringify([{...seed,name:'Different server marker'}]));
      localStorage.setItem('rosalitarp-explorer-filters:server:new-server',JSON.stringify({categories:[],types:{},state:'hidden'}));
    },seed);
    await viewer.goto(link);
    await viewer.waitForFunction(id=>selectedMarkerId===id,seed.id);
    await viewer.waitForFunction(()=>map.getZoom() >= 1);
    assert.equal(await viewer.locator('.category-marker').count(),1);
    assert.equal(await viewer.locator('#edit-marker-name').inputValue(),seed.name);
    assert(await viewer.locator('#edit-marker-save').isDisabled());
    assert(await viewer.locator('#copy-location-link').isEnabled());
    await viewer.locator('#account-disclosure > summary').click();
    await viewer.locator('#server-disclosure > summary').click();
    await viewer.locator('#server-selector').selectOption('rosalitarp');
    await viewer.waitForFunction(()=>typeof markers!=='undefined' && activeServerId==='rosalitarp' && markers.length===1);
    assert.equal(new URL(viewer.url()).search,'');
    assert.equal(await viewer.evaluate(()=>selectedMarkerId),null);
    assert.deepEqual(errors,[]);
    await context.close();
  } finally {
    page.removeListener('dialog',dialogs);
    handlers.forEach(handler=>page.on('dialog',handler));
  }
  console.log('PASS: duplicate cancel/override UI, edit/delete recovery UI, clipboard links, fresh signed-out linked view through hidden filters, and manual server switching clears shared focus.');
};
