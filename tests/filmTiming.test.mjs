import test from "node:test";
import assert from "node:assert/strict";
import { makeScenes, historicalTime } from "../src/filmTiming.ts";

const chapters = [
  { id: "opening", t: 12, body: "Static scene" },
  { id: "peak", play:[52,54], hold:[53,5], body:"Landfall" },
  { id: "rain", play:[-144,456], body:"Accumulation" },
  { id: "breach", play:[390,428], hold:[401,5], body:"Breach" },
  { id: "end", ending:true, t:2260, body:"End" }
];
const scans = [53+7/60,53+10/60];
const rivers = [92.5,265,401];
const scenes = makeScenes(chapters,scans,rivers);

test("chapters cover the film without gaps and reach each final time",()=>{
  let end=0;
  for(const s of scenes) {
    assert.equal(s.start,end);
    end+=s.length;
    const c=s.chapter;
    assert.equal(historicalTime(s,0),c.play?.[0]??c.t);
    assert.equal(historicalTime(s,s.length),c.play?.[1]??c.t);
    let time=-Infinity;
    for(let i=0;i<=s.length*60;i++) {
      const t=historicalTime(s,i/60);
      assert.ok(t>=time);
      time=t;
    }
  }
});

test("seeking backwards reproduces each timed hold independently",()=>{
  for(const i of [1,2,3]) {
    const s=scenes[i];
    const [a,b]=s.chapter.play;
    let held=0;
    for(const [t,length] of s.holds) {
      const start=(t-a)/(b-a)*s.motion+held;
      assert.ok(historicalTime(s,start+length+0.1)>t);
      assert.equal(historicalTime(s,start+length-.1),t);
      assert.equal(historicalTime(s,start+.1),t);
      assert.ok(historicalTime(s,start-.1)<t);
      held+=length;
    }
  }
  assert.deepEqual(scenes[1].holds.map(h=>h[0]),[53,...scans]);
  assert.deepEqual(scenes[2].holds.map(h=>h[0]),rivers);
});
