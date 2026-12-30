const urls = import.meta.glob<string>('/src/assets/nichika-motions/*.bin', { query: '?url', import: 'default' })
export async function extraMotions(hash: string, signal: AbortSignal) {
  const key = hash.replace(/[^a-zA-Z0-9]/g, '_')
  const load = urls['/src/assets/nichika-motions/' + key + '.bin']
  if (!load || !window.DecompressionStream) return
  const response = await fetch(await load(), { signal, credentials: 'omit' })
  if (!response.ok || !response.body) return
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
