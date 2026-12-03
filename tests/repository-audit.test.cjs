const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {session, store, cloud, collection, db, read} = require('./server-profiles.test.cjs');
const root = path.resolve(__dirname, '..');
const json = file => JSON.parse(read(file));

async function main() {
  const html = read('index.html');
  const version = read('js/config.js').match(/APP_VERSION = "([^"]+)"/)[1];
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'Unique HTML IDs');
  for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (/^https?:/.test(match[1])) continue;
    const [asset, query] = match[1].split('?');
    assert(fs.existsSync(path.join(root, asset)), asset);
    if (query?.startsWith('v=')) assert.equal(query, 'v='+version);
  }
  for (const file of fs.readdirSync(path.join(root, 'js'))) new vm.Script(read('js/'+file));
  const categories = json('data/categories.json');
  const groups = json('data/type-groups.json');
  assert.equal(new Set(categories.map(c=>c.id)).size, categories.length);
  assert.equal(new Set(groups.map(g=>g.id)).size, groups.length);
  for (const group of groups) assert(fs.existsSync(path.join(root,group.icon)), group.icon);
  let typeCount = 0;
  for (const category of categories) {
    const types = json(`data/types/${category.id}.json`);
    assert.equal(new Set(types.map(t=>t.id)).size, types.length, category.id);
    for (const type of types) assert(groups.some(g=>g.id===type.group), `${category.id}/${type.id}: group`);
    typeCount += types.length;
  }

  store.clear(); cloud.clear();
  const s = session();
  await s.run('initializeFirebaseStorage()');
  vm.runInContext(read('js/markerManager.js'),s.c);
  s.run('setAutosaveStatus=()=>{};refreshMarkers=()=>{};selectMarker=()=>{};updateMarkerStats=()=>{};renderMarkerDetails=()=>{};');
  const a = {id:'a',name:'A',category:'npcs',type:'npc',x:1,y:2};
  const remote = {...a,id:'remote',name:'Remote only'};
  const stale = {...a,id:'stale',name:'Local stale'};
  await collection('markers').doc('a').set(a);
  await collection('markers').doc('remote').set(remote);
  await collection('markers').doc('stale').set({...stale,name:'Newer remote version'});
  s.c.seed=[a,stale];s.run('markers=seed');
  await s.run('updateMarker("a",{notes:"changed"})');
  assert.equal(cloud.get('markers').get('a').notes,'changed');
  assert.equal(cloud.get('markers').get('remote').name,'Remote only');
  assert.equal(cloud.get('markers').get('stale').name,'Newer remote version');
  s.c.imported=[{...a,id:'imported'},stale];
  await s.run('mergeMarkers(imported)');
  assert(cloud.get('markers').has('imported'));
  assert(cloud.get('markers').has('remote'));
  assert.equal(cloud.get('markers').get('stale').name,'Newer remote version');

  const herb = {...a,id:'herb',category:'herbs',type:'agarita',uses:['Medicine']};
  s.c.seed=[herb,{...herb,id:'same-herb'},{...herb,id:'other-herb',type:'yarrow'}];
  s.run('markers=seed');
  await s.run('updateMarker("herb",{itemUse:"Shared value"})');
  assert.equal(cloud.get('markers').get('same-herb').itemUse,'Shared value');
  assert(!cloud.get('markers').has('other-herb'));

  // Offline edits remain local until the explicitly confirmed sync path.
  s.run('savePendingLocalMarkers(markers)');
  await s.run('updateMarker("herb",{notes:"offline edit"})');
  assert.notEqual(cloud.get('markers').get('herb').notes,'offline edit');
  assert(s.run('hasPendingLocalMarkers()'));
  s.run('clearPendingLocalMarkers()');

  // All imports are checked before replacement can discard invalid records.
  s.c.backup=s.run('createMarkerExport(markers)');
  s.c.backup.markers.push({...a,x:'invalid'});
  assert.equal(s.run('validateMarkerImport(backup).ok'),false);
  s.c.backup.markers=[a,a];assert.equal(s.run('validateMarkerImport(backup).ok'),false);

  // Reuse the archive batch convention, including upserts with no collection read.
  const originalBatch=db.batch;const sizes=[];
  db.batch=()=>{const batch=originalBatch();let size=0;return {set(...args){size++;batch.set(...args)},delete(...args){size++;batch.delete(...args)},async commit(){sizes.push(size);return batch.commit()}}};
  try {
    s.c.many=Array.from({length:805},(_,i)=>({...a,id:'bulk-'+i}));
    assert(await s.run('saveMarkersToFirebase(many,false)'));
    assert.deepEqual(sizes,[400,400,5]);
    assert(cloud.get('markers').has('remote'));
  } finally { db.batch=originalBatch; }

  s.run('saveCandidateIdSet(LEGACY_HIDDEN_CANDIDATES_STORAGE_KEY,new Set(["legacy"]));saveCandidateIdSet(REMOVED_POSSIBLE_LOCATIONS_STORAGE_KEY,new Set())');
  assert.equal(s.run('loadRemovedPossibleLocationIds().size'),0,'Restored legacy points stay restored');
  s.run('candidateSurveyData=[{candidateId:"active"}];removedPossibleLocationIds=new Set(["old","active"])');
  assert.equal(s.run('getCandidateSurveyCounts().remaining'),0);
  console.log(`PASS: ${categories.length} categories, ${typeCount} types, ${groups.length} icon references, HTML assets/version, scoped edits, shared herb updates, offline preservation, import validation, bounded batches and survey recovery.`);
}
main().catch(error=>{console.error(error);process.exitCode=1});

