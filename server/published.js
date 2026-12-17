import {gzipSync,gunzipSync} from 'node:zlib'
import {parseHandoff} from '../src/evidence.js'
import {folder} from './import.js'
import {sha256} from './analyze.js'
import {ApiError,requireValue} from './errors.js'

const notebookFields = new Set(['type','version','name','revision','digest','commit','steps','brief','context','parent','session'])
const allowedContext = new Set(['canvas','proposal'])
const MAX_NOTEBOOK = 512*1024
const MAX_SNAPSHOT = 32_000_000

export function validateNotebook(repo,data) {
  requireValue(data && data.type === 'handoff' && data.version === 2 &&
    data.name === repo.name && data.revision === repo.revision && data.digest === repo.digest && data.commit === repo.commit,
    'The notebook does not belong to this snapshot.',409,'STALE_NOTEBOOK')
  requireValue(Object.keys(data).every(k => notebookFields.has(k)) &&
    Object.keys(data.context || {}).every(k => allowedContext.has(k)),
    'Only chapters, decisions, reviewed summaries, canvas actions and design notes may be saved online.')
  try {
    requireValue(Buffer.byteLength(JSON.stringify(data)) <= MAX_NOTEBOOK,'Notebook exceeds 512 KiB.',413,'NOTEBOOK_LIMIT')
    // Rebuild through the same allowlist and source-anchor checks as local imports.
    // Never persist an arbitrary client object, patch, question history or provider answer.
    return parseHandoff(repo,data)
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError('Notebook validation failed. Check its anchors, fields and sensitive text.')
  }
}

export function encodeSnapshot(repo,notebook) {
  requireValue(repo.connector!=='github-app' && repo.access!=='installation','Private GitHub App source cannot be saved or shared.',403,'SOURCE_ACCESS')
  const {name,files,digest,revision,commit,ref,ticket,side,scope,coverage,skipped,connector} = repo
  const saved = {version:2,name,files,digest,revision,commit,ref,ticket,side,scope,coverage,skipped,connector}
  if (notebook != null) saved.notebook = validateNotebook(repo,notebook)
  const json = JSON.stringify(saved)
  requireValue(Buffer.byteLength(json) <= MAX_SNAPSHOT,'Snapshot exceeds the hosted storage limit.',413,'SNAPSHOT_LIMIT')
  const bytes = gzipSync(json)
  return {bytes,digest:sha256(bytes),hasNotebook:!!saved.notebook}
}

export function decodeSnapshot(bytes,metadata) {
  const invalid = () => new ApiError('The private snapshot failed integrity verification. Re-import the original source.',409,'SNAPSHOT_INTEGRITY')
  if (bytes.length > MAX_SNAPSHOT || sha256(bytes) !== metadata.digest) throw invalid()
  try {
    const saved = JSON.parse(gunzipSync(bytes,{maxOutputLength:MAX_SNAPSHOT}))
    // Re-index from the stored source, not serialized AST objects or browser metadata.
    // v1 saves are supported only as plain, unpinned folder snapshots.
    const repo = folder({name:saved.name,files:saved.files})
    if (repo.revision !== saved.revision || repo.revision !== metadata.revision) throw invalid()
    if (saved.version === 2) {
      if (saved.digest !== repo.digest || saved.commit !== metadata.commit ||
        (!!saved.notebook !== metadata.hasNotebook)) throw invalid()
      if (saved.commit !== null && !/^[a-f0-9]{40}$/.test(saved.commit)) throw invalid()
      if (saved.connector!==undefined) {
        if (!['github','gitlab','bitbucket','zip'].includes(saved.connector) ||
          ((saved.connector==='zip') !== (saved.commit===null))) throw invalid()
        repo.connector=saved.connector
      }
      Object.assign(repo,{commit:saved.commit,ref:saved.ref,ticket:saved.ticket,side:saved.side,scope:saved.scope})
      if (saved.coverage?.selected === repo.nodes.length && saved.coverage.enumerated === repo.nodes.length + saved.skipped) {
        repo.skipped = saved.skipped
        repo.coverage = {...saved.coverage,parsed:repo.coverage.parsed}
        if (repo.coverage.pending || repo.coverage.complete === false) repo.notices.push('This private save contains a partial inventory.')
      }
      if (saved.notebook) repo.notebook = validateNotebook(repo,saved.notebook)
    } else if (saved.version != null || metadata.commit || metadata.hasNotebook) throw invalid()
    return repo
  } catch { throw invalid() }
}
