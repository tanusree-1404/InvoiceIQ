const el = id => document.getElementById(id)
const escapeText = value => String(value ?? '—').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c])
const money = cents => cents == null ? '—' : '₹' + (cents / 100).toLocaleString('en-IN', {
  minimumFractionDigits: 2, maximumFractionDigits: 2
})
const badge = decision => `<span class="badge ${decision}">${escapeText(decision)}</span>`

const SAMPLE_META = [
  { vendor: 'Apex Systems', subtitle: 'Exact match', meta: 'INV-2048 · ₹60,000', tone: 'blue' },
  { vendor: 'Northline Office', subtitle: 'Over PO balance', meta: 'INV-3104 · ₹40,000', tone: 'mint' },
  { vendor: 'Northline Office', subtitle: 'Duplicate scan', meta: 'INV-3099 · Scanned PDF', tone: 'mint' },
  { vendor: 'Cascade Labs', subtitle: 'Missing PO', meta: 'INV-4091 · ₹1,18,000', tone: 'violet' },
  { vendor: 'Cascade Labs', subtitle: 'Tax included', meta: 'INV-4092 · ₹1,18,000', tone: 'violet' },
]

const KPI_ICONS = [
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11.2 14.2 15.5 9.8"/></svg>`,
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
]

const DOC_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`

let runs = [], orders = [], samples = [], vendors = {}, selectedFile, busy = false

function formatTimestamp(ts) {
  const d = new Date(ts * 1000)
  const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const clock = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()
  return `<span class="time-date">${day}</span><span class="time-clock">${clock}</span>`
}

function setActiveNav(id) {
  ['invoices', 'orders', 'rules'].forEach(btnId => {
    const btn = el(btnId)
    if (btnId === id) btn.setAttribute('aria-current', 'page')
    else btn.removeAttribute('aria-current')
  })
}

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function render() {
  const filter = el('filter').value
  const query = el('search').value.trim().toLowerCase()
  const categories = [
    { key: 'All decisions', label: 'Processed invoices', cls: 'all' },
    { key: 'Approved', label: 'Approved', cls: 'Approved' },
    { key: 'Review', label: 'Needs review', cls: 'Review' },
    { key: 'Rejected', label: 'Rejected', cls: 'Rejected' },
  ]

  el('metrics').innerHTML = categories.map((cat, i) => {
    const total = i ? runs.filter(r => r.decision === cat.key).length : runs.length
    return `<button class="metric ${filter === cat.key ? 'active' : ''}" data-filter="${cat.key}">
      <span class="metric-copy">
        <span class="metric-label">${cat.label}</span>
        <strong class="metric-val">${total}</strong>
      </span>
      <span class="symbol ${cat.cls}" aria-hidden="true">${KPI_ICONS[i]}</span>
    </button>`
  }).join('')

  const approvedRuns = runs.filter(r => r.decision === 'Approved')
  const approvedValue = approvedRuns.reduce((sum, r) => sum + (r.fields.total || 0), 0)
  const autoPct = runs.length ? Math.round((approvedRuns.length / runs.length) * 100) + '%' : '—'
  const rejectedRuns = runs.filter(r => r.decision === 'Rejected')
  const dupValue = rejectedRuns.reduce((sum, r) => sum + (r.fields.total || 0), 0)
  const med = median(runs.map(r => Number(r.elapsed)).filter(n => !Number.isNaN(n)))
  const medStr = med == null ? '—' : med.toFixed(2) + 's'

  el('substats').innerHTML = `
    <span class="substat-item">Approved value <strong>${money(approvedValue)}</strong></span>
    <span class="substat-item">Auto-approved <strong>${autoPct}</strong></span>
    <span class="substat-item">Unique duplicates <strong>${money(dupValue)}</strong></span>
    <span class="substat-item">Median time <strong>${medStr}</strong></span>
  `

  const visible = runs.filter(r => (filter === 'All decisions' || filter === r.decision) &&
    [r.fields.vendor, r.fields.number, r.fields.po, r.name, r.reason].join(' ').toLowerCase().includes(query))

  const oldestId = runs.length ? runs[runs.length - 1].id : null
  el('history').innerHTML = visible.map(r => {
    const isSeed = r.id === oldestId && r.fields.number === 'INV-3099'
    const subline = `${isSeed ? 'Historical · ' : ''}${escapeText(r.method)} · #${r.id}`
    return `<tr data-id="${r.id}">
      <td>
        <button class="inv-link" type="button">${escapeText(r.fields.number || r.name)}</button>
        <small>${subline}</small>
      </td>
      <td>${escapeText(r.fields.vendor || 'Unknown')}</td>
      <td>${escapeText(r.fields.po || '—')}</td>
      <td class="amount-cell">${money(r.fields.total)}</td>
      <td>${badge(r.decision)}</td>
      <td class="reason-cell">${escapeText(r.reason)}</td>
      <td>${formatTimestamp(r.time)}</td>
      <td class="col-chevron" aria-hidden="true">›</td>
    </tr>`
  }).join('') || '<tr><td colspan="8" class="empty">No matching invoices</td></tr>'

  el('poRows').innerHTML = orders.map(([po, vendor, item, qty, price, tax]) => {
    const budget = qty * price * (100 + tax)
    const used = runs.filter(r => r.fields.po === po && r.decision === 'Approved')
      .reduce((sum, r) => sum + (r.fields.total || 0), 0)
    return `<tr>
      <td><strong>${escapeText(po)}</strong></td>
      <td>${escapeText(vendor)}</td>
      <td>${escapeText(item)}</td>
      <td>${qty}</td>
      <td>${tax}%</td>
      <td class="amount-cell">${money(budget)}</td>
      <td class="amount-cell">${money(budget - used)}</td>
    </tr>`
  }).join('')

  const vendorMap = Object.keys(vendors).length ? vendors : {
    'Apex Systems': true, 'Northline Office': true, 'Cascade Labs': true, 'Meridian Goods': false
  }
  el('vendorRows').innerHTML = Object.entries(vendorMap).map(([name, ok]) => `
    <tr>
      <td><strong>${escapeText(name)}</strong></td>
      <td><span class="badge ${ok ? 'Approved' : 'Rejected'}">${ok ? 'Approved' : 'Unapproved'}</span></td>
    </tr>
  `).join('')

  el('sampleCards').innerHTML = samples.map((label, i) => {
    const meta = SAMPLE_META[i] || { vendor: label, subtitle: 'Sample PDF', meta: 'Click to run', tone: 'blue' }
    return `<button type="button" class="sample-card" data-sample="${i}">
      <span class="sample-icon ${meta.tone}" aria-hidden="true">${DOC_ICON}</span>
      <span class="sample-info">
        <span class="sample-vendor">${escapeText(meta.vendor)}</span>
        <span class="sample-title">${escapeText(label)}</span>
        <span class="sample-meta">${escapeText(meta.meta)}</span>
      </span>
    </button>`
  }).join('')
}

async function load() {
  const response = await fetch('/history')
  if (!response.ok) throw Error('Could not load history')
  const data = await response.json()
  runs = data.runs || []
  orders = data.orders || []
  samples = data.samples || []
  vendors = data.vendors || {}
  if (el('sample').options.length === 1) {
    samples.forEach((name, i) => el('sample').add(new Option(name, i)))
  }
  render()
}

function buildComparisonSection(r) {
  const f = r.fields
  const order = orders.find(o => o[0] === f.po && o[1] === f.vendor)
  if (!order) {
    const rows = r.checks.map(c => `
      <tr>
        <td>${escapeText(c.name)}</td>
        <td colspan="2">${escapeText(c.detail)}</td>
        <td><span class="result-pill ${c.passed ? 'ok' : 'err'}">${c.passed ? 'Passed' : 'Flagged'}</span></td>
      </tr>
    `).join('')
    return `
      <h3 class="compare-title">Verification checks</h3>
      <div class="scroll compare-table-wrap">
        <table class="compare-table">
          <thead><tr><th>Check</th><th colspan="2">Details</th><th>Result</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`
  }

  const [po, , item, units, price, rate] = order
  const unitCents = price * 100
  const poGross = units * price * (100 + rate)
  const priorApproved = runs.filter(x => x.id < r.id && x.fields.po === po && x.decision === 'Approved')
  const usedBefore = priorApproved.reduce((sum, x) => sum + (x.fields.total || 0), 0)
  const availBefore = poGross - usedBefore
  const unitsUsedBefore = Math.round(usedBefore / (price * (100 + rate)))
  const unitsLeftBefore = Math.max(0, units - unitsUsedBefore)

  const lineCheck = r.checks.find(c => c.name === 'Line item')
  const qtyMatch = lineCheck?.detail?.match(/^(\d+)\s*×/)
  const invQty = qtyMatch ? Number(qtyMatch[1]) : (f.subtotal && unitCents ? Math.round(f.subtotal / unitCents) : null)
  const invUnitCents = (invQty && f.subtotal != null) ? Math.round(f.subtotal / invQty) : null

  const priceOk = invUnitCents === unitCents
  const qtyExcess = invQty != null ? invQty - unitsLeftBefore : 0
  const qtyOk = invQty != null && invQty > 0 && qtyExcess <= 0
  const totalExcess = f.total != null ? f.total - availBefore : 0
  const totalOk = f.total != null && totalExcess <= 0

  const rows = [
    {
      label: `${item} · Unit price`,
      inv: money(invUnitCents),
      po: money(unitCents),
      ok: priceOk,
      pill: priceOk ? 'Matched' : 'Mismatch'
    },
    {
      label: `Quantity · ${item}`,
      inv: invQty != null ? String(invQty) : '—',
      po: `${unitsLeftBefore} left`,
      ok: qtyOk,
      pill: qtyOk ? 'Matched' : (qtyExcess > 0 ? `Excess ${qtyExcess}` : 'Check qty')
    },
    {
      label: 'Invoice total',
      inv: money(f.total),
      po: `${money(availBefore)} available`,
      ok: totalOk,
      pill: totalOk ? 'Within balance' : `Excess ${money(totalExcess)}`
    }
  ]

  const extraFlags = r.checks.filter(c => !c.passed && !['PO balance', 'Line item'].includes(c.name))
  extraFlags.forEach(c => {
    rows.push({
      label: c.name,
      inv: c.detail,
      po: 'Policy rule',
      ok: false,
      pill: 'Flagged'
    })
  })

  const taxDesc = rate > 0
    ? `Tax ${rate}% · Net ${money(f.subtotal)} · Tax ${money(f.tax)}`
    : `Separate tax · Net ${money(f.subtotal)} · Tax ${money(f.tax)} at 0%`

  return `
    <h3 class="compare-title">Invoice vs purchase order</h3>
    <div class="scroll compare-table-wrap">
      <table class="compare-table">
        <thead>
          <tr><th>Check</th><th>Invoice</th><th>PO before run</th><th>Result</th></tr>
        </thead>
        <tbody>
          ${rows.map(row => `<tr>
            <td>${escapeText(row.label)}</td>
            <td>${escapeText(row.inv)}</td>
            <td>${escapeText(row.po)}</td>
            <td><span class="result-pill ${row.ok ? 'ok' : 'err'}">${escapeText(row.pill)}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="compare-foot">
      <div>PO gross ${money(poGross)} · Used ${money(usedBefore)} · Available ${money(availBefore)}</div>
      <div>${escapeText(taxDesc)}</div>
    </div>`
}

function showResult(r) {
  const f = r.fields
  const flagged = r.checks.filter(c => !c.passed).length
  const totalStages = r.checks.length + 2
  const subtitle = r.decision === 'Approved'
    ? 'All verification checks passed and PO balance has been updated.'
    : r.decision === 'Rejected'
      ? 'This invoice matches a previously approved run and was blocked.'
      : 'Check the source PDF and resolve the flagged items.'

  el('heading').textContent = `Run #${r.id} · ${f.number || 'Invoice'}`

  const fields = [
    ['Vendor', f.vendor],
    ['Purchase order', f.po],
    ['Invoice date', f.date],
    ['Currency', f.currency],
    ['Subtotal', money(f.subtotal)],
    ['Tax', money(f.tax)],
    ['Total', money(f.total)],
    ['Extraction', `${r.method} · ${r.elapsed}s`]
  ]

  el('report').innerHTML = `
    <div class="timeline-bar">
      <button type="button" class="timeline-toggle" id="toggleTimeline" aria-expanded="false">
        <span class="timeline-title">Execution timeline · ${totalStages} stages</span>
        <span class="timeline-meta">${flagged} flagged · 0 skipped</span>
      </button>
      <button type="button" class="replay-btn" id="replayBtn" data-id="${r.id}">Replay run</button>
    </div>
    <div id="timelineDrawer" class="timeline-drawer" hidden>
      ${r.checks.map(c => `<div class="check-row">
        <span class="check-icon ${c.passed ? 'pass' : 'fail'}">${c.passed ? '✓' : '!'}</span>
        <div><strong>${escapeText(c.name)}</strong><p>${escapeText(c.detail)}</p></div>
      </div>`).join('')}
    </div>
    <div class="outcome-banner ${r.decision}">
      ${badge(r.decision)}
      <div class="outcome-copy">
        <strong>${escapeText(r.reason)}</strong>
        <p>${subtitle}</p>
      </div>
    </div>
    <div class="detail-grid">
      <div class="pdf-box">
        <iframe class="pdf-frame" src="/pdf/${r.id}#toolbar=0&navpanes=0" title="Source invoice PDF"></iframe>
        <div class="pdf-actions">
          <a href="/pdf/${r.id}" target="_blank" rel="noopener">Open full PDF ↗</a>
        </div>
      </div>
      <div>
        <dl class="meta-grid">
          ${fields.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeText(v || '—')}</dd></div>`).join('')}
        </dl>
        ${buildComparisonSection(r)}
      </div>
    </div>`

  el('toggleTimeline').onclick = () => {
    const drawer = el('timelineDrawer')
    const expanded = !drawer.hidden
    drawer.hidden = expanded
    el('toggleTimeline').setAttribute('aria-expanded', String(!expanded))
  }

  el('replayBtn').onclick = async () => {
    if (busy) return
    const resp = await fetch(`/pdf/${r.id}`)
    if (!resp.ok) return
    const blob = await resp.blob()
    await processPdf(blob, r.name || `${f.number || 'Invoice'}.pdf`)
  }

  if (!el('detail').open) el('detail').showModal()
}

async function processPdf(pdfBlob, name) {
  if (busy) return
  busy = true
  if (el('upload').open) el('upload').close()
  el('heading').textContent = 'Processing invoice'
  el('report').innerHTML = '<div class="live-status"><p class="live-note">Reading document…</p></div>'
  if (!el('detail').open) el('detail').showModal()
  el('detail').oncancel = e => e.preventDefault()
  el('detail').querySelector('.close').disabled = true

  try {
    const response = await fetch('/process', {
      method: 'POST',
      headers: { 'X-Invoice': '1', 'X-Name': encodeURIComponent(name) },
      body: pdfBlob
    })
    if (!response.ok) throw Error((await response.json()).error)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = '', result, steps = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += value
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line)
        if (event.error) throw Error(event.error)
        if (event.result) { result = event.result; break }
        steps.push(`<div class="check-row"><span class="check-icon pass">✓</span><div><strong>${escapeText(event.stage)}</strong><p>${escapeText(event.detail)}</p></div></div>`)
        el('report').innerHTML = `<div class="timeline-drawer">${steps.join('')}</div><p class="live-note">Processing…</p>`
      }
    }
    if (!result) throw Error('Connection interrupted. Refresh to check history.')
    el('filter').selectedIndex = 0
    el('search').value = ''
    runs.unshift(result)
    render()
    showResult(result)
    await load()
  } catch (error) {
    el('heading').textContent = 'Processing interrupted'
    el('report').textContent = error.message
  } finally {
    busy = false
    el('detail').oncancel = null
    el('detail').querySelector('.close').disabled = false
  }
}

el('filter').onchange = el('search').oninput = render
el('metrics').onclick = e => {
  const button = e.target.closest('[data-filter]')
  if (button) { el('filter').value = button.dataset.filter; render() }
}

el('orders').onclick = () => {
  setActiveNav('orders')
  el('poList').showModal()
}
el('rules').onclick = () => {
  setActiveNav('rules')
  el('rulesModal').showModal()
}
el('invoices').onclick = () => {
  setActiveNav('invoices')
  el('filter').selectedIndex = 0
  el('search').value = ''
  render()
}

el('poList').addEventListener('close', () => setActiveNav('invoices'))
el('rulesModal').addEventListener('close', () => setActiveNav('invoices'))

document.querySelectorAll('.close').forEach(button => {
  button.onclick = () => button.closest('dialog').close()
})

el('workspaceBtn').onclick = e => {
  e.stopPropagation()
  const menu = el('workspaceMenu')
  const open = menu.hidden
  menu.hidden = !open
  el('workspaceBtn').setAttribute('aria-expanded', String(open))
}
document.addEventListener('click', () => {
  el('workspaceMenu').hidden = true
  el('workspaceBtn').setAttribute('aria-expanded', 'false')
})
el('refreshBtn').onclick = () => {
  load().catch(err => el('error').textContent = err.message)
}

el('history').onclick = e => {
  const row = e.target.closest('[data-id]')
  if (row) {
    const run = runs.find(r => r.id === Number(row.dataset.id))
    if (run) showResult(run)
  }
}

el('sampleCards').onclick = async e => {
  const card = e.target.closest('[data-sample]')
  if (!card || busy) return
  const idx = card.dataset.sample
  const name = (samples[idx] || `Sample-${idx}`) + '.pdf'
  try {
    const resp = await fetch('/sample/' + idx)
    if (!resp.ok) throw Error('Could not load sample PDF')
    const blob = await resp.blob()
    await processPdf(blob, name)
  } catch (err) {
    el('error').textContent = err.message
  }
}

function choose(file) {
  selectedFile = file
  if (file) el('sample').value = ''
  el('fileName').textContent = file?.name || 'Drop a PDF here or browse'
  el('start').disabled = !file && !el('sample').value
  const meta = SAMPLE_META[el('sample').value]
  el('hint').textContent = meta ? `${meta.vendor} · ${meta.meta}` : ''
}
el('file').onchange = e => choose(e.target.files[0])
el('sample').onchange = () => { el('file').value = ''; choose() }
el('drop').ondragover = e => e.preventDefault()
el('drop').ondrop = e => { e.preventDefault(); choose(e.dataTransfer.files[0]) }
el('new').onclick = () => {
  el('file').value = ''
  el('sample').value = ''
  choose()
  el('upload').showModal()
}
el('start').onclick = async () => {
  if (busy) return
  const pdf = selectedFile || await (await fetch('/sample/' + el('sample').value)).blob()
  const name = selectedFile?.name || el('sample').selectedOptions[0].text + '.pdf'
  await processPdf(pdf, name)
}

load().catch(error => el('error').textContent = error.message)
