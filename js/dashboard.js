// ============================================================
//  Admin Online — Dashboard Logic
// ============================================================
if (!Auth.requireAuth()) throw new Error('no auth');

const TYPE_LABELS = { sale: 'ออเดอร์ขาย', exchange: 'เปลี่ยนสินค้า', cancel: 'ยกเลิก', tax: 'ออกใบกำกับ', dealer: 'เบิกสินค้า' };
const TYPE_BADGE  = { sale: 'success', exchange: 'info', cancel: 'danger', tax: 'primary', dealer: 'warning' };
const DEFAULT_META = {
  stores: ['FO', 'FA', 'FF', 'GB', 'CM'],
  channels: ['Facebook', 'Line', 'Shopee', 'Lazada', 'TikTok', 'Walk-in', 'Website', 'อื่นๆ'],
  types: [
    { key: 'tax', label: 'ออกใบกำกับภาษี' }, { key: 'sale', label: 'ออเดอร์ขาย' },
    { key: 'exchange', label: 'เปลี่ยนสินค้า' }, { key: 'cancel', label: 'ยกเลิก' },
    { key: 'dealer', label: 'เบิกสินค้า' }
  ]
};
let META = DEFAULT_META;
let ALL = [];              // โน๊ตทั้งหมดที่โหลดมา
let byDeadline = false;    // โหมดเรียงตาม deadline
let dashPage = 0;          // หน้าปัจจุบัน
const DASH_PER = 50;       // 50 บรรทัด/หน้า
function rerender0() { dashPage = 0; render(); }   // กรอง/ค้นหา → กลับหน้าแรก

document.addEventListener('DOMContentLoaded', init);

async function init() {
  if (!document.getElementById('f-type')) return;   // ไม่ใช่หน้ารายการโน๊ต → ไม่รัน
  if (!Auth.requirePage('dashboard.html')) return;   // ไม่มีสิทธิ์ดู → เด้งออก
  const u = Auth.getUser();
  document.getElementById('user-box').innerHTML =
    `<b>${escapeHtml(u.name)}</b> ${Auth.getRoleBadge(u.role)}`;

  const meta = await API.getMeta();
  if (meta.success && meta.data) META = meta.data;
  const ORDER = ['tax', 'sale', 'exchange', 'cancel', 'dealer'];   // ประเภทใหม่ต้องเพิ่มที่นี่ด้วย ไม่งั้นถูกดันไปหน้าสุด (indexOf = -1)
  META.types = (META.types || []).slice().sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  META.stores = (META.stores || []).filter(s => s !== 'อื่นๆ');   // ไม่ให้เลือกร้าน "อื่นๆ"
  addOptions('f-type', META.types.map(t => ({ v: t.key, l: t.label })));
  addOptions('f-store', META.stores.map(s => ({ v: s, l: s })));
  addOptions('f-channel', META.channels.map(c => ({ v: c, l: c })));

  const fpOpts = {
    dateFormat: 'Y-m-d', altInput: true, altFormat: 'd/m/Y',
    locale: (window.flatpickr && flatpickr.l10ns && flatpickr.l10ns.th) ? 'th' : 'default', allowInput: true
  };
  flatpickr('#f-from', fpOpts);
  flatpickr('#f-to', fpOpts);

  // ช่วงเวลา → โหลดใหม่จากเซิร์ฟเวอร์ (เปลี่ยนปริมาณข้อมูลที่ดึงมา)
  document.getElementById('f-period').addEventListener('change', load);
  // ทุกตัวกรอง → กรองสดทันที (client-side) + กลับไปหน้าแรก
  ['f-type', 'f-store', 'f-channel'].forEach(id =>
    document.getElementById(id).addEventListener('change', rerender0));
  document.getElementById('f-q').addEventListener('input', rerender0);
  document.getElementById('f-from').addEventListener('change', rerender0);
  document.getElementById('f-to').addEventListener('change', rerender0);
  document.getElementById('btn-deadline').title =
    'แสดงเฉพาะงานใบกำกับภาษีที่มีกำหนดวัน · ออเดอร์ขายที่ขอใบกำกับและยังไม่ออกเอกสารจะอยู่บนสุด · เกินกำหนด 30 วันขึ้นไปจะอยู่ล่างสุด';
  document.getElementById('btn-deadline').addEventListener('click', () => {
    byDeadline = !byDeadline;
    document.getElementById('btn-deadline').classList.toggle('btn-success', byDeadline);
    document.getElementById('btn-deadline').classList.toggle('btn-secondary', !byDeadline);
    rerender0();
  });
  document.getElementById('btn-clear').addEventListener('click', clearFilters);

  load();
}

function addOptions(id, arr) {
  const sel = document.getElementById(id);
  arr.forEach(o => sel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(o.v)}">${escapeHtml(o.l)}</option>`));
}

function clearFilters() {
  ['f-type', 'f-store', 'f-channel'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-q').value = '';
  [document.querySelector('#f-from')._flatpickr, document.querySelector('#f-to')._flatpickr].forEach(fp => fp && fp.clear());
  byDeadline = false;
  document.getElementById('btn-deadline').classList.remove('btn-success');
  document.getElementById('btn-deadline').classList.add('btn-secondary');
  rerender0();
}

async function load() {
  const tbody = document.getElementById('rows');
  tbody.innerHTML = row8('กำลังโหลด...');
  const p = (document.getElementById('f-period') || {}).value;   // ช่วงเวลาโหลด (เดือน)
  const res = await API.listNotes({ date_from: periodDateFrom(p), limit: periodLimit(p) });
  if (!res.success) { tbody.innerHTML = row8('โหลดข้อมูลไม่ได้: ' + res.message); return; }
  ALL = res.data || [];
  dashPage = 0;
  render();
}

function render() {
  const tbody = document.getElementById('rows');
  const type = document.getElementById('f-type').value;
  const store = document.getElementById('f-store').value;
  const channel = document.getElementById('f-channel').value;
  const from = document.getElementById('f-from').value;   // Y-m-d
  const to = document.getElementById('f-to').value;
  const q = document.getElementById('f-q').value.trim().toLowerCase();

  let rows = ALL.filter(n => {
    // ออกใบกำกับแล้ว = จบงาน → ไม่ต้องค้างอยู่หน้านี้ (ไปดูที่หน้า "ใบกำกับที่ออกแล้ว" แทน)
    // ⚠️ ต้องซ่อนฝั่งหน้าเว็บเท่านั้น ห้ามย้ายไปซ่อนที่ GAS — listNotes ตัวเดียวกันนี้เลี้ยง
    //    "รายงานขาย" และ "รายการล่าสุด (หน้าสร้างโน๊ต)" ด้วย ถ้าซ่อนที่ GAS ยอดขาย/ปุ่มแก้ไข-ลบ จะหายไปด้วย
    //    (GAS ซ่อนให้แล้วเฉพาะ type 'tax' — ออเดอร์ขายที่ขอใบกำกับต้องมาซ่อนตรงนี้)
    if (isIssuedNote(n) && isTaxWork(n)) return false;
    if (type && n.type !== type) return false;
    if (store && n.store !== store) return false;
    if (channel && n.channel !== channel) return false;
    if (from && String(n.date_noted || '') < from) return false;
    if (to && String(n.date_noted || '') > to) return false;
    if (q) {
      const hay = [n.order_no, n.remark, n.customer, n.store, n.channel].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (byDeadline) {
    // เรียงตาม deadline แบ่งเป็น 3 กลุ่ม (ในแต่ละกลุ่มเรียงวันเก่า→ใหม่ เหมือนเดิม)
    //   0 = ออเดอร์ขายที่ขอใบกำกับและ "ยังไม่ออกเอกสาร" → บนสุด (เสี่ยงหลุดเพราะหน้าตาเหมือนออเดอร์ขายธรรมดา)
    //   1 = ที่เหลือ
    //   2 = เกินกำหนดตั้งแต่ 30 วันขึ้นไป → ล่างสุด (ของเก่ามาก ไม่ให้บังของที่ต้องรีบ) — กฎนี้ชนะกลุ่ม 0
    const STALE_DAYS = 30;
    // โหมดนี้ไว้จับ "งานใบกำกับภาษี" เท่านั้น — ใบเบิกสินค้าใช้ deadline เป็น "กำหนดส่งของ" คนละเรื่อง จึงไม่เอามาปน
    const bucket = n => {
      const d = daysUntil(effectiveDeadline(n));
      if (d !== null && d <= -STALE_DAYS) return 2;
      if (n.type === 'sale' && n.has_tax && !isIssuedNote(n)) return 0;   // (ออกแล้วถูกกรองทิ้งไปก่อนหน้านี้แล้ว — กันพลาดไว้)
      return 1;
    };
    rows = rows.filter(n => isTaxWork(n) && effectiveDeadline(n))
      .sort((a, b) => bucket(a) - bucket(b)
        || String(effectiveDeadline(a)).localeCompare(String(effectiveDeadline(b))));
  }

  const pager = document.getElementById('dash-pager');
  if (!rows.length) {
    tbody.innerHTML = row8(byDeadline ? 'ไม่มีงานใบกำกับภาษีที่มีกำหนดวัน' : 'ไม่พบรายการ');
    if (pager) pager.innerHTML = '';
    return;
  }

  // แบ่งหน้า 50 บรรทัด
  const total = rows.length;
  const pages = Math.ceil(total / DASH_PER);
  if (dashPage >= pages) dashPage = pages - 1;
  if (dashPage < 0) dashPage = 0;
  const start = dashPage * DASH_PER;
  const pageRows = rows.slice(start, start + DASH_PER);

  tbody.innerHTML = pageRows.map(n => {
    const dl = deadlineTag(effectiveDeadline(n));
    const cust = n.customer ? `<div style="font-size:11px;color:var(--text-muted)">${escapeHtml(n.customer)}</div>` : '';
    return `
    <tr>
      <td>${fmtDate(n.date_noted)}</td>
      <td><span class="badge badge-${TYPE_BADGE[n.type] || 'muted'}">${TYPE_LABELS[n.type] || n.type}</span>${n.type === 'sale' && n.has_tax ? `<div style="margin-top:4px"><span class="badge ${(n.issued === true || n.issued === 'TRUE' || n.issued === 'true') ? 'badge-primary' : 'badge-warning'}">🧾 ${(n.issued === true || n.issued === 'TRUE' || n.issued === 'true') ? 'ออกใบกำกับแล้ว' : 'ขอใบกำกับ'}</span></div>` : ''}</td>
      <td>${escapeHtml(n.store)}</td>
      <td>${escapeHtml(n.channel)}</td>
      <td>${escapeHtml(n.order_no || '-')}${cust}${dl}</td>
      <td style="text-align:right">${n.type === 'sale' ? fmtMoney(n.grand_total) : '-'}</td>
      <td>${escapeHtml(n.created_by_name || '-')}<div style="font-size:11px;color:var(--text-muted)">${fmtDateTime(n.created_at)}</div></td>
      <td><button class="btn btn-secondary btn-sm" data-view="${n.id}">ดู</button></td>
    </tr>`; }).join('');

  document.querySelectorAll('[data-view]').forEach(b =>
    b.addEventListener('click', () => viewNote(b.dataset.view)));

  if (pager) {
    pager.innerHTML = pages > 1 ? `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <span style="font-size:13px;color:var(--text-secondary)">ทั้งหมด ${total} รายการ · แสดง ${start + 1}-${start + pageRows.length}</span>
        <span style="display:flex;align-items:center;gap:8px">
          <button class="btn btn-secondary btn-sm" id="dp-prev" ${dashPage === 0 ? 'disabled' : ''}>← ก่อนหน้า</button>
          <span style="font-size:13px">หน้า ${dashPage + 1}/${pages}</span>
          <button class="btn btn-secondary btn-sm" id="dp-next" ${dashPage >= pages - 1 ? 'disabled' : ''}>ถัดไป →</button>
        </span>
      </div>` : `<span style="font-size:13px;color:var(--text-secondary)">ทั้งหมด ${total} รายการ</span>`;
    const prev = document.getElementById('dp-prev'), next = document.getElementById('dp-next');
    if (prev) prev.onclick = () => { dashPage--; render(); window.scrollTo(0, 0); };
    if (next) next.onclick = () => { dashPage++; render(); window.scrollTo(0, 0); };
  }
}

// จำนวนวันจากวันนี้ถึง deadline (บวก=อีกกี่วัน, ลบ=เกินมาแล้วกี่วัน)
function daysUntil(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const target = new Date(+m[1], +m[2] - 1, +m[3]);
  const n = new Date();
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  return Math.round((target - today) / 86400000);
}

// วันกำหนดใช้เอกสาร "ที่ใช้จริง"
// ออเดอร์ขายที่ขอใบกำกับไม่มีช่องให้แอดมินกรอก → ถ้ายังไม่มีวัน ให้นับ วันที่โน๊ต + 7 วัน ให้เอง
// (โน๊ตใหม่ฝั่ง GAS เขียนวันลงชีตให้แล้ว · ตัวนี้ครอบใบเก่าที่ยังว่าง โดยไม่ต้องแก้ข้อมูลย้อนหลัง)
const SALE_TAX_DEADLINE_DAYS = 7;
function effectiveDeadline(n) {
  if (n.deadline) return n.deadline;
  if (n.type !== 'sale' || !n.has_tax) return '';
  const m = String(n.date_noted || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3] + SALE_TAX_DEADLINE_DAYS);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// "งานใบกำกับภาษี" = ใบกำกับ (type tax) หรือ ออเดอร์ขายที่แนบข้อมูลใบกำกับ
// เช็คด้วย has_tax ไม่ใช่ชื่อประเภท → วันหลังประเภทอื่นเปิดให้ขอใบกำกับได้ จะวิ่งเข้ามาเองโดยไม่ต้องแก้โค้ด
const isTaxWork   = n => (n.type === 'tax') || !!n.has_tax;
const isIssuedNote = n => (n.issued === true || n.issued === 'TRUE' || n.issued === 'true');

// ป้าย deadline (แดงถ้าเกินกำหนด)
function deadlineTag(ymd) {
  if (!ymd) return '';
  const d = daysUntil(ymd);
  if (d === null) return '';
  if (d < 0) return `<div style="font-size:11px;color:var(--danger);font-weight:700">⚠️ เกินกำหนด ${-d} วัน · ใช้ ${fmtDate(ymd)}</div>`;
  if (d === 0) return `<div style="font-size:11px;color:var(--danger);font-weight:700">⚠️ ครบกำหนดวันนี้ · ${fmtDate(ymd)}</div>`;
  return `<div style="font-size:11px;color:var(--warning)">🗓️ ใช้ ${fmtDate(ymd)} (อีก ${d} วัน)</div>`;
}

function row8(msg) {
  return `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:30px">${escapeHtml(msg)}</td></tr>`;
}

// ====== Detail modal ======
async function viewNote(id) {
  const res = await API.getNote(id);
  if (!res.success) return toast(res.message || 'โหลดไม่ได้', 'error');
  const { note } = res.data;
  const body = noteBodyHtml(res.data);

  const isIssued = (note.issued === true || note.issued === 'TRUE' || note.issued === 'true');
  // ออกเอกสารได้: ใบกำกับ (tax) หรือ ออเดอร์ขายที่มีข้อมูลใบกำกับ
  const hasTaxInfo = (note.type === 'tax') || (note.type === 'sale' && res.data.tax);
  // admin + บัญชี จัดการเอกสารได้ตลอด (ออก/แก้ไฟล์แม้ออกแล้ว)
  const canManageDocs = hasTaxInfo && Auth.can('issue');

  document.getElementById('modal-root').innerHTML = `
    <div class="modal-backdrop" id="mb">
      <div class="modal-card" id="print-area">
        <div class="print-only" style="text-align:center;margin-bottom:14px">
          <div style="font-size:20px;font-weight:700;color:#000">Admin Online — Folio</div>
          <div style="font-size:13px;color:#555">รายละเอียดโน๊ต · ${TYPE_LABELS[note.type] || note.type}</div>
          <div style="font-size:12px;color:#777;margin-top:2px">พิมพ์เมื่อ ${nowStamp()} น.</div>
        </div>
        <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
          <h3 style="color:var(--primary)">รายละเอียดโน๊ต</h3>
          <div style="display:flex;gap:8px">
            ${canManageDocs ? `<button class="btn btn-success btn-sm" id="m-issue">📄 ${isIssued ? 'แก้ไขเอกสาร' : 'จัดการออกเอกสาร'}</button>` : ''}
            <button class="btn btn-primary btn-sm" id="m-print">🖨️ พิมพ์/PDF</button>
            <button class="btn btn-secondary btn-sm" id="m-close">✕ ปิด</button>
          </div>
        </div>
        ${body}
        <div style="margin-top:18px;font-size:12px;color:var(--text-muted)">บันทึกโดย ${escapeHtml(note.created_by_name || '-')} · ${fmtDateTime(note.created_at)}</div>
        ${note.updated_at ? `<div style="font-size:12px;color:var(--warning)">✏️ แก้ไขล่าสุด ${fmtDateTime(note.updated_at)}</div>` : ''}
      </div>
    </div>`;
  document.getElementById('m-close').addEventListener('click', closeModal);
  document.getElementById('m-print').addEventListener('click', () => window.print());
  document.getElementById('mb').addEventListener('click', e => { if (e.target.id === 'mb') closeModal(); });
  if (canManageDocs) document.getElementById('m-issue').addEventListener('click', () => issueModal(res.data));
}

// สร้าง HTML เนื้อหารายละเอียดโน๊ต (ใช้ซ้ำทั้งหน้าดู / ออกเอกสาร / รายงานที่ออกแล้ว)
function noteBodyHtml(data) {
  const { note, sale_items, exchange_from, exchange_to, tax, dealer_items } = data;

  // รูปแนบ: ถ้าไฟล์เดียว → พิมพ์ไว้มุมขวาบนคู่กับข้อมูล (print เท่านั้น) · หลายไฟล์ = อยู่ล่างเหมือนเดิม
  const imgsArr = (note.images || '').split(',').filter(Boolean);
  const proofTop = imgsArr.length === 1
    ? `<img class="print-proof" src="${imgsArr[0].replace('sz=w1000', 'sz=w1200')}" alt="หลักฐาน">`
    : '';

  let body = `
    <div class="detail-head"><div class="detail-grid">
      <div class="k">ประเภท</div><div><span class="badge badge-${TYPE_BADGE[note.type]}">${TYPE_LABELS[note.type]}</span></div>
      <div class="k">วันที่โน๊ต</div><div>${fmtDate(note.date_noted)}</div>
      ${note.type === 'dealer' ? '' : `<div class="k">ร้านค้า</div><div>${escapeHtml(note.store)}</div>
      <div class="k">ช่องทางขาย</div><div>${escapeHtml(note.channel)}</div>`}
      <div class="k">${note.type === 'dealer' ? 'เลขที่ใบเบิก' : 'เลขคำสั่งซื้อ'}</div><div>${escapeHtml(note.order_no || '-')}</div>
      <div class="k">วันที่สั่งซื้อ</div><div>${fmtDate(note.purchase_date)}</div>
      ${(note.is_reserved === true || note.is_reserved === 'TRUE' || note.is_reserved === 'true')
        ? `<div class="k">📦 โอนจอง</div><div style="font-weight:700;color:var(--warning)">จัดส่ง ${note.delivery_date ? fmtDate(note.delivery_date) : '-'}</div>` : ''}
      ${note.type === 'dealer' ? `<div class="k">กำหนดส่งของ</div><div style="font-weight:700">${fmtDate(note.deadline)}</div>` : ''}
      ${(() => {
        const edl = effectiveDeadline(note);
        if (note.type === 'dealer') return '';
        if (note.type !== 'tax' && !edl) return '';
        const extra = edl ? (daysUntil(edl) < 0 ? ' · เกินกำหนด ' + (-daysUntil(edl)) + ' วัน'
          : (daysUntil(edl) === 0 ? ' · ครบกำหนดวันนี้' : ' · อีก ' + daysUntil(edl) + ' วัน')) : '';
        return `<div class="k">🗓️ ลูกค้าต้องใช้เอกสาร</div><div style="color:var(--danger);font-weight:700">${edl ? fmtDate(edl) + extra : '-'}</div>`;
      })()}
    </div>${proofTop}</div><hr style="border-color:var(--border);margin:16px 0">`;

  if (note.type === 'dealer') {
    const items = dealer_items || [];
    const totalQty = items.reduce((s, i) => s + (+i.qty || 0), 0);
    const totalMoney = items.reduce((s, i) => s + (+i.line_total || 0), 0);
    body += `<div class="detail-grid" style="margin-bottom:12px">
      <div class="k">Sale</div><div><b>${escapeHtml(note.sale_person || '-')}</b></div>
      <div class="k">Customer</div><div><b>${escapeHtml(note.cust_name || '-')}</b></div>
      ${note.cust_address ? `<div class="k">ที่อยู่</div><div class="remark-text">${escapeHtml(note.cust_address)}</div>` : ''}
      ${note.cust_phone ? `<div class="k">Tel.</div><div>${escapeHtml(note.cust_phone)}</div>` : ''}
      ${note.ship_by ? `<div class="k">จัดส่งโดย</div><div>${escapeHtml(note.ship_by)}</div>` : ''}
    </div>`;
    body += `<table style="margin-bottom:12px"><thead><tr>
        <th style="width:60px">ลำดับ</th><th>รหัส</th><th>ชื่อสินค้า</th><th>สี</th>
        <th style="text-align:right">จำนวน</th><th style="text-align:right">ราคา/ชิ้น</th><th style="text-align:right">รวมเงิน</th>
      </tr></thead><tbody>` +
      items.map((i, n) => `<tr>
        <td>${n + 1}</td>
        <td>${escapeHtml(i.code)}</td>
        <td>${escapeHtml(i.name)}</td>
        <td>${escapeHtml(i.color)}</td>
        <td style="text-align:right">${i.qty}</td>
        <td style="text-align:right">${fmtMoney(i.price)}</td>
        <td style="text-align:right">${fmtMoney(i.line_total)}</td></tr>`).join('') +
      `</tbody><tfoot><tr>
        <td colspan="4" style="text-align:right;font-weight:700">รวม</td>
        <td style="text-align:right;font-weight:700">${totalQty.toLocaleString('en-US')}</td>
        <td></td>
        <td style="text-align:right;font-weight:700;color:var(--primary)">${fmtMoney(totalMoney)}</td>
      </tr></tfoot></table>`;
  }

  if (note.type === 'sale') {
    if (note.cust_name || note.cust_address || note.cust_phone) {
      body += `<div class="detail-grid" style="margin-bottom:12px">
        <div class="k">ลูกค้า</div><div><b>${escapeHtml(note.cust_name || '-')}</b></div>
        ${note.cust_address ? `<div class="k">ที่อยู่</div><div>${escapeHtml(note.cust_address)}</div>` : ''}
        ${note.cust_phone ? `<div class="k">เบอร์ติดต่อ</div><div>${escapeHtml(note.cust_phone)}</div>` : ''}
      </div>`;
    }
    body += `<table style="margin-bottom:12px"><thead><tr>
        <th>รหัส</th><th>สินค้า</th><th>สี</th><th style="text-align:right">จำนวน</th>
        <th style="text-align:right">ราคา</th><th style="text-align:right">ส่วนลด</th><th style="text-align:right">รวม</th>
      </tr></thead><tbody>` +
      sale_items.map(i => {
        const gift = (i.is_gift === true || i.is_gift === 'TRUE' || i.is_gift === 'true');
        return `<tr${gift ? ' style="background:rgba(31,164,99,0.06)"' : ''}>
        <td>${escapeHtml(i.code)}</td>
        <td>${escapeHtml(i.name)} ${gift ? '<span class="badge badge-success">🎁 ของแถม</span>' : ''}</td>
        <td>${escapeHtml(i.color)}</td>
        <td style="text-align:right">${i.qty}</td>
        <td style="text-align:right">${fmtMoney(i.price)}</td>
        <td style="text-align:right">${gift ? 'แถม' : fmtMoney(i.discount)}</td>
        <td style="text-align:right">${gift ? '🎁 แถม' : fmtMoney(i.line_total)}</td>
      </tr>`; }).join('') + `</tbody></table>`;
    const isGift = i => (i.is_gift === true || i.is_gift === 'TRUE' || i.is_gift === 'true');
    const gross = sale_items.reduce((s, i) => s + (+i.qty || 0) * (+i.price || 0), 0);
    const disc = sale_items.reduce((s, i) => s + (isGift(i) ? (+i.qty || 0) * (+i.price || 0) : (+i.discount || 0)), 0);
    const billDisc = +note.bill_discount || 0;   // ส่วนลดท้ายบิล (โน๊ตเก่าไม่มี = 0 → ไม่แสดงแถวนี้)
    body += `<div class="total-box">
        <div class="total-row"><span>รวมราคาสินค้า (ก่อนหักส่วนลด)</span><span>${fmtMoney(gross)}</span></div>
        <div class="total-row"><span>${billDisc > 0 ? 'รวมส่วนลดรายการ' : 'รวมส่วนลด'}</span><span style="color:var(--danger)">-${fmtMoney(disc)}</span></div>
        ${billDisc > 0 ? `<div class="total-row"><span>ส่วนลดอื่นๆ${(+note.bill_discount_pct || 0) > 0 ? ` (${+note.bill_discount_pct}%)` : ''}</span><span style="color:var(--danger)">-${fmtMoney(billDisc)}</span></div>` : ''}
        <div class="total-row"><span>รวมหลังหักส่วนลด</span><span>${fmtMoney(Math.max(0, gross - disc - billDisc))}</span></div>
        <div class="total-row"><span>ค่าจัดส่ง</span><span>${fmtMoney(note.shipping_fee)}</span></div>
        <div class="total-row grand"><span>ยอดที่ต้องชำระ</span><span>${fmtMoney(note.grand_total)}</span></div>
      </div>`;
  } else if (note.type === 'exchange') {
    body += `<div class="grid-2">
      <div><h4 style="margin-bottom:8px">🔴 เปลี่ยนจาก</h4>${exItems(exchange_from)}</div>
      <div><h4 style="margin-bottom:8px">🟢 เปลี่ยนเป็น</h4>${exItems(exchange_to)}</div>
    </div>`;
    if (note.exchange_fee && +note.exchange_fee > 0)
      body += `<div class="detail-grid" style="margin-top:12px"><div class="k">ค่าเปลี่ยน</div><div style="color:var(--primary);font-weight:700">${fmtMoney(note.exchange_fee)} บาท</div></div>`;
  } else if (note.type === 'cancel') {
    body += `<div class="detail-grid">
      <div class="k">สาเหตุ</div><div>${escapeHtml(note.cancel_reason || '-')}</div>
      <div class="k">สถานะการส่งคืน</div><div>${escapeHtml(note.cancel_status || '-')}</div>
      <div class="k">สถานะสินค้าที่คืน</div><div>${escapeHtml(note.cancel_item_status || '-')}</div>
      <div class="k">คลังที่รับเข้า</div><div>${escapeHtml(note.cancel_warehouse || '-')}</div>
    </div>`;
  } else if (note.type === 'tax' && tax) {
    body += taxDetailHtml(tax);
  }

  // ออเดอร์ขายที่พ่วงใบกำกับ → แสดงข้อมูลใบกำกับด้วย
  if (note.type === 'sale' && tax) {
    body += `<hr style="border-color:var(--border);margin:16px 0"><div class="k" style="color:var(--primary);font-weight:600;margin-bottom:8px">🧾 ข้อมูลใบกำกับภาษี</div>` + taxDetailHtml(tax);
  }

  if (note.remark) body += `<div class="note-remark" style="margin-top:14px"><div class="k" style="color:var(--text-muted);font-size:12px">หมายเหตุ</div><div class="remark-text" style="white-space:pre-wrap;line-height:1.55">${escapeHtml(note.remark)}</div></div>`;

  const imgs = imgsArr;
  if (imgs.length) {
    // ไฟล์เดียว → ตอนพิมพ์ซ่อนบล็อกล่าง (ไปโชว์มุมขวาบนแทน); หลายไฟล์ = โชว์ล่างปกติ
    body += `<div class="imgs-attach${imgs.length === 1 ? ' imgs-attach-single' : ''}" style="margin-top:14px"><div class="k" style="color:var(--text-muted);font-size:12px">รูปแนบ (ชี้เพื่อดูรูปใหญ่)</div><div class="img-previews">` +
      imgs.map(u => `<a href="${u.replace('sz=w1000', 'sz=w1200')}" target="_blank" class="img-zoom-wrap" title="ชี้ดูรูปใหญ่ / คลิกเปิดเต็ม"><img class="thumb" src="${u}"><img class="zoom" src="${u.replace('sz=w1000', 'sz=w1600')}"></a>`).join('') + `</div></div>`;
  }

  // เอกสารใบกำกับตัวจริง (ถ้าออกแล้ว)
  const inv = (note.invoice_files || '').split(',').filter(Boolean);
  if (inv.length) {
    body += `<div style="margin-top:14px"><div class="k" style="color:var(--success);font-size:12px;font-weight:600">📄 เอกสารใบกำกับตัวจริง</div><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">` +
      inv.map((u, i) => `<a class="btn btn-secondary btn-sm" href="${u}" target="_blank">⬇️ เอกสาร ${i + 1}</a>`).join('') + `</div></div>`;
  }
  if (note.issued_at) body += `<div style="margin-top:8px;font-size:12px;color:var(--success)">✅ ออกเอกสารแล้ว · ${fmtDateTime(note.issued_at)}</div>`;

  return body;
}

function taxDetailHtml(tax) {
  let h = `<div class="detail-grid">
      <div class="k">ประเภท</div><div>${tax.entity_type === 'company' ? 'นิติบุคคล' : 'บุคคลธรรมดา'}${tax.branch ? ' · ' + escapeHtml(tax.branch) : ''}</div>
      <div class="k">เลขผู้เสียภาษี</div><div>${escapeHtml(tax.tax_id)}</div>
      <div class="k">${tax.entity_type === 'company' ? 'ชื่อบริษัท' : 'ชื่อ-สกุล'}</div><div>${escapeHtml((tax.name || '') + ' ' + (tax.surname || ''))}</div>
      <div class="k">ที่อยู่</div><div>${escapeHtml(tax.address)}</div>
      <div class="k">โทร</div><div>${escapeHtml(tax.phone || '-')}</div>
      <div class="k">Email</div><div>${escapeHtml(tax.email || '-')}</div>`;
  if (tax.ship_address) {
    h += `<div class="k" style="grid-column:1/3;color:var(--primary);margin-top:8px">ที่อยู่จัดส่งใบกำกับ</div>
        <div class="k">ชื่อ-สกุล</div><div>${escapeHtml((tax.ship_name || '') + ' ' + (tax.ship_surname || ''))}</div>
        <div class="k">ที่อยู่</div><div>${escapeHtml(tax.ship_address)}</div>
        <div class="k">โทร</div><div>${escapeHtml(tax.ship_phone || '-')}</div>`;
  }
  return h + `</div>`;
}

function exItems(arr) {
  if (!arr || !arr.length) return '<div style="color:var(--text-muted)">-</div>';
  return arr.map(i => `<div class="item-card" style="margin-bottom:8px">
    <div><b>${escapeHtml(i.code)}</b></div>
    <div style="font-size:13px">${escapeHtml(i.name)}</div>
    <div style="font-size:13px;color:var(--text-secondary)">สี: ${escapeHtml(i.color || '-')}</div>
    ${i.remark ? `<div style="font-size:12px;color:var(--text-muted)">${escapeHtml(i.remark)}</div>` : ''}
  </div>`).join('');
}

// ====== ออกเอกสารใบกำกับ (ซ้าย=พรีวิว, ขวา=ฟอร์มออกเอกสาร) ======
function issueModal(data) {
  const note = data.note;
  const files = [];   // ไฟล์ใหม่ที่จะอัปโหลด
  const existing = (note.invoice_files || '').split(',').filter(Boolean);   // ไฟล์เดิมที่จะเก็บไว้
  const wasIssued = (note.issued === true || note.issued === 'TRUE' || note.issued === 'true');
  document.getElementById('modal-root').innerHTML = `
    <div class="modal-backdrop" id="mb2">
      <div class="modal-card" style="max-width:900px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
          <h3 style="color:var(--primary)">📄 จัดการเอกสารใบกำกับภาษี</h3>
          <button class="btn btn-secondary btn-sm" id="mi-close">✕ ปิด</button>
        </div>
        <div class="grid-2" style="gap:20px;align-items:start">
          <div>${noteBodyHtml(data)}</div>
          <div class="card" style="background:var(--bg-card2)">
            <div class="section-title">ออกเอกสาร</div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:16px;font-size:15px">
              <input type="checkbox" id="mi-issued"${wasIssued ? ' checked' : ''}> <span>ออกเอกสารแล้ว</span>
            </label>
            <div id="mi-existing" style="margin-bottom:14px"></div>
            <div class="form-group">
              <label class="form-label">แนบเอกสารตัวจริง (รูป / PDF — หลายไฟล์ได้)</label>
              <input type="file" id="mi-files" class="form-control" accept="image/*,application/pdf" multiple>
              <div id="mi-list" style="margin-top:10px"></div>
            </div>
            <button class="btn btn-primary" id="mi-save" style="width:100%">💾 บันทึก</button>
            ${wasIssued ? `<button class="btn btn-warning" id="mi-unissue" style="width:100%;margin-top:8px">↩️ ยกเลิกการออกเอกสาร (เอาเอกสารออกทั้งหมด)</button>` : ''}
            <div style="font-size:11px;color:var(--text-muted);margin-top:8px">* ไฟล์เก็บที่โฟลเดอร์ invoice · แนบผิดลบไฟล์เดิมแล้วแนบใหม่ได้<br>* "ยกเลิกการออกเอกสาร" = ปลดสถานะออกแล้ว + เอาเอกสารออก → กลับไปคิวรอออกเอกสาร (ตัวโน๊ตไม่ถูกลบ)</div>
          </div>
        </div>
      </div>
    </div>`;

  const renderExisting = () => {
    const el = document.getElementById('mi-existing');
    if (!existing.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<label class="form-label">เอกสารที่แนบไว้แล้ว</label>` + existing.map((u, i) =>
      `<div style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:5px">
        <a class="btn btn-secondary btn-sm" href="${u}" target="_blank">⬇️ เอกสาร ${i + 1}</a>
        <button class="btn btn-danger btn-sm" data-rme="${i}">🗑 ลบ</button></div>`).join('');
    el.querySelectorAll('[data-rme]').forEach(b => b.onclick = () => {
      if (!confirm('ลบไฟล์เอกสารนี้? (นำออกจากรายการ ต้องกดบันทึกเพื่อยืนยัน)')) return;
      existing.splice(+b.dataset.rme, 1); renderExisting();
    });
  };

  const renderList = () => {
    const el = document.getElementById('mi-list');
    el.innerHTML = files.map((f, i) => `<div style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:5px">
        <span>${f.pdf ? '📄' : '🖼️'} ${escapeHtml(f.name)}</span>
        <button class="btn btn-secondary btn-sm" data-rmf="${i}">ลบ</button></div>`).join('');
    el.querySelectorAll('[data-rmf]').forEach(b => b.onclick = () => { files.splice(+b.dataset.rmf, 1); renderList(); });
  };
  renderExisting();

  document.getElementById('mi-close').onclick = closeModal;
  document.getElementById('mb2').onclick = e => { if (e.target.id === 'mb2') closeModal(); };
  document.getElementById('mi-files').onchange = e => {
    Array.from(e.target.files || []).forEach(file => {
      const r = new FileReader();
      r.onload = () => { files.push({ name: file.name, dataUrl: r.result, pdf: file.type === 'application/pdf' }); renderList(); };
      r.readAsDataURL(file);
    });
    e.target.value = '';
  };
  document.getElementById('mi-save').onclick = async () => {
    const issued = document.getElementById('mi-issued').checked;
    if (!issued) return toast('กรุณาติ๊ก "ออกเอกสารแล้ว" ก่อนบันทึก', 'warning');
    if (!files.length && !existing.length) return toast('แนบเอกสารอย่างน้อย 1 ไฟล์', 'warning');
    const btn = document.getElementById('mi-save');
    btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...';
    const res = await API.issueInvoice({ id: note.id, issued, files, existing });
    if (res.success) { toast(res.message || 'สำเร็จ', 'success'); closeModal(); refreshCurrentList(); }
    else { toast(res.message || 'ไม่สำเร็จ', 'error'); btn.disabled = false; btn.textContent = '💾 บันทึก'; }
  };

  // ยกเลิกการออกเอกสาร — ปลดสถานะ issued + เอาเอกสารที่แนบออกทั้งหมด
  // (ไม่ลบโน๊ต ไม่ลบไฟล์ใน Drive — แค่ตัดการผูก) โน๊ตจะกลับไปคิวรอออกเอกสารให้แนบใหม่ได้
  const unBtn = document.getElementById('mi-unissue');
  if (unBtn) unBtn.onclick = async () => {
    if (!confirm('ยกเลิกการออกเอกสารรายการนี้?\n\n• เอาเอกสารที่แนบไว้ออกทั้งหมด\n• ปลดสถานะ "ออกเอกสารแล้ว"\n• โน๊ตจะกลับไปคิวรอออกเอกสาร (ไม่ถูกลบ)\n\nต้องแนบเอกสารใหม่แล้วกดออกเอกสารอีกครั้ง')) return;
    unBtn.disabled = true; unBtn.textContent = '⏳ กำลังยกเลิก...';
    const res = await API.issueInvoice({ id: note.id, issued: false, files: [], existing: [] });
    if (res.success) { toast('ยกเลิกการออกเอกสารแล้ว — แนบเอกสารใหม่ได้', 'success'); closeModal(); refreshCurrentList(); }
    else { toast(res.message || 'ไม่สำเร็จ', 'error'); unBtn.disabled = false; unBtn.textContent = '↩️ ยกเลิกการออกเอกสาร (เอาเอกสารออกทั้งหมด)'; }
  };
}

function closeModal() { document.getElementById('modal-root').innerHTML = ''; }

// รีเฟรชตารางของ "หน้าที่เปิดอยู่จริง" — dashboard.js ถูกโหลดร่วมหลายหน้า
// (dashboard=rows / issued=if-rows / รายงานขาย-ยกเลิก-เปลี่ยน=rp-rows) เรียก load() ตรงๆ จะพังในหน้าอื่น
function refreshCurrentList() {
  try {
    if (document.getElementById('if-rows') && typeof ISSUED !== 'undefined') return ISSUED.load();
    if (document.getElementById('rp-rows') && typeof REPORT !== 'undefined') return REPORT.load();
    if (document.getElementById('rows')) return load();
  } catch (e) { console.warn('refreshCurrentList', e); }
}
