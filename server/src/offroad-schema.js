/**
 * Planetiler custom-map schema for the offroad overlay.
 * https://github.com/onthegomap/planetiler/tree/main/planetiler-custommap
 *
 * Layers:
 *  - offroad: unpaved roads / tracks with legal-access and difficulty attributes
 *  - barriers: gates, bollards, chains (where a track may be closed)
 *  - fords:    water crossings
 *  - pois:     useful points for overlanding (fuel, water, camping, viewpoints, shelters)
 */
const UNPAVED = [
  'unpaved', 'gravel', 'fine_gravel', 'compacted', 'dirt', 'earth', 'ground', 'grass', 'sand', 'mud',
  'pebblestone', 'rock', 'grass_paver', 'woodchips', 'snow', 'ice', 'stone',
];

const ROAD_ATTRS = [
  'highway', 'tracktype', 'surface', 'smoothness', 'access', 'vehicle', 'motor_vehicle', 'motorcar',
  '4wd_only', 'name', 'ref', 'seasonal', 'width', 'maxweight', 'ford', 'bridge', 'tunnel', 'incline',
].map((key) => ({ key }));

export function offroadSchema(regions) {
  const sources = {};
  for (const r of regions) {
    sources[`osm_${r.id.replace(/-/g, '_')}`] = { type: 'osm', url: r.url, local_path: r.file };
  }
  const source = Object.keys(sources);

  return {
    schema_name: 'OffRoadMap overlay',
    schema_description: 'Offroad tracks, legal access, barriers and POIs from OpenStreetMap',
    attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap contributors</a>',
    sources,
    layers: [
      {
        id: 'offroad',
        features: [
          {
            source,
            geometry: 'line',
            min_zoom: 8,
            include_when: {
              __any__: [
                { highway: ['track'] },
                { '4wd_only': ['yes', 'recommended'] },
                {
                  __all__: [
                    { highway: ['unclassified', 'service', 'road', 'residential', 'tertiary', 'secondary'] },
                    { surface: UNPAVED },
                  ],
                },
                {
                  __all__: [
                    { highway: ['path', 'bridleway', 'byway'] },
                    { __any__: [{ motor_vehicle: ['yes', 'permissive', 'designated'] }, { motorcar: ['yes', 'permissive', 'designated'] }] },
                  ],
                },
              ],
            },
            exclude_when: { area: ['yes'] },
            attributes: ROAD_ATTRS,
          },
        ],
      },
      {
        id: 'barriers',
        features: [
          {
            source,
            geometry: 'point',
            min_zoom: 12,
            include_when: {
              barrier: ['gate', 'lift_gate', 'swing_gate', 'chain', 'bollard', 'block', 'jersey_barrier', 'cattle_grid', 'log', 'sliding_gate', 'kissing_gate'],
            },
            attributes: [{ key: 'barrier' }, { key: 'access' }, { key: 'motor_vehicle' }, { key: 'locked' }],
          },
        ],
      },
      {
        id: 'fords',
        features: [
          { source, geometry: 'point', min_zoom: 11, include_when: { ford: ['yes', 'stepping_stones'] }, attributes: [{ key: 'ford' }, { key: 'name' }] },
        ],
      },
      {
        id: 'pois',
        features: [
          {
            source,
            geometry: 'point',
            min_zoom: 11,
            include_when: {
              amenity: ['fuel', 'drinking_water', 'shelter', 'water_point'],
              tourism: ['camp_site', 'viewpoint', 'picnic_site', 'wilderness_hut', 'alpine_hut'],
              natural: ['spring', 'peak'],
            },
            attributes: [
              { key: 'amenity' }, { key: 'tourism' }, { key: 'natural' }, { key: 'name' }, { key: 'ele' },
              { key: 'drinking_water' }, { key: 'opening_hours' },
            ],
          },
        ],
      },
    ],
  };
}
