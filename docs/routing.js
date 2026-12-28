// The only executable change is a choice between two built-in routing policies.
// Agent-provided strings never become commands, module paths or executable code.
export const routingFix = { type: 'spa-fallback', target: '/index.html', exclude: ['/api/', '/assets/'] }

export function allowed(change) {
  return change && Object.keys(change).length === 3 &&
    change.type === routingFix.type && change.target === routingFix.target &&
    JSON.stringify(change.exclude) === JSON.stringify(routingFix.exclude)
}

export async function runFixture(change) {
  if (change !== null && !allowed(change)) throw new Error('Unsupported routing change')
  const files = new Map([['/index.html', '<main>Dashboard</main>'], ['/assets/app.css', 'main{display:block}']])
  function serve(path, accept) {
    const fallback = change && !change.exclude.some(prefix => path.startsWith(prefix)) &&
      accept === 'text/html'
    const file = files.get(path) ?? (fallback ? files.get(change.target) : undefined)
    return new Response(file,{status:file===undefined?404:200})
  }
  const cases = [
    ['/dashboard', 200, files.get('/index.html')],
    ['/assets/app.css', 200, files.get('/assets/app.css')],
    ['/api/missing', 404, ''],
    ['/assets/missing.js', 404, '']
  ]
  return Promise.all(cases.map(async ([path, expected, body]) => {
    const res = serve(path, 'text/html')
    const actual = await res.text()
    return { path, expected, status: res.status, passed: res.status === expected && actual === body }
  }))
}
