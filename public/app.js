/* OpenCard Status — status.opencard.uk front-end */
(function () {
  'use strict';

  var TZ = 'Asia/Seoul';
  var LANG_KEY = 'oc_status_lang';

  function detectLang() {
    try {
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'ko' || q === 'en') return q;
      var s = localStorage.getItem(LANG_KEY);
      if (s === 'ko' || s === 'en') return s;
    } catch (e) { /* ignore */ }
    var langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'en'];
    return /^ko/i.test(langs[0] || '') ? 'ko' : 'en';
  }

  var I18N = {
    ko: {
      brandSub: '서비스 운영 상태',
      navHome: 'OpenCard 홈',
      refresh: '새로고침',
      statUptime: '최근 90일 가동률',
      statResponse: '평균 응답 시간',
      statServices: '모니터링 서비스',
      statIncidents: '진행 중인 장애',
      activeIncTitle: '진행 중인 장애',
      maintTitle: '정기점검 일정',
      maintSub: '점검 시간에는 일부 서비스가 중단되거나 불안정할 수 있습니다.',
      servicesTitle: '서비스 상태',
      historyTitle: '장애 및 점검 이력',
      aboutTitle: 'OpenCard 서비스 상태 페이지',
      aboutDesc: 'OpenCard Status(status.opencard.uk)는 OpenCard의 웹 서비스와 API 21곳의 운영 상태를 안내하는 공식 상태 페이지입니다. 홈서버(opencard)와 독립적으로 Cloudflare Workers에서 5분마다 자동 점검하며, 최근 90일 가동률과 평균 응답 시간, 장애 이력, 정기점검 일정을 한곳에서 보여 줍니다.',
      info1Title: '5분마다 실시간 점검',
      info1Desc: '21개 서비스와 API에 직접 접속해 HTTP 상태 코드, 응답 시간, 필수 응답 본문을 확인합니다.',
      info2Title: '최근 90일 가동률',
      info2Desc: '서비스별 일별 가동률과 평균 응답 시간을 90일간 기록해 장애와 추세를 한눈에 보여 줍니다.',
      info3Title: '장애·정기점검 이력',
      info3Desc: '연속 2회 비정상 점검 시 장애를 자동 등록하고, 복구와 정기점검 일정을 타임라인으로 안내합니다.',
      info4Title: '이메일 상태 알림',
      info4Desc: '장애 발생·복구·업데이트·정기점검 소식을 등록한 이메일로 받아볼 수 있습니다.',
      howTitle: '상태 확인 방법',
      how1: 'Cloudflare Workers Cron Trigger가 5분마다 21개 서비스의 공개 주소(또는 /api/health 같은 헬스 체크 주소)에 GET 요청을 보냅니다.',
      how2: 'HTTP 200 응답과 필수 본문이 10초 안에 돌아오면 정상으로 기록하고, 응답이 2.5초보다 느리면 응답 지연으로 표시합니다.',
      how3: '같은 서비스에서 연속 2회(약 10분) 비정상 응답이 감지되면 장애를 자동 등록하고, 연속 2회 정상 응답을 확인하면 복구 처리합니다.',
      how4: '정기점검 시간에는 해당 서비스를 점검 중으로 표시하며, 점검 중 발생한 오류는 장애로 중복 집계하지 않습니다.',
      how5: '점검 결과는 최근 90일 동안 날짜별로 저장되어 가동률·평균 응답 시간·검사 횟수로 집계됩니다. 브라우저를 열어 두면 1분마다 화면이 자동 갱신됩니다.',
      historyStatic: '최근 장애 및 정기점검 이력은 자동 점검 결과와 함께 이곳에 표시됩니다.',
      loading: '불러오는 중…',
      subTitle: '이메일로 상태 알림 받기',
      subDesc: '서비스에 장애가 발생하거나 복구되면 등록하신 이메일로 알려 드려요. 언제든 수신을 해지할 수 있습니다.',
      subBtn: '구독하기',
      subFine: '구독 신청 후 확인 메일의 링크를 누르면 구독이 완료됩니다. 이메일 주소는 상태 알림 발송 목적으로만 사용되며, 메일 하단 링크로 언제든 구독을 해지할 수 있습니다.',
      footerTerms: '이용약관',
      footerPrivacy: '개인정보처리방침',
      heroOperational: '모든 서비스가 정상 작동 중입니다',
      heroDegraded: '일부 서비스의 응답이 지연되고 있습니다',
      heroOutage: '일부 서비스에 장애가 발생했습니다',
      heroMaintenance: '서비스 정기점검이 진행 중입니다',
      heroLoading: '서비스 상태를 확인하고 있습니다…',
      heroError: '상태 정보를 불러오지 못했습니다',
      heroErrorSub: '잠시 후 다시 시도해 주세요.',
      lastChecked: '마지막 확인',
      autoCheck: '5분마다 자동 점검',
      autoCheckNote: '5분마다 자동 점검 · 최신 상태는 Upstash Redis 캐시, 장애·이력은 KV에 영구 저장',
      updatedAt: '업데이트',
      statusOperational: '정상',
      statusDegraded: '응답 지연',
      statusOutage: '서비스 중단',
      statusMaintenance: '점검 중',
      statusUnknown: '확인 중',
      uptimeShort: '가동률',
      detailStatus: '현재 상태',
      detailHttp: 'HTTP 상태',
      detailCurrentMs: '현재 응답 시간',
      detailAvgMs: '90일 평균 응답',
      detailUptime: '90일 가동률',
      detailChecked: '최근 확인',
      detailChecks: '90일 검사 횟수',
      detailError: '최근 오류',
      detailMinMs: '90일 최저 응답',
      detailMaxMs: '90일 최고 응답',
      openService: '서비스 열기',
      noError: '없음',
      noData: '데이터 없음',
      noHistory: '아직 기록된 장애나 점검 이력이 없습니다.',
      activeIncident: '진행 중인 장애',
      sevCritical: '심각',
      sevMajor: '주요 장애',
      sevMinor: '경미한 장애',
      incInvestigating: '조사 중',
      incIdentified: '원인 확인',
      incMonitoring: '모니터링 중',
      incResolved: '복구 완료',
      mntScheduled: '예정된 점검',
      mntInProgress: '점검 진행 중',
      mntCompleted: '점검 완료',
      mntCancelled: '점검 취소',
      startedAt: '시작',
      endedAt: '종료',
      dur: '소요 시간',
      unitMin: '분',
      unitHour: '시간',
      unitDay: '일',
      sub_confirmation_sent: '확인 메일을 보냈어요! 메일함의 링크를 눌러 구독을 완료해 주세요.',
      sub_already_subscribed: '이미 구독 중인 이메일입니다.',
      sub_invalid_email: '올바른 이메일 주소를 입력해 주세요.',
      sub_mail_failed: '메일 발송에 실패했어요. 잠시 후 다시 시도해 주세요.',
      sub_too_many: '현재 구독 신청을 받을 수 없어요. 잠시 후 다시 시도해 주세요.',
      sub_error: '구독 요청 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.',
      barTip: '{d} · 가동률 {u}% · 평균 {ms}ms ({t}회 검사)',
      barEmpty: '{d} · 데이터 없음',
      checksLabel: '{t}회 검사',
      viewingDay: '기준 날짜',
    },
    en: {
      brandSub: 'Service Status',
      navHome: 'OpenCard Home',
      refresh: 'Refresh',
      statUptime: '90-day uptime',
      statResponse: 'Avg response time',
      statServices: 'Monitored services',
      statIncidents: 'Active incidents',
      activeIncTitle: 'Active incidents',
      maintTitle: 'Scheduled maintenance',
      maintSub: 'Some services may be unavailable or unstable during maintenance windows.',
      servicesTitle: 'Service status',
      historyTitle: 'Incident & maintenance history',
      aboutTitle: 'About OpenCard Status',
      aboutDesc: 'OpenCard Status (status.opencard.uk) is the official status page for OpenCard\'s 21 web services and APIs. It runs independently of the home server on Cloudflare Workers, checks every service every 5 minutes, and shows 90-day uptime, average response times, incident history, and scheduled maintenance in one place.',
      info1Title: 'Live checks every 5 minutes',
      info1Desc: 'We contact each of the 21 services and APIs directly and verify HTTP status, response time, and the expected response body.',
      info2Title: '90-day uptime history',
      info2Desc: 'Daily uptime and average response time are kept for 90 days so incidents and trends are visible at a glance.',
      info3Title: 'Incidents & maintenance',
      info3Desc: 'Two consecutive failed checks open an incident automatically; recoveries and scheduled maintenance appear on the timeline.',
      info4Title: 'Email status alerts',
      info4Desc: 'Get incident, recovery, update, and maintenance notifications at the email address you subscribe with.',
      howTitle: 'How status is checked',
      how1: 'A Cloudflare Workers Cron Trigger sends a GET request every 5 minutes to each service\'s public URL or health endpoint, such as /api/health.',
      how2: 'An HTTP 200 response with the expected body within 10 seconds is recorded as operational; a response slower than 2.5 seconds is marked degraded.',
      how3: 'Two consecutive failed checks (about 10 minutes) open an incident automatically, and two consecutive normal checks mark it resolved.',
      how4: 'During a scheduled maintenance window, affected services show as maintenance and errors in that window do not open duplicate incidents.',
      how5: 'Results are stored by day for the last 90 days as uptime, average response time, and check count. While the page is open in a browser it refreshes every minute.',
      historyStatic: 'Recent incidents and scheduled maintenance will appear here alongside automated check results.',
      loading: 'Loading…',
      subTitle: 'Get status alerts by email',
      subDesc: 'We will email you when an OpenCard service has an incident or recovers. You can unsubscribe at any time.',
      subBtn: 'Subscribe',
      subFine: 'After subscribing, press the link in the confirmation email to finish. Your address is used only for status alerts and you can unsubscribe from any email.',
      footerTerms: 'Terms of Service',
      footerPrivacy: 'Privacy Policy',
      heroOperational: 'All systems operational',
      heroDegraded: 'Some services are experiencing degraded performance',
      heroOutage: 'Some services are experiencing an outage',
      heroMaintenance: 'Scheduled maintenance is in progress',
      heroLoading: 'Checking service status…',
      heroError: 'Unable to load status information',
      heroErrorSub: 'Please try again in a moment.',
      lastChecked: 'Last checked',
      autoCheck: 'Auto-check every 5 min',
      autoCheckNote: 'Auto-check every 5 min · live status cached in Upstash Redis, incidents and history saved to KV',
      updatedAt: 'Updated',
      statusOperational: 'Operational',
      statusDegraded: 'Degraded',
      statusOutage: 'Outage',
      statusMaintenance: 'Maintenance',
      statusUnknown: 'Checking',
      uptimeShort: 'Uptime',
      detailStatus: 'Status',
      detailHttp: 'HTTP status',
      detailCurrentMs: 'Current response',
      detailAvgMs: '90-day avg response',
      detailUptime: '90-day uptime',
      detailChecked: 'Last checked',
      detailChecks: 'Checks (90d)',
      detailError: 'Last error',
      detailMinMs: '90-day fastest',
      detailMaxMs: '90-day slowest',
      openService: 'Open service',
      noError: 'None',
      noData: 'No data',
      noHistory: 'No incidents or maintenance recorded yet.',
      activeIncident: 'Active incident',
      sevCritical: 'Critical',
      sevMajor: 'Major incident',
      sevMinor: 'Minor incident',
      incInvestigating: 'Investigating',
      incIdentified: 'Identified',
      incMonitoring: 'Monitoring',
      incResolved: 'Resolved',
      mntScheduled: 'Scheduled',
      mntInProgress: 'In progress',
      mntCompleted: 'Completed',
      mntCancelled: 'Cancelled',
      startedAt: 'Started',
      endedAt: 'Ended',
      dur: 'Duration',
      unitMin: 'm',
      unitHour: 'h',
      unitDay: 'd',
      sub_confirmation_sent: 'Confirmation email sent! Press the link in your inbox to finish subscribing.',
      sub_already_subscribed: 'This email is already subscribed.',
      sub_invalid_email: 'Please enter a valid email address.',
      sub_mail_failed: 'Could not send the email. Please try again later.',
      sub_too_many: 'Subscriptions are temporarily unavailable. Please try again later.',
      sub_error: 'Something went wrong. Please try again in a moment.',
      barTip: '{d} · Uptime {u}% · Avg {ms}ms ({t} checks)',
      barEmpty: '{d} · No data',
      checksLabel: '{t} checks',
      viewingDay: 'Date',
    },
  };

  var lang = detectLang();
  var data = null;
  var openDetails = {};
  var refreshing = false;

  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key]) || (I18N.ko[key]) || key;
    if (vars) for (var k in vars) s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), vars[k]);
    return s;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function $(id) { return document.getElementById(id); }

  function statusClass(st) {
    return ({ operational: 'ok', degraded: 'warn', outage: 'bad', maintenance: 'maint' })[st] || 'unknown';
  }
  function statusLabel(st) {
    return ({
      operational: t('statusOperational'),
      degraded: t('statusDegraded'),
      outage: t('statusOutage'),
      maintenance: t('statusMaintenance'),
    })[st] || t('statusUnknown');
  }
  function sevLabel(s) {
    return ({ critical: t('sevCritical'), major: t('sevMajor'), minor: t('sevMinor') })[s] || t('sevMinor');
  }
  function incStatusLabel(s) {
    return ({ investigating: t('incInvestigating'), identified: t('incIdentified'), monitoring: t('incMonitoring'), resolved: t('incResolved') })[s] || s;
  }
  function mntPhaseLabel(p) {
    return ({ scheduled: t('mntScheduled'), in_progress: t('mntInProgress'), completed: t('mntCompleted'), cancelled: t('mntCancelled') })[p] || p;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function kstParts(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var f = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).reduce(function (a, p) { a[p.type] = p.value; return a; }, {});
    return { y: +f.year, m: +f.month, d: +f.day, hh: f.hour, mm: f.minute };
  }

  function fmtDateTime(iso, shortYear) {
    var p = kstParts(iso);
    if (!p) return '—';
    if (lang === 'en') {
      var mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return mons[p.m - 1] + ' ' + p.d + (shortYear ? '' : ', ' + p.y) + ' ' + p.hh + ':' + p.mm + ' KST';
    }
    return (shortYear ? '' : p.y + '. ') + p.m + '. ' + p.d + '. ' + p.hh + ':' + p.mm + ' KST';
  }

  function fmtTime(iso) {
    var p = kstParts(iso);
    if (!p) return '—';
    return p.hh + ':' + p.mm;
  }

  function fmtRange(startIso, endIso) {
    var a = kstParts(startIso);
    var b = kstParts(endIso);
    if (!a) return '—';
    if (!b) return fmtDateTime(startIso, true);
    if (lang === 'en') {
      var mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var left = mons[a.m - 1] + ' ' + a.d + ' ' + a.hh + ':' + a.mm;
      var sameYear = a.y === b.y;
      var right = (sameYear ? '' : b.y + ' ') + mons[b.m - 1] + ' ' + b.d + ' ' + b.hh + ':' + b.mm;
      return left + ' – ' + right + ' KST';
    }
    return a.y + '. ' + a.m + '. ' + a.d + '. ' + a.hh + ':' + a.mm + ' ~ ' + b.m + '. ' + b.d + '. ' + b.hh + ':' + b.mm + ' KST';
  }

  function fmtDay(dayStr) {
    // dayStr: YYYY-MM-DD (KST date)
    var parts = String(dayStr).split('-');
    if (parts.length !== 3) return dayStr;
    if (lang === 'en') {
      var mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return mons[(+parts[1]) - 1] + ' ' + (+parts[2]);
    }
    return (+parts[1]) + '. ' + (+parts[2]) + '.';
  }

  function fmtDuration(startIso, endIso) {
    var ms = Date.parse(endIso) - Date.parse(startIso);
    if (!isFinite(ms) || ms < 0) return '—';
    var mins = Math.round(ms / 60000);
    var d = Math.floor(mins / 1440);
    var h = Math.floor((mins % 1440) / 60);
    var m = mins % 60;
    if (lang === 'en') {
      if (d > 0) return d + 'd ' + h + 'h';
      if (h > 0) return h + 'h ' + m + 'm';
      return m + 'm';
    }
    if (d > 0) return d + '일 ' + (h ? h + '시간 ' : '');
    if (h > 0) return h + '시간 ' + (m ? m + '분' : '');
    return m + '분';
  }

  function uptimeFmt(v) {
    if (v == null) return '—';
    var s = v.toFixed(2);
    if (s.slice(-3) === '.00') return s.slice(0, -3) + '%';
    return s + '%';
  }

  /* ---------------- Renderers ---------------- */

  var TITLES = {
    ko: 'OpenCard Status — OpenCard 서비스 실시간 상태',
    en: 'OpenCard Status — Real-time OpenCard service status',
  };

  function applyI18n() {
    document.documentElement.lang = lang;
    document.title = TITLES[lang] || TITLES.ko;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('.lang-switch button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-lang') === lang ? 'true' : 'false');
    });
  }

  function renderHero() {
    var hero = $('hero');
    var orb = $('heroOrb');
    if (!data) return;
    var overall = data.overall || 'operational';
    hero.setAttribute('data-overall', overall);
    var key = { operational: 'heroOperational', degraded: 'heroDegraded', outage: 'heroOutage', maintenance: 'heroMaintenance' }[overall] || 'heroOperational';
    $('heroTitle').textContent = t(key);
    orb.className = 'hero-orb ' + ({ operational: 'ok', degraded: 'warn', outage: 'bad', maintenance: 'maint' })[overall];

    var updated = data.updatedAt ? fmtDateTime(data.updatedAt, true) : '—';
    $('heroSub').innerHTML = esc(t('lastChecked')) + ' <b>' + esc(updated) + '</b> · ' + esc(t('autoCheckNote'));

    var st = data.stats || {};
    $('statUptime').textContent = st.uptime90 == null ? '—' : uptimeFmt(st.uptime90);
    var avg = st.currentAvgMs != null ? st.currentAvgMs : st.avgResponseMs90;
    $('statResponse').textContent = avg == null ? '—' : avg + 'ms';
    $('statServices').textContent = st.serviceCount != null ? st.serviceCount : '—';
    $('statIncidents').textContent = data.incidents ? data.incidents.length : 0;

    var updEl = $('servicesUpdated');
    if (updEl) updEl.textContent = data.updatedAt ? t('updatedAt') + ' ' + fmtDateTime(data.updatedAt, true) : '';
  }

  function updateLines(updates, useEn) {
    return (updates || []).map(function (u) {
      var msg = useEn ? (u.messageEn || u.message) : (u.message || u.messageEn);
      return '<div class="update-line"><span class="upd-time">' + esc(fmtTime(u.at)) + '</span><span>' + esc(msg) + '</span></div>';
    }).join('');
  }

  function renderActiveIncidents() {
    var sec = $('activeIncidentSection');
    var list = $('activeIncidentList');
    var incs = data.incidents || [];
    if (!incs.length) { sec.classList.add('hidden'); list.innerHTML = ''; return; }
    sec.classList.remove('hidden');
    list.innerHTML = incs.map(function (inc) {
      var title = lang === 'en' ? (inc.titleEn || inc.title) : (inc.title || inc.titleEn);
      var sevCls = inc.severity === 'critical' ? 'bad' : inc.severity === 'major' ? 'bad' : 'warn';
      return '<div class="notice-card active-inc">' +
        '<div class="notice-top">' +
        '<span class="badge ' + sevCls + '">' + esc(sevLabel(inc.severity)) + '</span>' +
        '<span class="badge neutral">' + esc(incStatusLabel(inc.status)) + '</span>' +
        '<h3>' + esc(title) + '</h3>' +
        '<span class="notice-when">' + esc(t('startedAt')) + ' ' + esc(fmtDateTime(inc.startedAt, true)) + '</span>' +
        '</div>' +
        updateLines(inc.updates, lang === 'en') +
        '</div>';
    }).join('');
  }

  function renderMaintenances() {
    var sec = $('maintSection');
    var list = $('maintList');
    var ms = (data.maintenances || []).filter(function (m) { return m.phase === 'scheduled' || m.phase === 'in_progress'; });
    if (!ms.length) { sec.classList.add('hidden'); list.innerHTML = ''; return; }
    sec.classList.remove('hidden');
    list.innerHTML = ms.map(function (m) {
      var title = lang === 'en' ? (m.titleEn || m.title) : (m.title || m.titleEn);
      var desc = lang === 'en' ? (m.descriptionEn || m.description) : (m.description || m.descriptionEn);
      return '<div class="notice-card maint">' +
        '<div class="notice-top">' +
        '<span class="badge maint">' + esc(mntPhaseLabel(m.phase)) + '</span>' +
        '<h3>' + esc(title) + '</h3>' +
        '<span class="notice-when">' + esc(fmtRange(m.startAt, m.endAt)) + '</span>' +
        '</div>' +
        (desc ? '<p class="notice-desc">' + esc(desc) + '</p>' : '') +
        '</div>';
    }).join('');
  }

  function barClass(day) {
    if (!day || !day.t) return 'empty';
    if (!day.down && !day.deg) return 'ok';
    if (!day.down && day.deg > 0) return 'warn';
    if ((day.u != null ? day.u : 0) >= 99) return 'warn';
    return 'bad';
  }

  function barsHtml(days) {
    return (days || []).map(function (day) {
      var c = barClass(day);
      var tip = c === 'empty'
        ? t('barEmpty', { d: fmtDay(day.d) })
        : t('barTip', { d: fmtDay(day.d), u: day.u, ms: day.ms, t: day.t });
      return '<i class="bar ' + c + '" title="' + esc(tip) + '"></i>';
    }).join('');
  }

  function detailHtml(svc) {
    var st = svc.status;
    var cls = statusClass(st);
    var items = [
      [t('detailStatus'), statusLabel(st)],
      [t('detailHttp'), svc.httpStatus != null && svc.httpStatus !== 0 ? String(svc.httpStatus) : '—'],
      [t('detailCurrentMs'), svc.responseMs != null ? svc.responseMs + 'ms' : '—'],
      [t('detailAvgMs'), svc.avgMs90 != null ? svc.avgMs90 + 'ms' : '—'],
      [t('detailUptime'), uptimeFmt(svc.uptime90)],
      [t('detailChecked'), svc.checkedAt ? fmtDateTime(svc.checkedAt, true) : '—'],
      [t('detailChecks'), svc.checks90 != null ? String(svc.checks90) : '—'],
      [t('detailError'), svc.error || t('noError')],
    ];
    return '<div class="detail-grid">' + items.map(function (it) {
      return '<div class="detail-item"><span>' + esc(it[0]) + '</span><strong title="' + esc(it[1]) + '">' + esc(it[1]) + '</strong></div>';
    }).join('') + '</div>' +
      '<div class="detail-foot"><span>' + esc(String(svc.url || '').replace(/^https?:\/\//, '')) + ' · ' + esc(t('autoCheck')) + '</span>' +
      '<a href="' + esc(svc.url) + '" target="_blank" rel="noopener">' + esc(t('openService')) + ' ↗</a></div>';
  }

  function renderServices() {
    var wrap = $('servicesList');
    var cats = data.categories || [];
    var services = data.services || [];
    var html = '';
    cats.forEach(function (cat) {
      var group = services.filter(function (s) { return s.category === cat.id; });
      if (!group.length) return;
      html += '<div class="cat-block">' +
        '<div class="cat-title"><span>' + esc(lang === 'en' ? (cat.nameEn || cat.name) : cat.name) + '</span><span class="cat-line"></span></div>' +
        '<div class="card svc-card">';
      group.forEach(function (s) {
        var name = lang === 'en' ? (s.nameEn || s.name) : (s.name || s.nameEn);
        var desc = lang === 'en' ? (s.descEn || s.desc) : (s.desc || s.descEn);
        var domain = String(s.url || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
        var cls = statusClass(s.status);
        var opened = !!openDetails[s.id];
        var ms = s.responseMs != null ? s.responseMs + 'ms' : '—';
        var up = uptimeFmt(s.uptime90);
        html += '<div class="svc-row" data-id="' + esc(s.id) + '" role="button" tabindex="0" aria-expanded="' + (opened ? 'true' : 'false') + '">' +
          '<div class="svc-main">' +
            '<span class="dot ' + cls + '"></span>' +
            '<div class="svc-text">' +
              '<a class="svc-name" href="' + esc(s.url) + '" target="_blank" rel="noopener" data-stop="1">' + esc(name) + ' <span class="ext">↗</span></a>' +
              '<span class="svc-desc"><span class="svc-domain">' + esc(domain) + '</span> · ' + esc(desc) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="svc-metrics">' +
            '<div class="bars" aria-hidden="true">' + barsHtml(s.days) + '</div>' +
            '<div class="svc-nums"><span>' + esc(t('uptimeShort')) + ' ' + esc(up) + '</span><span class="ms">' + esc(ms) + '</span></div>' +
          '</div>' +
          '<div class="svc-right"><span class="pill ' + cls + '">' + esc(statusLabel(s.status)) + '</span></div>' +
        '</div>' +
        '<div class="svc-detail' + (opened ? '' : ' hidden') + '" data-detail="' + esc(s.id) + '">' + (opened ? detailHtml(s) : '') + '</div>';
      });
      html += '</div></div>';
    });
    wrap.innerHTML = html || '<div class="card svc-card"><div class="empty-line">' + esc(t('noData')) + '</div></div>';
  }

  function renderHistory() {
    var wrap = $('historyList');
    var items = [];
    (data.incidentHistory || []).forEach(function (inc) {
      items.push({ kind: 'incident', at: Date.parse(inc.resolvedAt || inc.startedAt) || 0, inc: inc });
    });
    (data.maintenances || []).forEach(function (m) {
      if (m.phase === 'completed') items.push({ kind: 'maint', at: Date.parse(m.endAt) || 0, mnt: m });
    });
    items.sort(function (a, b) { return b.at - a.at; });
    if (!items.length) {
      wrap.innerHTML = '<div class="empty-line">' + esc(t('noHistory')) + '</div>';
      return;
    }
    wrap.innerHTML = items.map(function (it) {
      if (it.kind === 'incident') {
        var inc = it.inc;
        var title = lang === 'en' ? (inc.titleEn || inc.title) : (inc.title || inc.titleEn);
        var sevCls = inc.severity === 'critical' || inc.severity === 'major' ? 'bad' : 'warn';
        return '<details class="history-item">' +
          '<summary>' +
            '<span class="badge ok">' + esc(incStatusLabel('resolved')) + '</span>' +
            '<span class="badge ' + sevCls + '">' + esc(sevLabel(inc.severity)) + '</span>' +
            '<span class="history-title">' + esc(title) + '</span>' +
            '<span class="history-date">' + esc(fmtRange(inc.startedAt, inc.resolvedAt || inc.startedAt)) + ' · ' + esc(fmtDuration(inc.startedAt, inc.resolvedAt || inc.startedAt)) + '</span>' +
          '</summary>' +
          '<div class="history-body">' + updateLines(inc.updates, lang === 'en') + '</div>' +
        '</details>';
      }
      var m = it.mnt;
      var mtitle = lang === 'en' ? (m.titleEn || m.title) : (m.title || m.titleEn);
      var mdesc = lang === 'en' ? (m.descriptionEn || m.description) : (m.description || m.descriptionEn);
      return '<details class="history-item">' +
        '<summary>' +
          '<span class="badge maint">' + esc(mntPhaseLabel('completed')) + '</span>' +
          '<span class="history-title">' + esc(mtitle) + '</span>' +
          '<span class="history-date">' + esc(fmtRange(m.startAt, m.endAt)) + '</span>' +
        '</summary>' +
        '<div class="history-body">' + (mdesc ? '<div class="update-line"><span>' + esc(mdesc) + '</span></div>' : '') + '</div>' +
      '</details>';
    }).join('');
  }

  function renderAll() {
    if (!data) return;
    renderHero();
    renderActiveIncidents();
    renderMaintenances();
    renderServices();
    renderHistory();
  }

  /* ---------------- Data loading ---------------- */

  function loadStatus(manual) {
    if (refreshing) return;
    refreshing = true;
    var btn = $('refreshBtn');
    if (manual && btn) btn.classList.add('loading');
    fetch('/api/status', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        data = d;
        renderAll();
      })
      .catch(function () {
        if (!data) {
          $('hero').setAttribute('data-overall', 'unknown');
          $('heroOrb').className = 'hero-orb unknown';
          $('heroTitle').textContent = t('heroError');
          $('heroSub').textContent = t('heroErrorSub');
        }
      })
      .then(function () {
        refreshing = false;
        if (btn) btn.classList.remove('loading');
      });
  }

  /* ---------------- Events ---------------- */

  document.addEventListener('click', function (ev) {
    var row = ev.target.closest ? ev.target.closest('.svc-row') : null;
    if (!row) return;
    if (ev.target.closest('[data-stop]')) return; // let service link open
    var id = row.getAttribute('data-id');
    var det = document.querySelector('.svc-detail[data-detail="' + id + '"]');
    if (!det) return;
    var svc = (data.services || []).filter(function (s) { return s.id === id; })[0];
    if (det.classList.contains('hidden')) {
      if (!det.innerHTML && svc) det.innerHTML = detailHtml(svc);
      det.classList.remove('hidden');
      row.setAttribute('aria-expanded', 'true');
      openDetails[id] = true;
    } else {
      det.classList.add('hidden');
      row.setAttribute('aria-expanded', 'false');
      delete openDetails[id];
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var row = ev.target.closest ? ev.target.closest('.svc-row') : null;
    if (!row) return;
    if (ev.target.closest('[data-stop]')) return;
    ev.preventDefault();
    row.click();
  });

  document.querySelectorAll('.lang-switch button').forEach(function (b) {
    b.addEventListener('click', function () {
      var nl = b.getAttribute('data-lang');
      if (nl === lang) return;
      lang = nl;
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
      applyI18n();
      if (data) renderAll();
    });
  });

  var refreshBtn = $('refreshBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', function () { loadStatus(true); });

  var subForm = $('subForm');
  if (subForm) {
    subForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = $('subEmail');
      var msg = $('subMsg');
      var btn = $('subBtn');
      var email = (input.value || '').trim();
      msg.className = 'sub-msg';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        msg.classList.add('err');
        msg.textContent = t('sub_invalid_email');
        input.focus();
        return;
      }
      btn.disabled = true;
      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, lang: lang }),
      }).then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (res) {
          var code = (res && res.code) || '';
          if (res && res.ok) {
            msg.classList.add('ok');
            msg.textContent = t('sub_' + code) || t('sub_confirmation_sent');
            input.value = '';
          } else {
            msg.classList.add('err');
            msg.textContent = t('sub_' + code) || t('sub_error');
          }
        })
        .catch(function () {
          msg.classList.add('err');
          msg.textContent = t('sub_error');
        })
        .then(function () { btn.disabled = false; });
    });
  }

  applyI18n();
  loadStatus(false);
  setInterval(function () { if (!document.hidden) loadStatus(false); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadStatus(false); });
})();
