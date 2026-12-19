import type { Chapter } from "./story";

export interface Scene {
  chapter: Chapter;
  start: number;
  length: number;
  holds: [number,number][];
  motion: number;
}

// Film seconds and historical hours are separate axes. Holds are part of
// the film, so seeking to any second always gives the same observation.
export function makeScenes(chapters: Chapter[], scans: number[], rivers: number[]) {
  let start = 0;
  return chapters.map(chapter => {
    const holds: [number,number][] = chapter.hold ? [chapter.hold] : [];
    if (chapter.id === "peak") for (const t of scans) holds.push([t, 5]);
    if (chapter.id === "rain") for (const t of rivers) holds.push([t, 4]);
    const still = holds.reduce((sum,h)=>sum+h[1],0);
    const reading = Math.ceil(chapter.body.split(/\s+/).length / 3.2) + 3;
    const minMotion = chapter.id === "rain" ? 33 : chapter.id === "peak" ? 20 :
      chapter.id === "breach" ? 19 : chapter.ending ? 25 : chapter.actcard ? 7 : 10;
    const motion = Math.max(minMotion, reading - still);
    const scene = { chapter, start, length: motion + still, holds, motion };
    start += scene.length;
    return scene;
  });
}

export function historicalTime(scene:Scene, seconds:number) {
  const {chapter,holds,motion} = scene;
  if (!chapter.play) return chapter.t;
  const [a,b] = chapter.play;
  let moving = seconds;
  for (const [t,duration] of holds) {
    const arrival = (t-a)/(b-a)*motion;
    if (moving < arrival) break;
    if (moving <= arrival + duration) return t;
    moving -= duration;
  }
  return a + (b-a)*Math.min(1,Math.max(0,moving/motion));
}
