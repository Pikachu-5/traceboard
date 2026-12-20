/** Source anchors throughout Traceboard count LF boundaries. Drop the phantom row
 * after a final newline, but keep every real blank line, including leading ones. */
export function sourceRows(text) {
  if (!text) return []
  const lines=text.split('\n')
  if (lines.at(-1)==='') lines.pop()
  return lines
}

// Bounds are zero-based and half open. Reuse space at either end of the file
// instead of padding with made-up line numbers or ellipses.
export function sourceWindow(total,requested,full=false) {
  const size=full?250:8
  const valid=Number.isSafeInteger(requested)&&requested>=1&&requested<=total
  const line=valid?requested:0
  const near=line||(requested>total?total:1)
  const start=Math.max(0,Math.min(total-size,near-1-Math.floor((size-1)/2)))
  return {line,start,end:Math.min(total,start+size)}
}
