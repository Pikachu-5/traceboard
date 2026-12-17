import {randomUUID} from 'node:crypto'
import {ApiError,requireValue} from './errors.js'

// The client never supplies the source, origin, commit or digest on save/patch.
// Pin to a random handle in *this actor's* bounded cache; a miss requires a fresh
// import (e.g. process restart). Never silently substitute the current revision.
export function snapshotCache({maxBytes=64*1024*1024,maxPerUser=6,ttl=30*60*1000,now=Date.now}={}) {
  const rows = new Map()
  let used = 0
  function drop(key) {
    const row = rows.get(key)
    if (!row) return
    used -= row.bytes; rows.delete(key)
  }
  function prune() {
    const time = now()
    for (const [key,row] of rows) if (row.expires <= time) drop(key)
  }
  function remember(user,repo) {
    prune()
    const bytes = Buffer.byteLength(JSON.stringify(repo))
    requireValue(bytes <= maxBytes,'The index is too large to keep in memory. Narrow the selected folder.',413,'IMPORT_LIMIT')
    const owned = [...rows].filter(([,row]) => row.user === user)
    while (owned.length >= maxPerUser) drop(owned.shift()[0])
    while (rows.size && used + bytes > maxBytes) drop(rows.keys().next().value)
    const snapshotId = randomUUID()
    const deadline=repo.privateSave?.expiresAt??Infinity
    rows.set(snapshotId,{repo,user,bytes,deadline,expires:Math.min(deadline,now()+ttl)})
    used += bytes
    return {...repo,snapshotId}
  }
  function get(user,{snapshotId,revision,digest,commit}) {
    prune()
    const row = rows.get(snapshotId)
    if (!row || row.user !== user) throw new ApiError('This snapshot expired or is unavailable. Re-import it or reopen a private save.',410,'SNAPSHOT_EXPIRED')
    requireValue(revision === row.repo.revision && (digest === undefined || digest === row.repo.digest) &&
      (commit === undefined || commit === row.repo.commit),'The source changed. Reopen this revision before continuing.',409,'STALE_REVISION')
    row.expires = Math.min(row.deadline,now()+ttl)
    rows.delete(snapshotId); rows.set(snapshotId,row)
    return row.repo
  }
  function clear(user) {
    for (const [key,row] of rows) if (row.user === user) drop(key)
  }
  function clearSaved(user,id) {
    for(const [key,row] of rows)if(row.user===user&&row.repo.privateSave&&(!id||row.repo.privateSave.id===id))drop(key)
  }
  return {remember,get,clear,clearSaved,prune}
}
