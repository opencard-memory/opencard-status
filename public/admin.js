/* OpenCard Status — Admin console */
(function () {
  'use strict';

  var KEY = 'oc_status_admin';
  var token = '';
  try { token = sessionStorage.getItem(KEY) || ''; } catch (e) { /* ignore */ }
  var state = null;
  var boxesReady = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtKst(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).reduce(function (a, p) { a[p.type] = p.value; return a; }, {});
    return f.year + '-' + f.month + '-' + f.day + ' ' + f.hour + ':' + f.minute + ' KST';
  }
  function toIsoFromKstLocal(v) {
    if (!v) return '';
    var s = v.length === 16 ? v + ':00' : v;
    var d = new Date(s + '+09:00');
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }
  function showMsg(id, text, ok) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'admin-msg' + (text ? (ok ? ' ok' : ' err') : '');
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    return fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { var err = new Error('unauthorized'); err.unauthorized = true; throw err; }
        if (!r.ok && j && j.ok !== true) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  function svcClass(st) {
    return ({ operational: 'ok', degraded: 'warn', outage: 'bad', maintenance: 'maint' })[st] || '';
  }
  function svcName(id) {
    if (!state) return id;
    var s = (state.services || []).filter(function (x) { return x.id === id; })[0];
    return s ? s.name : id;
  }

  function buildCheckboxes() {
    if (boxesReady || !state) return;
    var html = '<label><input type="checkbox" value="all" data-all="1"> <b>전체 서비스</b></label>' +
      (state.services || []).map(function (s) {
        return '<label><input type="checkbox" value="' + esc(s.id) + '" data-svc="1"> ' + esc(s.name) + '</label>';
      }).join('');
    ['incServices', 'mntServices'].forEach(function (id) {
      var box = $(id);
      if (!box) return;
      box.innerHTML = html;
      box.addEventListener('change', function (ev) {
        var el = ev.target;
        if (!el || el.tagName !== 'INPUT') return;
        if (el.hasAttribute('data-all')) {
          if (el.checked) box.querySelectorAll('[data-svc]').forEach(function (c) { c.checked = false; });
        } else if (el.checked) {
          var all = box.querySelector('[data-all]');
          if (all) all.checked = false;
        }
      });
    });
    boxesReady = true;
  }

  function selectedServices(boxId) {
    var box = $(boxId);
    if (!box) return [];
    if (box.querySelector('[data-all]') && box.querySelector('[data-all]').checked) return ['all'];
    return Array.from(box.querySelectorAll('[data-svc]:checked')).map(function (c) { return c.value; });
  }

  function renderState() {
    var s = state;
    $('metaLine').textContent = '마지막 점검: ' + fmtKst(s.updatedAt) + ' · 점검 실행 ' + (s.checkCount || 0) + '회 · 구독자 ' + s.subscribers.confirmed + '/' + s.subscribers.total + '명(확인/전체) · Resend ' + (s.resendConfigured ? '연결됨' : '미설정');
    $('svcChips').innerHTML = (s.services || []).map(function (x) {
      var ms = x.responseMs != null ? ' · ' + x.responseMs + 'ms' : '';
      return '<span class="svc-chip ' + svcClass(x.status) + '" title="' + esc((x.error || '') + ' ' + (x.checkedAt || '')) + '">' + esc(x.name) + ': ' + esc(x.status || 'unknown') + ms + '</span>';
    }).join('');

    var incs = (s.incidents || []).slice().sort(function (a, b) { return Date.parse(b.startedAt) - Date.parse(a.startedAt); });
    $('incidentList').innerHTML = incs.length ? incs.map(function (inc) {
      var updates = (inc.updates || []).map(function (u) {
        return '<div class="update-line"><span class="upd-time">' + esc(fmtKst(u.at)) + '</span><span>' + esc(u.message || '') + (u.messageEn ? '<br><span class="muted">' + esc(u.messageEn) + '</span>' : '') + '</span></div>';
      }).join('');
      return '<div class="admin-item" data-inc="' + esc(inc.id) + '">' +
        '<div class="ai-head">' +
          '<span class="badge ' + (inc.status === 'resolved' ? 'ok' : (inc.severity === 'critical' || inc.severity === 'major' ? 'bad' : 'warn')) + '">' + esc(inc.status) + '</span>' +
          '<span class="badge neutral">' + esc(inc.severity) + '</span>' + (inc.auto ? '<span class="badge info">AUTO</span>' : '<span class="badge info">MANUAL</span>') +
          '<span>' + esc(inc.title) + '</span>' +
          '<span class="spacer"></span>' +
          '<span class="muted small">' + esc(fmtKst(inc.startedAt)) + (inc.resolvedAt ? ' → ' + esc(fmtKst(inc.resolvedAt)) : '') + '</span>' +
          '<button type="button" class="mini-btn danger" data-del-inc="' + esc(inc.id) + '">삭제</button>' +
        '</div>' +
        '<div class="ai-sub">서비스: ' + esc((inc.serviceIds || []).map(function (id) { return id === 'all' ? '전체' : svcName(id); }).join(', ')) + '</div>' +
        updates +
        (inc.status !== 'resolved' ?
          '<div class="admin-row">' +
            '<input type="text" placeholder="업데이트 메시지 (KO)" data-upd-msg="' + esc(inc.id) + '" style="flex:2 1 200px;background:rgba(6,10,19,.6);border:1px solid var(--border-strong);border-radius:9px;color:var(--text);padding:8px 10px;font:inherit;font-size:13px">' +
            '<input type="text" placeholder="Update message (EN)" data-upd-msg-en="' + esc(inc.id) + '" style="flex:2 1 200px;background:rgba(6,10,19,.6);border:1px solid var(--border-strong);border-radius:9px;color:var(--text);padding:8px 10px;font:inherit;font-size:13px">' +
            '<select data-upd-status="' + esc(inc.id) + '" style="background:rgba(6,10,19,.6);border:1px solid var(--border-strong);border-radius:9px;color:var(--text);padding:8px 8px;font:inherit;font-size:13px">' +
              '<option value="">상태 유지 (' + esc(inc.status) + ')</option>' +
              '<option value="investigating">investigating</option><option value="identified">identified</option><option value="monitoring">monitoring</option><option value="resolved">resolved (복구)</option>' +
            '</select>' +
            '<label class="small" style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-upd-notify="' + esc(inc.id) + '"> 메일 발송</label>' +
            '<button type="button" class="mini-btn" data-add-upd="' + esc(inc.id) + '">업데이트 추가</button>' +
          '</div>' : '') +
      '</div>';
    }).join('') : '<div class="empty-line">등록된 장애가 없습니다.</div>';

    var mnts = (s.maintenances || []).slice().sort(function (a, b) { return Date.parse(a.startAt) - Date.parse(b.startAt); });
    $('maintList').innerHTML = mnts.length ? mnts.map(function (m) {
      return '<div class="admin-item" data-mnt="' + esc(m.id) + '">' +
        '<div class="ai-head">' +
          '<span class="badge maint">' + esc(m.phase || m.status) + '</span>' +
          '<span>' + esc(m.title) + '</span>' +
          '<span class="spacer"></span>' +
          '<span class="muted small">' + esc(fmtKst(m.startAt)) + ' ~ ' + esc(fmtKst(m.endAt)) + '</span>' +
          '<button type="button" class="mini-btn danger" data-del-mnt="' + esc(m.id) + '">삭제</button>' +
        '</div>' +
        '<div class="ai-sub">' + esc(m.description || '') + '</div>' +
        '<div class="ai-sub">영향: ' + esc((m.services || ['all']).map(function (id) { return id === 'all' ? '전체' : svcName(id); }).join(', ')) + '</div>' +
      '</div>';
    }).join('') : '<div class="empty-line">등록된 정기점검이 없습니다.</div>';
  }

  function refresh() {
    return api('/api/admin/state').then(function (j) {
      state = j;
      $('loginPanel').classList.add('hidden');
      $('dash').classList.remove('hidden');
      buildCheckboxes();
      renderState();
    }).catch(function (e) {
      if (e && e.unauthorized) {
        $('dash').classList.add('hidden');
        $('loginPanel').classList.remove('hidden');
        showMsg('loginMsg', token ? '토큰이 올바르지 않습니다.' : '', false);
      } else {
        showMsg('dashMsg', '불러오기 실패: ' + (e && e.message ? e.message : e), false);
      }
    });
  }

  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    token = ($('adminToken').value || '').trim();
    if (!token) { showMsg('loginMsg', '토큰을 입력해 주세요.', false); return; }
    try { sessionStorage.setItem(KEY, token); } catch (e) { /* ignore */ }
    showMsg('loginMsg', '', true);
    refresh();
  });

  $('logoutBtn').addEventListener('click', function () {
    token = '';
    try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    $('dash').classList.add('hidden');
    $('loginPanel').classList.remove('hidden');
    $('adminToken').value = '';
  });

  $('reloadBtn').addEventListener('click', function () { refresh(); });

  $('runCheckBtn').addEventListener('click', function () {
    var btn = $('runCheckBtn');
    btn.disabled = true;
    showMsg('dashMsg', '점검 실행 중…', true);
    api('/api/admin/check', { method: 'POST' }).then(function (j) {
      var r = j.result || {};
      showMsg('dashMsg', '점검 완료: ' + r.checked + '개 서비스 · 정상 ' + r.healthy + '개 · 이벤트 ' + ((r.events || []).length) + '건 (' + fmtKst(r.at) + ')', true);
      return refresh();
    }).catch(function (e) {
      showMsg('dashMsg', '점검 실패: ' + (e && e.message ? e.message : e), false);
    }).then(function () { btn.disabled = false; });
  });

  $('incidentForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var body = {
      title: $('incTitle').value.trim(),
      titleEn: $('incTitleEn').value.trim(),
      severity: $('incSeverity').value,
      status: $('incStatus').value,
      serviceIds: selectedServices('incServices'),
      message: $('incMessage').value.trim(),
      messageEn: $('incMessageEn').value.trim(),
      notify: $('incNotify').checked,
    };
    if (!body.title && !body.titleEn) { showMsg('incMsg', '제목을 입력해 주세요.', false); return; }
    if (!body.serviceIds.length) body.serviceIds = ['all'];
    showMsg('incMsg', '등록 중…', true);
    api('/api/admin/incidents', { method: 'POST', body: body }).then(function (j) {
      var n = j.notified ? (' · 메일 ' + j.notified.sent + '건 발송' + (j.notified.failed ? ' / 실패 ' + j.notified.failed : '')) : '';
      showMsg('incMsg', '장애가 등록되었습니다.' + n, true);
      $('incTitle').value = ''; $('incTitleEn').value = ''; $('incMessage').value = ''; $('incMessageEn').value = '';
      return refresh();
    }).catch(function (e) { showMsg('incMsg', '등록 실패: ' + (e && e.message ? e.message : e), false); });
  });

  $('maintForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var body = {
      title: $('mntTitle').value.trim(),
      titleEn: $('mntTitleEn').value.trim(),
      description: $('mntDesc').value.trim(),
      descriptionEn: $('mntDescEn').value.trim(),
      startAt: toIsoFromKstLocal($('mntStart').value),
      endAt: toIsoFromKstLocal($('mntEnd').value),
      services: selectedServices('mntServices'),
      notify: $('mntNotify').checked,
    };
    if (!body.title && !body.titleEn) { showMsg('mntMsg', '제목을 입력해 주세요.', false); return; }
    if (!body.startAt || !body.endAt) { showMsg('mntMsg', '시작·종료 시각을 입력해 주세요.', false); return; }
    if (!body.services.length) body.services = ['all'];
    showMsg('mntMsg', '등록 중…', true);
    api('/api/admin/maintenances', { method: 'POST', body: body }).then(function (j) {
      var n = j.notified ? (' · 메일 ' + j.notified.sent + '건 발송') : '';
      showMsg('mntMsg', '정기점검이 등록되었습니다.' + n, true);
      $('mntTitle').value = ''; $('mntTitleEn').value = ''; $('mntDesc').value = ''; $('mntDescEn').value = '';
      return refresh();
    }).catch(function (e) { showMsg('mntMsg', '등록 실패: ' + (e && e.message ? e.message : e), false); });
  });

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var delInc = t.getAttribute('data-del-inc');
    if (delInc) {
      if (!confirm('이 장애를 삭제할까요?')) return;
      api('/api/admin/incidents/' + encodeURIComponent(delInc), { method: 'DELETE' }).then(refresh).catch(function (e) { alert('삭제 실패: ' + e.message); });
      return;
    }
    var addUpd = t.getAttribute('data-add-upd');
    if (addUpd) {
      var msg = (document.querySelector('[data-upd-msg="' + addUpd + '"]') || {}).value || '';
      var msgEn = (document.querySelector('[data-upd-msg-en="' + addUpd + '"]') || {}).value || '';
      var stEl = document.querySelector('[data-upd-status="' + addUpd + '"]');
      var nEl = document.querySelector('[data-upd-notify="' + addUpd + '"]');
      var body = { message: msg.trim(), messageEn: msgEn.trim(), notify: !!(nEl && nEl.checked) };
      if (stEl && stEl.value) body.status = stEl.value;
      if (!body.message && !body.messageEn) { alert('메시지를 입력해 주세요.'); return; }
      api('/api/admin/incidents/' + encodeURIComponent(addUpd) + '/update', { method: 'POST', body: body }).then(function (j) {
        var n = j.notified ? (' · 메일 ' + j.notified.sent + '건') : '';
        showMsg('dashMsg', '업데이트가 추가되었습니다.' + n, true);
        return refresh();
      }).catch(function (e) { alert('업데이트 실패: ' + e.message); });
      return;
    }
    var delMnt = t.getAttribute('data-del-mnt');
    if (delMnt) {
      if (!confirm('이 정기점검을 삭제할까요?')) return;
      api('/api/admin/maintenances/' + encodeURIComponent(delMnt), { method: 'DELETE' }).then(refresh).catch(function (e) { alert('삭제 실패: ' + e.message); });
    }
  });

  if (token) refresh();
})();
