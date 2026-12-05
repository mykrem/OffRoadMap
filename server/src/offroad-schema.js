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
  'motorcycle', 'atv', 'ohv', 'trail_visibility', 'winter_road', 'est_width',
  'access:conditional', 'vehicle:conditional', 'motor_vehicle:conditional', 'motorcar:conditional',
].map((key) => ({ key }));

const MOTOR_OK = ['yes', 'permissive', 'designated'];
const AREA_ATTRS = ['name', 'access', 'protect_class', 'protection_title', 'designation', 'operator', 'military', 'landuse', 'leisure', 'boundary', 'ref']
  .map((key) => ({ key }));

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
                    {
                      __any__: [
                        { motor_vehicle: MOTOR_OK }, { motorcar: MOTOR_OK }, { motorcycle: MOTOR_OK }, { atv: MOTOR_OK }, { ohv: MOTOR_OK },
                      ],
                    },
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
        // area boundaries: protected areas, national parks, military and private land
        id: 'areas',
        features: [
          {
            source,
            geometry: 'polygon',
            min_zoom: 7,
            include_when: { boundary: ['national_park', 'protected_area'], leisure: ['nature_reserve'] },
            attributes: [{ key: 'kind', value: 'protected' }, ...AREA_ATTRS],
          },
          {
            source,
            geometry: 'polygon',
            min_zoom: 8,
            include_when: { __any__: [{ landuse: ['military'] }, { military: ['danger_area', 'range', 'training_area', 'base'] }] },
            attributes: [{ key: 'kind', value: 'military' }, ...AREA_ATTRS],
          },
          {
            source,
            geometry: 'polygon',
            min_zoom: 10,
            include_when: {
              __all__: [
                { access: ['private', 'no'] },
                { __any__: [{ landuse: ['forest', 'farmyard', 'farmland', 'meadow', 'industrial', 'quarry', 'orchard', 'vineyard'] }, { leisure: ['park', 'garden'] }] },
              ],
            },
            attributes: [{ key: 'kind', value: 'private' }, ...AREA_ATTRS],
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
              amenity: ['fuel', 'drinking_water', 'shelter', 'water_point', 'toilets'],
              shop: ['car_repair', 'tyres'],
              tourism: ['camp_site', 'caravan_site', 'viewpoint', 'picnic_site', 'wilderness_hut', 'alpine_hut'],
              natural: ['spring', 'peak'],
            },
            attributes: [
              { key: 'amenity' }, { key: 'shop' }, { key: 'tourism' }, { key: 'natural' }, { key: 'name' }, { key: 'ele' },
              { key: 'drinking_water' }, { key: 'opening_hours' },
            ],
          },
        ],
      },
    ],
  };
}
