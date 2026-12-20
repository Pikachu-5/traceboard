import test from 'node:test'
import assert from 'node:assert/strict'
import {refractor} from 'refractor'
import {coloredRows,grammarFor} from '../src/sourceColors.js'

test('source grammars use reviewed extensions and leave unknown files plain',()=>{
  assert.equal(grammarFor('src/Board.TSX'),'tsx')
  assert.equal(grammarFor('server/migrate.sql'),'sql')
  assert.equal(grammarFor('infra/Dockerfile'),'docker')
  assert.equal(grammarFor('LICENSE'),undefined)
  assert.equal(grammarFor('src/object.constructor'),undefined)
})
test('coloring retains the exact code, whitespace, and citation line positions',()=>{
  const text="/* first line\n * second line */\nconst preview = '<example-tag>';\n\n"
  const rows=coloredRows(refractor.highlight(text,'javascript'))
  assert.equal(rows.map(row=>row.map(el=>el[1]).join('')).join('\n'),text)
  assert.equal(rows.length,5)
  assert.equal(rows[0][0][0],'comment')
  assert.equal(rows[1][0][0],'comment')
  assert(rows[2].some(([kind,value])=>kind==='keyword'&&value==='const'))
  assert(rows[2].some(([kind,value])=>kind==='string'&&value.includes('<example-tag>')))
})
