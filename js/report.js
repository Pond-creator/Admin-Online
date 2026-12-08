// ============================================================
//  Admin Online — รายงานยกเลิก / เปลี่ยนสินค้า (ใช้ร่วมกัน)
//  หน้า HTML ตั้ง REPORT_TYPE = 'cancel' | 'exchange'
//  ใช้ viewNote / noteBodyHtml / fmt* ร่วมจาก dashboard.js + api.js
// ============================================================
// วันที่ที่ใช้เป็นหลักของรายงาน (คอลัมน์แรก + ตัวกรองจาก/ถึง + การเรียง)
// รายงานขาย = วันที่สั่งซื้อ (ให้ตรงกับ Export + เลขคำสั่งซื้อที่อิงเดือนที่สั่งซื้อ) · โน๊ตเก่าที่ไม่มี = ใช้วันที่โน๊ตแทน
// รายงานยกเลิก/เปลี่ยนสินค้า = วันที่โน๊ตเหมือนเดิม (คือวันที่แจ้งเรื่อง)
function reportDate(n) {
  return REPORT_TYPE === 'sale'
    ? String(n.purchase_date || n.date_noted || '')
    : String(n.date_noted || '');
}

const REPORT = {
  items: [],
  channelSel: new Set(),   // ช่องทางที่ติ๊กไว้ (ว่าง = ทั้งหมด)

  init() {
    if (typeof REPORT_TYPE === 'undefined' || !document.getElementById('rp-rows')) return;
    const page = REPORT_TYPE === 'cancel' ? 'cancels.html' : (REPORT_TYPE === 'exchange' ? 'exchanges.html' : 'sales.html');
    if (!Auth.requirePage(page)) return;

    const u = Auth.getUser();
    document.getElementById('user-box').innerHTML = `<b>${escapeHtml(u.name)}</b> ${Auth.getRoleBadge(u.role)}`;

    const sel = document.getElementById('rp-store');
    DEFAULT_META.stores.forEach(s => sel.insertAdjacentHTML('beforeend', `<option>${escapeHtml(s)}</option>`));

    const fp = {
      dateFormat: 'Y-m-d', altInput: true, altFormat: 'd/m/Y',
      locale: (window.flatpickr && flatpickr.l10ns && flatpickr.l10ns.th) ? 'th' : 'default', allowInput: true
    };
    flatpickr('#rp-from', fp);
    flatpickr('#rp-to', fp);

    // ช่วงเวลา → โหลดใหม่จากเซิร์ฟเวอร์
    const pEl = document.getElementById('rp-period');
    if (pEl) pEl.addEventListener('change', REPORT.load);
    ['rp-store', 'rp-from', 'rp-to'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('change', REPORT.render); });
    document.getElementById('rp-q').addEventListener('input', REPORT.render);

    // dropdown ช่องทางแบบเลือกหลายตัว (checkbox)
    const chBtn = document.getElementById('rp-channel-btn');
    if (chBtn) {
      chBtn.addEventListener('click', e => {
        e.stopPropagation();
        const p = document.getElementById('rp-channel-panel');
        p.style.display = p.style.display === 'none' ? 'block' : 'none';
      });
      document.addEventListener('click', e => {
        const p = document.getElementById('rp-channel-panel');
        if (p && p.style.display !== 'none' && !p.contains(e.target) && e.target !== chBtn) p.style.display = 'none';
      });
    }
    const ex = document.getElementById('rp-export');
    if (ex) ex.onclick = () => REPORT.exportCSV();
    // พิมพ์ที่เลือก (เฉพาะหน้าขาย)
    const ps = document.getElementById('rp-print-sel');
    if (ps) ps.onclick = () => REPORT.printSelected();
    const chkAll = document.getElementById('rp-check-all');
    if (chkAll) chkAll.addEventListener('change', () => {
      document.querySelectorAll('.rp-sel').forEach(cb => cb.checked = chkAll.checked);
      REPORT.updatePrintCount();
    });
    REPORT.load();
  },

  exportCSV() {
    const rows = REPORT.filtered || [];
    if (!rows.length) return toast('ไม่มีข้อมูลให้ export', 'warning');
    const esc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const isGift = it => (it.is_gift === true || it.is_gift === 'TRUE' || it.is_gift === 'true');
    const lines = [];

    if (REPORT_TYPE === 'sale') {
      // รายงานขาย: แยกรายสินค้า 1 แถว/ชิ้น + หัวรายงาน + เฉลี่ยค่าส่ง
      const store = document.getElementById('rp-store').value || 'ทั้งหมด';
      const from = document.getElementById('rp-from').value, to = document.getElementById('rp-to').value;
      lines.push(esc(`รายงานคำสั่งซื้อของแบรนด์ ${store} · ดึงตามวันที่สั่งซื้อ ตั้งแต่ ${from ? fmtDate(from) : '-'} ถึง ${to ? fmtDate(to) : '-'}`));
      lines.push(['รหัสออเดอร์', 'วันที่สั่งซื้อ', 'ช่องทางขาย', 'รหัสสินค้า', 'รายละเอียดการสั่งซื้อ', 'จำนวน', 'ราคาเต็ม', 'ส่วนลด', 'ส่วนลดอื่นๆ', 'ค่าจัดส่ง', 'ยอดชำระ', 'ชื่อ', 'เบอร์โทร', 'ที่อยู่'].map(esc).join(','));
      rows.forEach(n => {
        const items = (n.sale_items || []).filter(it => !isGift(it));
        if (!items.length) return;
        const ship = +n.shipping_fee || 0;
        const per = Math.floor((ship / items.length) * 100) / 100;   // เฉลี่ยต่อชิ้น (ปัดลง)
        // ส่วนลดอื่นๆ (ท้ายบิล) เป็นของ "ทั้งใบ" — เกลี่ยลงแต่ละชิ้นตามสัดส่วนยอดของชิ้นนั้น
        // เศษทศนิยมยกไปใส่ชิ้นสุดท้าย → ผลรวมคอลัมน์ "ยอดชำระ" เท่ากับยอดจริงของใบนั้นเป๊ะ
        const bill = +n.bill_discount || 0;
        const lineBase = it => Math.max(0, (+it.qty || 0) * (+it.price || 0) - (+it.discount || 0));
        const baseSum = items.reduce((s, it) => s + lineBase(it), 0);
        let billUsed = 0;
        items.forEach((it, idx) => {
          const qty = +it.qty || 0, price = +it.price || 0, disc = +it.discount || 0;
          const shipShare = (idx === items.length - 1) ? +(ship - per * (items.length - 1)).toFixed(2) : per;
          const base = lineBase(it);
          const billShare = (idx === items.length - 1)
            ? +(bill - billUsed).toFixed(2)
            : (baseSum > 0 ? Math.floor(bill * base / baseSum * 100) / 100 : 0);
          billUsed = +(billUsed + billShare).toFixed(2);
          const pay = +(base - billShare + shipShare).toFixed(2);
          const detail = (it.name || '') + (it.color ? ' : ' + it.color : '');
          lines.push([n.order_no, fmtDate(reportDate(n)), n.channel, it.code, detail, qty, price, disc, billShare, shipShare, pay, n.cust_name, n.cust_phone, n.cust_address].map(esc).join(','));
        });
      });
    } else if (REPORT_TYPE === 'cancel') {
      lines.push(['วันที่โน๊ต', 'ร้าน', 'ช่องทาง', 'เลขคำสั่งซื้อ', 'สาเหตุ', 'สถานะการส่งคืน', 'สถานะสินค้าที่คืน', 'คลังที่รับเข้า', 'ผู้บันทึก', 'วันที่บันทึก'].map(esc).join(','));
      rows.forEach(n => lines.push([fmtDate(n.date_noted), n.store, n.channel, n.order_no, n.cancel_reason, n.cancel_status, n.cancel_item_status, n.cancel_warehouse, n.created_by_name, fmtDateTime(n.created_at)].map(esc).join(',')));
    } else {
      lines.push(['วันที่โน๊ต', 'ร้าน', 'ช่องทาง', 'เลขคำสั่งซื้อ', 'ค่าเปลี่ยน', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'].map(esc).join(','));
      rows.forEach(n => lines.push([fmtDate(n.date_noted), n.store, n.channel, n.order_no, n.exchange_fee, n.remark, n.created_by_name, fmtDateTime(n.created_at)].map(esc).join(',')));
    }

    const csv = '﻿' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const names = { sale: 'รายงานขาย', cancel: 'รายงานยกเลิก', exchange: 'รายงานเปลี่ยนสินค้า' };
    const a = document.createElement('a');
    a.href = url;
    a.download = (names[REPORT_TYPE] || 'report') + '_' + nowStamp().replace(/[\/: ]/g, '-') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('ดาวน์โหลดไฟล์แล้ว (เปิดด้วย Excel ได้)', 'success');
  },

  async load() {
    const p = (document.getElementById('rp-period') || {}).value;   // ช่วงเวลาโหลด (เดือน)
    // รายงานขายให้เซิร์ฟเวอร์ดึงตาม "วันที่สั่งซื้อ" ด้วย (ไม่ใช่วันที่โน๊ต) จะได้ตรงกับคอลัมน์+ตัวกรองบนจอ
    const res = await API.listNotes({
      type: REPORT_TYPE, date_from: periodDateFrom(p), limit: periodLimit(p),
      with_items: REPORT_TYPE === 'sale' ? '1' : '',
      date_field: REPORT_TYPE === 'sale' ? 'purchase_date' : ''
    });
    REPORT.items = res.success ? (res.data || []) : [];
    // เติมช่องทางจริงจากข้อมูลลงพาเนล (รวมช่องทางที่พิมพ์เอง) — เลือกได้หลายตัว
    const chPanel = document.getElementById('rp-channel-panel');
    if (chPanel) {
      const chans = [...new Set(REPORT.items.map(n => n.channel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
      REPORT.channelSel = new Set([...REPORT.channelSel].filter(c => chans.includes(c)));   // ตัดตัวที่ไม่มีแล้ว
      chPanel.innerHTML = chans.length
        ? chans.map(c => `<label style="display:flex;align-items:center;gap:8px;padding:5px 6px;cursor:pointer;white-space:nowrap;border-radius:5px"><input type="checkbox" class="rp-ch" value="${escapeHtml(c)}"${REPORT.channelSel.has(c) ? ' checked' : ''}> ${escapeHtml(c)}</label>`).join('')
        : `<div style="color:var(--text-muted);padding:6px">ไม่มีข้อมูล</div>`;
      chPanel.querySelectorAll('.rp-ch').forEach(cb => cb.addEventListener('change', () => { REPORT.syncChannel(); REPORT.render(); }));
      REPORT.syncChannel();
    }
    REPORT.render();
  },

  syncChannel() {
    const boxes = [...document.querySelectorAll('.rp-ch:checked')].map(c => c.value);
    REPORT.channelSel = new Set(boxes);
    const btn = document.getElementById('rp-channel-btn');
    if (btn) btn.textContent = (boxes.length ? (boxes.length === 1 ? boxes[0] : `เลือก ${boxes.length} ช่องทาง`) : 'ทั้งหมด') + ' ▾';
  },

  render() {
    const store = document.getElementById('rp-store').value;
    const chSel = REPORT.channelSel;
    const from = document.getElementById('rp-from').value;
    const to = document.getElementById('rp-to').value;
    const q = document.getElementById('rp-q').value.trim().toLowerCase();

    let rows = REPORT.items.filter(n => {
      if (store && n.store !== store) return false;
      if (chSel && chSel.size && !chSel.has(n.channel)) return false;
      const d = reportDate(n);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (q && ![n.order_no, n.remark, n.customer, n.cancel_reason].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
    // รายงานขายเรียงตามวันที่สั่งซื้อ (ใหม่→เก่า) วันเดียวกันใช้เวลาที่บันทึกตัดสิน · รายงานอื่นเรียงตามเวลาที่บันทึกเหมือนเดิม
    if (REPORT_TYPE === 'sale')
      rows.sort((a, b) => reportDate(b).localeCompare(reportDate(a)) || String(b.created_at).localeCompare(String(a.created_at)));
    else
      rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    REPORT.filtered = rows;   // เก็บไว้ให้ export

    document.getElementById('rp-count').textContent = rows.length;
    // รายงานขาย: รวมยอดขายทั้งหมด
    const sumEl = document.getElementById('rp-sum');
    if (sumEl) sumEl.textContent = fmtMoney(rows.reduce((s, n) => s + (+n.grand_total || 0), 0));
    const tb = document.getElementById('rp-rows');
    const isSale = REPORT_TYPE === 'sale';
    if (!rows.length) { tb.innerHTML = `<tr><td colspan="${isSale ? 7 : 6}" style="text-align:center;color:var(--text-muted);padding:30px">ไม่พบรายการ</td></tr>`; return; }

    tb.innerHTML = rows.map(n => {
      let detail;
      if (REPORT_TYPE === 'cancel') {
        detail = `${escapeHtml(n.cancel_reason || '-')}` +
          (n.cancel_status ? ` <span class="badge badge-muted">${escapeHtml(n.cancel_status)}</span>` : '') +
          (n.cancel_item_status ? ` <span class="badge badge-muted">${escapeHtml(n.cancel_item_status)}</span>` : '') +
          warehouseBadge(n.cancel_warehouse);
      } else if (REPORT_TYPE === 'sale') {
        detail = `<span style="color:var(--primary);font-weight:700">${fmtMoney(n.grand_total)} ฿</span>`;
      } else {
        detail = (n.exchange_fee && +n.exchange_fee > 0)
          ? `<span style="color:var(--primary);font-weight:600">ค่าเปลี่ยน ${fmtMoney(n.exchange_fee)} ฿</span>` : '-';
      }
      return `<tr>
        ${isSale ? `<td style="text-align:center"><input type="checkbox" class="rp-sel" value="${n.id}"></td>` : ''}
        <td>${fmtDate(reportDate(n))}${REPORT_TYPE === 'sale' && !n.purchase_date ? ` <span style="color:var(--warning)" title="โน๊ตนี้ไม่มีวันที่สั่งซื้อ — แสดงวันที่โน๊ตแทน">*</span>` : ''}</td>
        <td>${escapeHtml(n.store)}</td>
        <td>${escapeHtml(n.channel)}</td>
        <td>${escapeHtml(n.order_no || '-')}${REPORT_TYPE === 'sale' && n.has_tax ? `<div style="margin-top:4px"><span class="badge ${(n.issued === true || n.issued === 'TRUE' || n.issued === 'true') ? 'badge-primary' : 'badge-warning'}">🧾 ${(n.issued === true || n.issued === 'TRUE' || n.issued === 'true') ? 'ออกใบกำกับแล้ว' : 'ขอใบกำกับ'}</span></div>` : ''}</td>
        <td>${detail}<div style="font-size:11px;color:var(--text-muted)">โดย ${escapeHtml(n.created_by_name || '-')} · ${REPORT_TYPE === 'sale' ? 'โน๊ต ' + fmtDate(n.date_noted) : fmtDateTime(n.created_at)}</div></td>
        <td><button class="btn btn-secondary btn-sm" data-v="${n.id}">ดู</button></td>
      </tr>`;
    }).join('');
    tb.querySelectorAll('[data-v]').forEach(b => b.onclick = () => viewNote(b.dataset.v));
    // เลือกรายการเพื่อพิมพ์ (เฉพาะหน้าขาย)
    tb.querySelectorAll('.rp-sel').forEach(cb => cb.addEventListener('change', REPORT.updatePrintCount));
    const chkAll = document.getElementById('rp-check-all');
    if (chkAll) chkAll.checked = false;
    REPORT.updatePrintCount();
  },

  updatePrintCount() {
    const btn = document.getElementById('rp-print-sel');
    if (!btn) return;
    btn.textContent = '🖨️ พิมพ์ที่เลือก (' + document.querySelectorAll('.rp-sel:checked').length + ')';
  },

  async printSelected() {
    const ids = [...document.querySelectorAll('.rp-sel:checked')].map(c => c.value);
    if (!ids.length) return toast('เลือกอย่างน้อย 1 รายการ', 'warning');
    const datas = [];
    showLoader('กำลังโหลด 0/' + ids.length);   // loader เดียวคุมเอง
    for (let i = 0; i < ids.length; i++) {
      const r = await API.getNote(ids[i], { silent: true });   // ไม่ให้แต่ละคอลสลับ loader
      if (r.success) datas.push(r.data);
      setLoaderLabel('กำลังโหลด ' + (i + 1) + '/' + ids.length);
    }
    hideLoader();
    if (!datas.length) return toast('โหลดข้อมูลไม่ได้', 'error');
    const pages = datas.map((d, i) => `<div${i < datas.length - 1 ? ' style="page-break-after:always"' : ''}>
      <div class="print-only" style="text-align:center;margin-bottom:12px">
        <div style="font-size:20px;font-weight:700;color:#000">Admin Online — Folio</div>
        <div style="font-size:13px;color:#555">ใบเบิกสินค้า · ${escapeHtml(d.note.order_no || '')}</div>
      </div>${noteBodyHtml(d)}</div>`).join('');
    document.getElementById('modal-root').innerHTML = `
      <div class="modal-backdrop" id="mbp">
        <div class="modal-card" id="print-area" style="max-width:820px">
          <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
            <h3 style="color:var(--primary)">🖨️ พิมพ์ ${datas.length} รายการ (ใบเบิกสินค้า)</h3>
            <div style="display:flex;gap:8px">
              <button class="btn btn-primary btn-sm" id="pp-print">🖨️ พิมพ์/PDF</button>
              <button class="btn btn-secondary btn-sm" id="pp-close">✕ ปิด</button>
            </div>
          </div>${pages}
        </div>
      </div>`;
    document.getElementById('pp-close').onclick = closeModal;
    document.getElementById('mbp').onclick = e => { if (e.target.id === 'mbp') closeModal(); };
    document.getElementById('pp-print').onclick = () => window.print();
  }
};

// badge คลังแบบมีสี — 01 เขียว / 15 ส้ม / 99 แดง · คลังอื่นสุ่มสีคงที่ (เลี่ยง 3 สีนี้)
function warehouseBadge(wh) {
  wh = String(wh || '').trim();
  if (!wh) return '';
  var fixed = { '01': '#1fa463', '15': '#f0932b', '99': '#e02424' };
  var digits = (wh.match(/\d+/) || [''])[0];   // ดึงเลขคลังจาก "คลัง 01" → "01"
  var color = fixed[digits];
  if (!color) {
    var h = 0;
    for (var i = 0; i < wh.length; i++) h = (h * 31 + wh.charCodeAt(i)) >>> 0;
    var hue = 200 + (h % 160);   // 200-359 (ฟ้า/ม่วง/ชมพู) เลี่ยงโซนแดง-ส้ม-เขียว
    color = 'hsl(' + hue + ',60%,45%)';
  }
  return ' <span class="badge" style="background:' + color + ';color:#fff">📦 ' + escapeHtml(wh) + '</span>';
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => REPORT.init());
else REPORT.init();
