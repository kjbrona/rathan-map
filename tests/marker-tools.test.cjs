const assert = require('node:assert/strict');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const {session,store,cloud,local,collection,db,read,clone} = require('./server-profiles.test.cjs');
function client(id='rosalitarp', url) {
  const s=session(id,true,url);
  Object.assign(s.c,{crypto:{randomUUID},confirm:()=>true,alert:message=>s.c.lastAlert=message});
  vm.runInContext(read('js/markerTools.js'),s.c);
  vm.runInContext(read('js/markerManager.js'),s.c);
  s.run('renderMarkerRecovery=()=>{};applyServerReadOnlyUI=()=>{};setAutosaveStatus=()=>{};refreshMarkers=()=>{};selectMarker=id=>selectedMarkerId=id;renderMarkerDetails=()=>{};updateMarkerStats=()=>{};');
  return s;
}
async function main() {
  store.clear();cloud.clear();
  local.setItem('explorer-server-profiles',JSON.stringify([{id:'ranch',name:'Ranch Roleplay'}]));
  const linked=session('ranch',false,'https://explorer.rathan.com/?server=rosalitarp&marker=shared');
  assert.equal(linked.run('activeServerId'),'rosalitarp');
  assert.equal(await linked.run('selectLandingServer()'),false);
  await linked.run('switchServer("ranch")');
  assert.equal(new URL(linked.c.location.href).search,'');
  // Discover a linked server from cloud, preserving the link across its reload.
  await collection('serverProfiles').doc('third').set({id:'third',name:'Third'});
  const fresh=session('ranch',false,'https://explorer.rathan.com/?server=third&marker=shared');
  await fresh.run('initializeFirebaseStorage();refreshServerProfiles()');
  assert.equal(await fresh.run('selectLandingServer()'),true);
  assert.equal(local.getItem('explorer-explicit-server-switch'),'third');
  assert(new URL(fresh.c.location.href).searchParams.has('marker'));

  const s=client();await s.run('initializeFirebaseStorage()');
  const original={id:'a',name:'Stable',category:'hidden',type:'stable',x:100,y:100,notes:'Before',custom:{keep:true}};
  s.c.seed=original;s.run('markers=[seed]');
  await collection('markers').doc('a').set(original);
  assert.deepEqual(JSON.parse(s.run('JSON.stringify(nearbyDuplicateLocations({...seed,id:"b",x:130,y:140}))')), [original]);
  assert.equal(s.run('nearbyDuplicateLocations({...seed,id:"b",x:151}).length'),0);
  assert.equal(s.run('nearbyDuplicateLocations({...seed,id:"b",type:"wardrobe"}).length'),0);
  assert.equal(s.run('nearbyDuplicateLocations(seed).length'),0);
  const link=new URL(s.run('locationLink("id with space")'));
  assert.equal(link.searchParams.get('marker'),'id with space');
  assert.equal(link.searchParams.get('server'),'rosalitarp');

  const originalTx=db.runTransaction;
  db.runTransaction=async callback=>{
    const writes=[];
    const result=await callback({get:async ref=>{
      const slash=ref.path.lastIndexOf('/');const value=cloud.get(ref.path.slice(0,slash))?.get(ref.path.slice(slash+1));
      return {exists:!!value,data:()=>value?clone(value):undefined};
    },set:(ref,value)=>writes.push(()=>ref.set(value))});
    for(const write of writes) await write();return result;
  };
  try {
    await s.run('updateMarker("a",{notes:"After"})');
    assert.equal(s.run('loadMarkerRecovery()[0].before[0].notes'),'Before');
    await s.run('recoverMarkerChange(loadMarkerRecovery()[0].id)');
    assert.equal(cloud.get('markers').get('a').notes,'Before');
    assert.equal(s.run('getMarkerById("a").custom.keep'),true);
    assert(s.run('loadMarkerRecovery()[0].recoveredAt'));
    await s.run('deleteMarker("a")');assert(!cloud.get('markers').has('a'));
    await s.run('recoverMarkerChange(loadMarkerRecovery()[0].id)');
    assert(cloud.get('markers').has('a'));

    await s.run('updateMarker("a",{notes:"Local edit"})');
    await collection('markers').doc('a').set({...cloud.get('markers').get('a'),notes:'Other editor'});
    await s.run('recoverMarkerChange(loadMarkerRecovery()[0].id)');
    assert.match(s.c.lastAlert,/changed since/);
    assert.equal(cloud.get('markers').get('a').notes,'Other editor');
    assert.equal(s.run('serverWriteFailed'),false);

    s.run('serverProfiles.find(p=>p.id===activeServerId).status="archived"');
    await s.run('recoverMarkerChange(loadMarkerRecovery()[0].id)');
    assert.equal(cloud.get('markers').get('a').notes,'Other editor');
    s.run('serverProfiles.find(p=>p.id===activeServerId).status="active"');
    s.run('savePendingLocalMarkers(markers)');
    await s.run('updateMarker("a",{notes:"Offline edit"})');
    await s.run('recoverMarkerChange(loadMarkerRecovery()[0].id)');
    assert.equal(s.run('getMarkerById("a").notes'),'Local edit');
    assert.equal(cloud.get('markers').get('a').notes,'Other editor');
    assert(s.run('hasPendingLocalMarkers()'));
    assert.equal(client('ranch').run('loadMarkerRecovery().length'),0);

    const before=s.run('JSON.stringify(markers)');
    const setItem=local.setItem;
    local.setItem=(key,value)=>{if(key.includes('marker-recovery'))throw Error('quota');return setItem(key,value)};
    try { await s.run('deleteMarker("a")');assert.equal(s.run('JSON.stringify(markers)'),before); }
    finally {local.setItem=setItem;}
    s.run('for(let i=0;i<35;i++) recordMarkerRecovery([markers[0]],[markers[0]],"edit")');
    assert.equal(s.run('loadMarkerRecovery().length'),30);
  } finally { db.runTransaction=originalTx; }
  console.log('PASS: linked server selection/discovery/switching, encoded links, duplicate thresholds, edit/delete recovery, metadata, concurrent cloud conflict protection, archived guards, offline recovery, server isolation, quota safety and retention.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
