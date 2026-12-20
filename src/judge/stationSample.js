// Written for this public walkthrough, not exported from an imported repository.
// Every citation points into the exact source shipped here. State is tab-local.
export const files = [
  {id:'src/http.js', short:'http.js', label:'Receive', lines:[
    "import { saveReading } from './readings.js';",
    '',
    'export function postReading(db, body) {',
    '  if (!Number.isFinite(body?.celsius)) {',
    '    return { status: 400 };',
    '  }',
    '  saveReading(db, body.celsius);',
    '  return { status: 201 };',
    '}',
  ]},
  {id:'src/readings.js', short:'readings.js', label:'Write', lines:[
    'export function saveReading(db, celsius) {',
    '  const insert = db.prepare(',
    "    'INSERT INTO readings (celsius) VALUES (?)'",
    '  );',
    '  insert.run(celsius);',
    '}',
  ]},
  {id:'db/schema.sql', short:'schema.sql', label:'Store', lines:[
    'CREATE TABLE readings (',
    '  id INTEGER PRIMARY KEY,',
    '  celsius REAL NOT NULL',
    ');',
  ]},
]

export const traces = {
  write:{question:'Where do readings go?',id:'db/schema.sql',line:1,shape:'database',
    label:'Readings table',note:'One row per reading.',answer:'A valid temperature goes through saveReading and becomes one row in the readings table.',
    citations:[['src/http.js',7],['src/readings.js',3],['db/schema.sql',1]]},
  reject:{question:'What if a sensor sends text?',id:'src/http.js',line:4,shape:'service',
    label:'Input check',note:'Reject before the write.',answer:'The request handler checks for a finite number first. A string returns 400 before the database write.',
    citations:[['src/http.js',4],['src/http.js',5],['src/http.js',7]]},
}
