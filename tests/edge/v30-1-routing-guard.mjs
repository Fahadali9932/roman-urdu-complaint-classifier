// Independent contract fixtures authored from the civic domain scope, not the
// frozen holdout. Never modify benchmark cases to satisfy these unit checks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {applyV30_1RoutingGuard as guard} from '../../supabase/functions/_shared/v30_1-routing-guard.ts';
const triplets=[
 ['Bijli nahi ati, pani ki tanki khaali hai aur gas bhi band hai.',['kelectric'],['kelectric','kwsc','ssgc']],
 ['Sarak toot gayi, kachra nahi uthaya gaya aur imarat ki chhat gir rahi hai.',['kmc'],['kmc','sswmb','sbca']],
 ['Bejli nhi, gutter ubal raha hai aur gass leak hai.',['kelectric','kwsc'],['kelectric','kwsc','ssgc']],
 ['Transformer phat gaya, sewerage line choke hai aur road par khadday hain.',['kelectric'],['kelectric','kwsc','kmc']],
 ['Dustbin overflow hai. Illegal construction chal rahi. Gas meter kharab hai.',['sswmb'],['sswmb','sbca','ssgc']],
 ['Pani ki supply band, kooda jama, building ki deewar mein daraar.',['kwsc'],['kwsc','sswmb','sbca']],
 ['Electricity outage, footpath broken, garbage not collected.',['kelectric','kmc'],['kelectric','kmc','sswmb']],
 ['Gas leak aur sewer pipe phati hai. Neeche khadda bhi hai.',['ssgc','kwsc'],['ssgc','kwsc','kmc']],
 ['Paani nahi milta aur bijlinhi aa rahi, kachra bhi pada hai.',['kwsc'],['kwsc','kelectric','sswmb']],
 ['KMC road toot gayi. SSGC gas ka masla. SBCA building unsafe.',['kmc'],['kmc','ssgc','sbca']],
 ['Teen alag maslay hain, pani band hai.',['kwsc'],['kwsc']],
];
for(const [text,pred,possible] of triplets) test('review-only: '+text,()=>{
 const r=guard(text,pred);assert.equal(r.hold,true);assert.deepEqual(r.autoDepartments,[]);
 for(const d of possible)assert.ok(r.reviewCandidates.includes(d),d);
 assert.deepEqual(r.selectedDepartments,pred);
});
const regular=[
 ['Gas band hai, choolha nahi jal raha.',['ssgc']],
 ['Bijli nhi aa rahi.',['kelectric']],
 ['K-Electric ki taar toot kar gir gayi jis se kachray mein aag lag gayi',['kelectric']],
 ['Bijli bhi teen din se band hai aur gutter ka ganda pani bhi sadak par beh raha hai',['kelectric','kwsc']],
 ['Transformer ke paas gas meter leak hai.',['ssgc']],
 ['Kachra road par pada hai aur gutter ka pani beh raha hai.',['sswmb','kwsc']],
 ['Street light kharab hai. Pani bhi nahi aa raha.',['kmc','kwsc']],
 ['Road repair karo aur gas supply bahal karo.',['kmc','ssgc']],
 ['Masla hai lekin samajh nahi aa rahi. ',[]],
];
for(const [text,pred] of regular)test('no new automatic assignment: '+text,()=>{
 const r=guard(text,pred);assert.equal(r.hold,false);assert.deepEqual(r.autoDepartments,pred);
});
test('clarification cannot conceal a possible third domain',()=>{
 const r=guard('Bijli band hai aur gas bhi band hai',['kelectric'],'pani bhi nahi milta');
 assert.equal(r.hold,true);assert.deepEqual(r.autoDepartments,[]);
});
test('lexical evidence never creates an automatic department when model returns none',()=>{
 const r=guard('gas band hai',[]);assert.deepEqual(r.autoDepartments,[]);
});
test('invalid classifier department fails closed',()=>{
 const r=guard('gas band hai',['ssgc','not_a_department']);assert.equal(r.hold,true);assert.deepEqual(r.autoDepartments,[]);
 assert.equal(r.reason,'INVALID_CLASSIFIER_OUTPUT');
});
test('three classifier departments hold without any lexical match',()=>{
 const r=guard('please help',['kelectric','kwsc','ssgc']);assert.equal(r.hold,true);assert.deepEqual(r.autoDepartments,[]);
});
test('candidate metadata contains only enumerated department identifiers, never input text',()=>{
 const raw='Mera number 03001234567 hai. gas band hai; bijli nahi, pani band.';
 const r=guard(raw,['ssgc']);assert.ok(!JSON.stringify(r).includes('03001234567'));
});
