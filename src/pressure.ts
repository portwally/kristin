import type { Era5 } from "./data";

// Split each cell into four triangles around its mean. This resolves saddle
// points consistently and keeps adjacent cells' contour endpoints aligned.
export function isobars(grid: Era5, hour: number): GeoJSON.Feature[] {
  const { nx, ny, lon0, lat0, dlon, dlat, tStart } = grid.meta;
  type Vertex = [number, number, number];
  const lines = new Map<number, number[][][]>();
  const vertex = (x: number, y: number): Vertex =>
    [lon0 + x * dlon, lat0 + y * dlat, grid.cell("msl", hour - tStart, y, x)];
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const corners = [vertex(x,y), vertex(x+1,y), vertex(x+1,y+1), vertex(x,y+1)];
    const values = corners.map(p => p[2]);
    const mid: Vertex = [lon0 + (x+.5)*dlon, lat0 + (y+.5)*dlat, values.reduce((a,b) => a+b)/4];
    for (let level = Math.ceil(Math.min(...values)/4)*4; level < Math.max(...values); level += 4) {
      for (let i = 0; i < 4; i++) {
        const triangle = [corners[i], corners[(i+1)%4], mid];
        const segment: number[][] = [];
        for (let j = 0; j < 3; j++) {
          const a = triangle[j], b = triangle[(j+1)%3];
          if ((a[2] > level) === (b[2] > level)) continue;
          const f = (level-a[2])/(b[2]-a[2]);
          segment.push([a[0]+f*(b[0]-a[0]), a[1]+f*(b[1]-a[1])]);
        }
        if (segment.length === 2) {
          if (!lines.has(level)) lines.set(level, []);
          lines.get(level)!.push(segment);
        }
      }
    }
  }
  return Array.from(lines, ([hPa, coordinates]) => ({
    type: "Feature", properties: { hPa }, geometry: { type: "MultiLineString", coordinates },
  }));
}

export function stormTrack(grid: Era5, first: number, last: number): GeoJSON.Feature[] {
  const features: GeoJSON.Feature[] = [];
  let previous: number[] | undefined;
  for (let hour = first; hour <= last; hour++) {
    const low = grid.low(hour);
    if (!low) { previous = undefined; continue; }
    const point = [low.lon, low.lat];
    if (previous) features.push({type:"Feature", properties:{}, geometry:{type:"LineString", coordinates:[previous, point]}});
    if (hour < last) features.push({type:"Feature", properties:{label:String(hour%24).padStart(2,"0")+":00"},
      geometry:{type:"Point", coordinates:point}});
    previous = point;
  }
  return features;
}
