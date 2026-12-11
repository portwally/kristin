// Story chapters (concept B). Each chapter sets the clock, the camera and which layers matter.
// Every figure here comes from data/events.csv or the SNIRH series; sources are listed in the event feed.
import { at } from "./data";
import { PT } from "./i18n";
import { STORY_PT } from "./story_pt";

export type ChartKey = "gust" | "msl" | "power" | "rain" | "levels" | "res" | "forest";

export interface Chapter {
  id: string;
  act: 1 | 2 | 3;
  kicker: string;
  title: string;
  body: string;
  t: number;              // clock time the chapter shows
  play?: [number, number]; // optional: animate the clock across this range while the chapter is active
  speed?: number;          // optional: clock hours per second while this chapter plays
  hold?: [number, number]; // optional: stop the clock at this time for this many seconds (a beat)
  bignum?: "gust" | "occ";  // optional: a large on-map readout (strongest gust so far, or the occurrence count)
  deaths?: boolean;         // optional: the quiet death markers
  cover?: boolean;          // the opening title card
  actcard?: boolean;        // a full-screen act title card over the live map
  ending?: boolean;         // the closing chapter: totals, sources and where to go next
  // fit: frame the whole data area (satellite and ERA5) to the window instead of using center/zoom
  camera: { center: [number, number]; zoom: number; pitch?: number; bearing?: number; fit?: boolean };
  chart?: ChartKey | "none"; // the one chart shown large next to this chapter ("none": no chart)
  layers: { sat?: boolean; gust?: boolean; wind?: boolean; floods?: boolean; terrain?: boolean; gauges?: boolean; forest?: boolean; rain?: boolean };
}

export const CHAPTERS: Chapter[] = [
  {
    id: "open", act: 1, kicker: "Portugal · 27–28 January 2026", title: "Kristin",
    body: "In one night a storm crossed central Portugal with the strongest gusts its stations had recorded, and weeks of rain followed. This is that night and the weeks after it, rebuilt hour by hour from open satellite, weather, river and emergency-mapping data. Scroll to begin.",
    t: at(1, 27, 21), play: [at(1, 27, 21), at(1, 28, 6)], speed: 2, cover: true,
    camera: { center: [-10.5, 40.0], zoom: 5.6, fit: true }, layers: { sat: true, wind: true },
  },
  {
    id: "act1", act: 1, kicker: "Act 1 · 27–28 January", title: "The wind", actcard: true,
    body: "A low deepens explosively off the coast in the evening and crosses central Portugal before dawn.",
    t: at(1, 27, 18), play: [at(1, 27, 18), at(1, 28, 8)],
    camera: { center: [-10.5, 40.0], zoom: 5.6, fit: true }, layers: { sat: true, wind: true, gust: true },
  },
  {
    id: "train", act: 1, kicker: "20–27 January", title: "A storm train",
    body: "Storms Ingrid (20 Jan) and Joseph (25 Jan) had already soaked central Portugal. By 24 January the Tejo flood plan was at yellow. Heavy rain on 26–27 January left the ground with nowhere to put more water.",
    t: at(1, 27, 0), camera: { center: [-10.5, 40.0], zoom: 5.6, fit: true }, layers: { wind: true, gust: true }, chart: "rain",
  },
  {
    id: "warn", act: 1, kicker: "Tue 27 Jan · 10:19", title: "Red warnings, and a name",
    body: "IPMA issues red wind warnings for Porto, Aveiro and Coimbra for 03:00–06:00 the next morning, and red sea warnings for ten coastal districts. In the afternoon the new low is named Kristin; forecast gusts rise to 160–180 km/h. At 16:00 Civil Protection goes to its highest readiness level.",
    t: at(1, 27, 12), camera: { center: [-10.5, 40.0], zoom: 5.6, fit: true }, layers: { sat: true, wind: true }, chart: "msl",
  },
  {
    id: "bomb", act: 1, kicker: "Tue 27 Jan 21:00 → Wed 28 Jan 03:00", title: "Explosive deepening offshore",
    body: "West of the coast the low deepens explosively. Watch the cloud head curl into a hook as the pressure falls. The L marks ERA5's lowest sea-level pressure each hour; ERA5's ~30 km grid smooths the real minimum (about 975 hPa reported at landfall).",
    t: at(1, 27, 21), play: [at(1, 27, 21), at(1, 28, 3)],
    camera: { center: [-10.5, 40.0], zoom: 5.6, fit: true }, layers: { sat: true, wind: true }, chart: "msl",
  },
  {
    id: "sting", act: 1, kicker: "Wed 28 Jan · 02:49", title: "The sting jet is spotted",
    body: "IPMA detects a sting jet, a narrow band of descending air under the cloud head, and the expected landfall point north of Cabo Mondego, and tells the authorities. Leiria's warning goes from orange to red around 04:00 (that time is only in a search snippet, not confirmed).",
    t: at(1, 28, 2, 49), play: [at(1, 28, 2), at(1, 28, 5)],
    camera: { center: [-9.2, 39.9], zoom: 6.6 }, layers: { sat: true, wind: true, gust: true }, chart: "gust",
  },
  {
    id: "peak", act: 1, kicker: "Wed 28 Jan · 05:00–05:40", title: "176 km/h, then the sensor dies",
    body: "Monte Real air base logs a 176 km/h gust at 05:00, its last reading before the anemometer is destroyed. IPMA's own network peaks at Leiria aerodrome: 156 km/h at 05:20. A wind-farm station at Degracias, Soure, reports 208.8 km/h at 05:40, but it is not an IPMA station and the value is not validated. ERA5's coloured gust field tops out near 130 km/h: the model cannot resolve the jet's core.",
    t: at(1, 28, 5), play: [at(1, 28, 2, 30), at(1, 28, 6, 30)], speed: 0.4, hold: [at(1, 28, 5), 3], bignum: "gust",
    camera: { center: [-8.75, 39.85], zoom: 8.2 }, layers: { wind: true, gust: true }, chart: "gust",
  },
  {
    id: "forest", act: 1, kicker: "Wed 28 Jan · 05:00–06:10", title: "The forests go down",
    body: "Behind the gust front, pine and eucalyptus stands between the coast at Marinha Grande and Ferreira do Zêzere fall. Copernicus later maps 14,803 ha of wind-damaged forest here, 4,447 ha of it severe, and calls that conservative; in the Mata Nacional de Leiria, ICNF counts about 1,200 ha of adult pine more than 90 % destroyed. When each patch appears is modelled: it is the hour the strongest ERA5 gust passed over it.",
    t: at(1, 28, 5, 30), play: [at(1, 28, 4, 30), at(1, 28, 7, 0)], speed: 0.3,
    camera: { center: [-8.68, 39.74], zoom: 9.2, pitch: 35 }, layers: { gust: true, forest: true }, chart: "forest",
  },
  {
    id: "dark", act: 1, kicker: "Wed 28 Jan · 06:00", title: "A million customers in the dark",
    body: "E-REDES counts about one million customers without power at the peak. National electricity use falls 13–20 % below a normal Wednesday by 06:00. By 13:00 more than half of the 529,000 still cut off are in Leiria district.",
    t: at(1, 28, 6), camera: { center: [-8.6, 39.8], zoom: 7.2 }, layers: { wind: true }, chart: "power",
  },
  {
    id: "count", act: 1, kicker: "Wed 28 Jan · daytime", title: "Counting the damage",
    body: "The A1 motorway is cut near Fátima at 07:53; the Linha do Norte stops between Fátima and Alfarelos. By 22:00 Civil Protection has 5,463 occurrences: 3,375 fallen trees and 1,138 collapsed structures. Five deaths are confirmed that day; Marinha Grande's mayor reports the town cut off from power, water and phones.",
    t: at(1, 28, 14), play: [at(1, 28, 7), at(1, 28, 22)], bignum: "occ", deaths: true,
    camera: { center: [-8.75, 38.45], zoom: 7.1 }, layers: {}, chart: "power",
  },
  {
    id: "rivers", act: 1, kicker: "Thu 29 – Fri 30 Jan", title: "The rivers answer",
    body: "A day after the wind, the water arrives. The Ceira peaks at Ponte Conraria (7.05 m) at 20:30 on 29 January. Upstream on the Mondego, Ponte Penacova reaches 9.13 m late on 30 January, and its record stops at noon on 31 January.",
    t: at(1, 29, 20), play: [at(1, 29, 6), at(1, 31, 0)],
    camera: { center: [-8.42, 40.22], zoom: 9.4, pitch: 50, bearing: -20 }, layers: { gauges: true, terrain: true, rain: true }, chart: "levels",
  },
  {
    id: "act2", act: 2, kicker: "Act 2 · 31 January – 15 February", title: "The water", actcard: true,
    body: "Storm after storm falls on ground that is already soaked. The reservoirs make room, the rivers rise, and a dike gives way.",
    t: at(1, 31), play: [at(1, 26), at(2, 15)], speed: 24,
    camera: { center: [-8.3, 39.8], zoom: 6.6 }, layers: { rain: true, gauges: true },
  },
  {
    id: "dams", act: 2, kicker: "Sat 31 Jan – Sun 1 Feb", title: "The dams make room",
    body: "Aguieira, the big Mondego reservoir, empties 82 million m³ in a single day, and Castelo de Bode on the Zêzere about 97 million m³: space for the next storm. Leonardo is named on 2 February; Marta follows on 5 February.",
    t: at(2, 1, 12), play: [at(1, 30, 0), at(2, 4, 0)],
    camera: { center: [-8.3, 40.0], zoom: 8.0, pitch: 45 }, layers: { gauges: true, terrain: true }, chart: "res",
  },
  {
    id: "rain", act: 2, kicker: "20 Jan – 13 Feb", title: "Storm after storm",
    body: "The ground was wet before Kristin: in the week before, satellites estimate about 85 mm of rain over the Mondego basin. Then the storms come one after another: Kristin, Leonardo on 2 February, Marta on 5 February, and two more wet days on 10 and 11 February that bring about 85 mm on their own, just before the Casais dike gives way. From 26 January to 13 February the Mondego basin gets about 460 mm on average, the Lis about 400 mm and the much larger Tejo basin about 195 mm. These are satellite estimates (NASA IMERG), not corrected with rain gauges; ERA5 gives a similar 430 mm for the Mondego.",
    t: at(2, 5, 12), play: [at(1, 30, 0), at(2, 14, 0)], speed: 12,
    camera: { center: [-8.2, 39.7], zoom: 6.7 }, layers: { gauges: true, rain: true }, chart: "rain",
  },
  {
    id: "tejo", act: 2, kicker: "Fri 6 Feb · 01:00", title: "The Tejo peaks",
    body: "At Almourol the Tejo reaches 11.62 m, in the same hour as its reported peak flow of 9,057 m³/s. Downstream, satellite radar maps the lezíria around Salvaterra de Magos under water on 6, 7 and 8 February.",
    t: at(2, 6, 1), play: [at(2, 4, 0), at(2, 8, 12)],
    camera: { center: [-8.62, 39.2], zoom: 9.0, pitch: 55, bearing: 20 }, layers: { gauges: true, floods: true, terrain: true }, chart: "levels",
  },
  {
    id: "breach", act: 2, kicker: "Wed 11 Feb · 17:00", title: "The Casais dike breaks",
    body: "In Coimbra the Mondego at Ponte Santa Clara peaks at 4.32 m at 17:00, the hour the right-bank dike at Casais gives way next to the A1. The motorway closes around 17:45; part of its viaduct deck later collapses. About 3,500 people are moved out of the lowlands. On the next satellite map, the new water next to the breach covers about half a square kilometre: most of the fields around it were already flooded on 10 February.",
    t: at(2, 11, 17), play: [at(2, 11, 6), at(2, 12, 20)], speed: 2, hold: [at(2, 11, 17), 5],
    camera: { center: [-8.505, 40.222], zoom: 11.6, pitch: 55, bearing: -70 }, layers: { gauges: true, floods: true, terrain: true, rain: true }, chart: "levels",
  },
  {
    id: "valley", act: 2, kicker: "12–15 Feb", title: "The lower Mondego under water",
    body: "Radar satellites pass again on 12 and 14 February. Each satellite map shows one moment. Between them nobody saw the water, so the map interpolates along the terrain from one map to the next; the bright edge is water advancing or receding. Tested by hiding a map and predicting it from its neighbours, this beats simply holding the last map in 5 of 6 cases. The calamity declaration for 68 municipalities ends at 23:59 on 15 February.",
    t: at(2, 14, 23, 12), play: [at(2, 12, 0), at(2, 16, 0)],
    camera: { center: [-8.62, 40.18], zoom: 10.4, pitch: 62, bearing: 15 }, layers: { gauges: true, floods: true, terrain: true }, chart: "levels",
  },
  {
    id: "act3", act: 3, kicker: "Act 3 · 28 January – 30 April", title: "The forest", actcard: true,
    body: "The trees fell in one night, but clouds hid the ground for weeks. It takes satellites three months to find them.",
    t: at(1, 28), play: [at(1, 28), at(4, 30)], speed: 168,
    camera: { center: [-8.78, 39.98], zoom: 8.8, pitch: 20 }, layers: { forest: true },
  },
  {
    id: "seen", act: 3, kicker: "28 Jan – 30 Apr", title: "Satellites find the fallen trees",
    body: "The trees fell in one night, but clouds hid the ground for weeks. Each green cell is a disturbance alert from Landsat and Sentinel-2 imagery (Global Forest Watch), shown on the day a satellite first saw the change: a few in early February, most between 21 February and 7 March, when the sky cleared. The Copernicus damage map underneath was made from images taken between 22 February and 1 April.",
    t: at(3, 7), play: [at(1, 28), at(4, 30)], speed: 168,
    camera: { center: [-8.62, 39.73], zoom: 9.0, pitch: 25 }, layers: { forest: true }, chart: "forest",
  },
  {
    id: "compare", act: 3, kicker: "By 30 April", title: "Two maps that disagree",
    body: "By the end of April the alerts cover about 13,700 ha in this area, but only about 2,300 ha of that lies inside the 14,803 ha Copernicus mapped. Copernicus calls its map conservative (about 59 % overall accuracy); the alerts also catch clear-felling, the salvage logging that followed and other changes. Local estimates are far higher than either: Leiria's council spoke of more than 10,000 ha of fallen trees in its municipality alone.",
    t: at(4, 30), camera: { center: [-8.93, 39.79], zoom: 10.6, pitch: 30, bearing: -15 }, layers: { forest: true }, chart: "forest",
  },
  {
    id: "gaps", act: 3, kicker: "About this reconstruction", title: "What the data cannot show",
    body: "There is no open radar archive, so rain comes from satellites (NASA IMERG Late run, about 10 km, not corrected with this month's rain gauges); IPMA station history only exists in reports, river flow in m³/s is missing for most gauges, and the Penacova gauge falls silent on 31 January. The wind field is ERA5 reanalysis and underestimates peak gusts by about 30 %. The water between satellite maps is interpolated, not simulated, and before the first map it is scaled from the gauge. Hatched bands on the timeline mark these gaps.",
    t: at(2, 11, 17), camera: { center: [-8.6, 39.8], zoom: 7.0 }, layers: { gauges: true, rain: true }, chart: "levels",
  },
  {
    id: "end", act: 3, kicker: "27 January – 30 April 2026", title: "After Kristin",
    body: "One night of wind, three weeks of water, and three months of satellites finding the fallen trees. Every figure in this story comes from a public source; each event in Explore mode links to its own.",
    t: at(4, 30), camera: { center: [-8.45, 39.75], zoom: 7.4, pitch: 20 }, layers: { forest: true }, chart: "forest", ending: true,
  },
];

// Portuguese: same chapters, same figures, text from story_pt.ts
if (PT) for (const c of CHAPTERS) Object.assign(c, STORY_PT[c.id] ?? {});

