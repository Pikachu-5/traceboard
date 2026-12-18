// Read-only adapter for previously saved, revision-pinned evidence. No migration or writes.
import {boardOnly,cleanBrief,identity,parseHandoff} from './evidence.js'

export const manifest = repo => ({type:'handoff',version:2,...identity(repo),brief:cleanBrief(),steps:[]})
export const noExtras = book => ({...book,context:boardOnly(book.context)})
export const storagePrefix = repo => 'traceboard:notes:2:'+JSON.stringify([repo.name,repo.commit ? 'github' : repo.mode || 'local'])+':'
export const storageKey = repo => storagePrefix(repo)+JSON.stringify([repo.revision,repo.digest ?? null,repo.commit ?? null])

// Hosted sessions don't touch browser storage, including local history.
export function readShelf(repo) {
  const empty = {book:manifest(repo),archive:[],raw:null}
  try {
    if(repo.hosted) {
      if(!repo.notebook) return empty
      if(repo.notebook.version !== 2 || repo.notebook.context?.patch || repo.notebook.context?.investigation)
        throw Error('Unsupported private notebook.')
      return {...empty,book:parseHandoff(repo,repo.notebook)}
    }
    const raw = localStorage.getItem(storageKey(repo))
    if(raw) {
      const saved = JSON.parse(raw)
      const archive = saved.archive.map(entry=>({
        time:new Date(entry.time).toISOString(),book:parseHandoff(repo,noExtras(entry.book))
      }))
      return {raw,archive,book:saved.book ? parseHandoff(repo,noExtras(saved.book)) : manifest(repo)}
    }
    if(!repo.commit) {
      const old = localStorage.getItem('traceboard:'+JSON.stringify([repo.name,repo.revision]))
      if(old) return {...empty,book:parseHandoff(repo,JSON.parse(old))}
    }
    return empty
  } catch {
    return {...empty,locked:true,warning:repo.hosted ?
      'Invalid saved handoff. The source is open, but no notes were restored.' :
      'Saved notes are unavailable. Changes stay in this tab. Export before leaving.'}
  }
}

