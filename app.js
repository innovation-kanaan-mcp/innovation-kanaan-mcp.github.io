(() => {
'use strict';
const $ = id => document.getElementById(id), app = $('app'), page = document.body.dataset.page, root = document.body.dataset.root;
const codes = Object.keys(LANGS);
let store; try { store = localStorage } catch { store = { getItem: () => null, setItem() {} } }
let lang = store.getItem('kmcp-lang') || (navigator.language || 'ko').slice(0, 2);
if (!codes.includes(lang)) lang = 'en';
const t = k => (TEXT[k] || [k])[codes.indexOf(lang)] || k;
// 화면은 항상 글자로만 넣는다 (innerHTML 사용 안 함)
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
};
const show = (...x) => app.replaceChildren(...x.flat(3).filter(Boolean));
let timer; const toast = m => { $('toast').textContent = m; $('toast').className = 'on'; clearTimeout(timer); timer = setTimeout(() => $('toast').className = '', 5000) };
const when = s => new Date(s).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
const kb = n => n < 1024 ? n + ' B' : (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
const busy = fn => async e => { e.preventDefault?.(); const b = e.submitter || e.currentTarget; b.disabled = true;
  try { await fn(e) } catch (x) { toast(t('fail') + ': ' + (x.message || x)) } finally { b.disabled = false } };

if (window.top !== window.self) { show(h('p', {}, 'Blocked.')); return }          // 다른 사이트 안에 끼워 넣기 차단
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(KMCP.url)) { show(h('p', {}, t('setup'))); return }
const sb = supabase.createClient(KMCP.url, KMCP.key, { auth: { flowType: 'pkce', storageKey: 'kmcp-auth' } });
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args);
  if (error?.code === '42501' && fn !== 'admin_overview') sb.rpc('log_denied', { p_what: fn, p_space: args?.p_space ?? null }).then(() => {}, () => {});
  if (error) throw error; return data };
// 2시간 동안 쓰지 않으면 로그아웃한다 (공용 PC 대비). 작성 중이던 임시저장은 남긴다.
const IDLE = 2 * 3600e3, seen = () => Number(store.getItem('kmcp-seen')) || 0;
let lastMark = 0; const mark = () => { if (Date.now() - lastMark > 30e3) { lastMark = Date.now(); store.setItem('kmcp-seen', String(lastMark)) } };
const idleOut = async () => { if (!user || !seen() || Date.now() - seen() < IDLE) return false; await sb.auth.signOut({ scope: 'local' }); user = null; await draw(); toast(t('idle')); return true };
for (const e of ['pointerdown', 'keydown']) addEventListener(e, async () => { if (user && !(await idleOut())) mark() }, true);
setInterval(idleOut, 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) idleOut() });
let user = null;

for (const c of codes) $('lang').append(h('option', { value: c, selected: c === lang }, LANGS[c]));
$('lang').onchange = e => { lang = e.target.value; store.setItem('kmcp-lang', lang); draw() };
$('out').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); user = null;
  try { Object.keys(localStorage).filter(k => k.startsWith('kmcp-ls-')).forEach(k => localStorage.removeItem(k)) } catch {} draw() };

const login = () => show(h('h1', {}, page === 'consent' ? t('cTitle') : page === 'run' ? t('testPage') : 'Innovation-KANAAN MCP'), h('p', {}, t('intro')),
  h('button', { onclick: busy(async () => {
    const here = new URL(location.href), id = here.searchParams.get('authorization_id'); here.hash = '';
    const app = here.searchParams.get('p');
    here.search = id && page === 'consent' ? '?authorization_id=' + encodeURIComponent(id) : app && page === 'run' ? '?p=' + encodeURIComponent(app) : '';
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here.href, queryParams: { prompt: 'select_account' } } });
    if (error) throw error;
  }) }, t('login')));

// ---- 연결 승인 ----
const okHost = u => { try { const x = new URL(u); return x.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(x.hostname) } catch { return false } };
async function consent() {
  const id = new URLSearchParams(location.search).get('authorization_id');
  if (!id) return show(h('h1', {}, t('cTitle')), h('p', {}, t('cMissing')));
  try { await rpc('my_spaces') } catch (e) { return denied(e) }
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id);
  if (error) return show(h('h1', {}, t('cTitle')), h('p', {}, t('cMissing')), h('p', { className: 'sub' }, error.message));
  const go = u => { if (!okHost(u)) throw new Error(t('cBadHost')); location.assign(u) };
  if (!('authorization_id' in data)) { try { go(data.redirect_url) } catch (e) { show(h('p', {}, e.message)) } return }
  const good = okHost(data.redirect_uri);
  const answer = kind => busy(async () => {
    const r = await sb.auth.oauth[kind](id, { skipBrowserRedirect: true });
    if (r.error) throw r.error;
    if (good) go(r.data.redirect_url); else show(h('p', {}, t('cBadHost')));
  });
  show(h('h1', {}, t('cTitle')), h('div', { className: 'card' },
    h('p', {}, h('b', {}, t('cApp') + ': '), data.client.name || '-'),
    h('p', {}, h('b', {}, t('cTo') + ': '), (() => { try { return new URL(data.redirect_uri).host } catch { return data.redirect_uri } })()),
    h('p', {}, h('b', {}, t('cAs') + ': '), user.email)),
    h('p', {}, good ? t('cBody') : t('cBadHost')),
    h('div', { className: 'row' }, good && h('button', { onclick: answer('approveAuthorization') }, t('allow')),
      h('button', { className: 'ghost', onclick: answer('denyAuthorization') }, t('deny'))));
}
const denied = e => show(h('h1', {}, 'Innovation-KANAAN MCP'),
  e.code === '42501' ? h('p', {}, t('notInvited')) : h('p', {}, t('fail') + ': ' + e.message), h('p', { className: 'sub' }, user.email),
  h('button', { className: 'ghost', onclick: () => draw() }, t('retry')));

// ---- 프로젝트 보기 ----
function viewer(box, f, space) {
  const x = h('button', { className: 'ghost', onclick: () => box.replaceChildren() }, t('close'));
  const head = h('div', { className: 'row' }, h('b', { className: 'grow' }, `${f.path} · v${f.version}`), x);
  if (!/\.html?$/i.test(f.path)) return box.replaceChildren(head, h('pre', {}, f.content));
  // 직원이 만든 화면은 로그인 정보와 외부 통신이 차단된 틀 안에서만 연다
  box.replaceChildren(head, frame(f.content, space, f.path));
}
// 격리 틀을 만들고, 그 안의 페이지가 요청한 DB 작업을 이 프로젝트로만 대신 처리한다
function frame(html, space, title, me = user.email.split('@')[0]) {
  const fr = h('iframe', { title, src: root + 'preview.html' }); fr.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-downloads');
  const box = 'kmcp-ls-' + user.id + '-' + space, ops = {
    list: (table, o = {}) => rpc('find_rows', { p_space: space, p_table: table, p_filter: o.filter || {}, p_sort: o.sort || null, p_limit: o.limit ?? 100, p_offset: o.offset || 0 }),
    add: (table, rows) => rpc('add_rows', { p_space: space, p_table: table, p_rows: rows }),
    update: (table, id, c) => rpc('change_row', { p_space: space, p_table: table, p_id: id, p_changes: c }),
    remove: (table, id) => rpc('remove_rows', { p_space: space, p_table: table, p_ids: [].concat(id) }),
    tables: () => rpc('list_tables', { p_space: space }) };
  let port;
  const ready = e => {
    if (!fr.isConnected && port) return removeEventListener('message', ready);
    if (e.source === fr.contentWindow && e.data === 'active') { if (user) mark(); return }
    if (e.source !== fr.contentWindow || e.data !== 'preview-ready') return;
    port?.close(); const ch = new MessageChannel(); port = ch.port1;
    port.onmessage = async ({ data: { id, op, args } }) => {
      if (op === 'ls') { const v = JSON.stringify(args[0]); if (v.length < 200000) try { store.setItem(box, v) } catch {} return }
      try { if (!Object.hasOwn(ops, op)) throw new Error('unknown'); ch.port1.postMessage({ id, value: await ops[op](...args) }) }
      catch (x) { ch.port1.postMessage({ id, error: String(x.message || x) }) }
    };
    let ls = {}; try { ls = JSON.parse(store.getItem(box) || '{}') } catch {}
    fr.contentWindow.postMessage({ html, ls, me }, '*', [ch.port2]);
  };
  addEventListener('message', ready); return fr;
}
const pageUrl = slug => new URL(root + 'app?p=' + slug, location.href).href;
function testers(id, list) {
  const box = h('div'), draw = l => box.replaceChildren(h('h2', {}, t('testers')), h('p', { className: 'sub' }, t('testersHelp')),
    ...l.map(p => h('div', { className: 'item row' }, h('span', { className: 'grow' }, p.email, p.name && h('span', { className: 'sub' }, ' ' + p.name)), !p.active && h('span', { className: 'tag' }, t('blocked')),
      h('button', { className: 'bad', onclick: busy(async () => { if (!confirm(t('removeAsk') + '\n' + p.email)) return; await rpc('remove_tester', { p_space: id, p_email: p.email }); draw(await rpc('list_testers', { p_space: id })) }) }, t('remove')))),
    h('form', { onsubmit: busy(async e => { const f = e.target.elements; await rpc('add_tester', { p_space: id, p_email: f.m.value, p_name: f.n.value }); draw(await rpc('list_testers', { p_space: id })); toast(t('invited')) }) },
      h('div', { className: 'row' }, h('input', { name: 'm', type: 'email', required: true, placeholder: t('gmail'), 'aria-label': t('gmail') }), h('input', { name: 'n', maxLength: 80, placeholder: t('name'), 'aria-label': t('name') }), h('button', {}, t('invite')))));
  draw(list); return box;
}
async function spaceBody(id, test) {
  const [files, revs, notes, people] = await Promise.all([rpc('list_files', { p_space: id }), rpc('read_feedback', { p_space: id }), rpc('read_comments', { p_space: id }), test?.can_invite ? rpc('list_testers', { p_space: id }) : null]);
  const box = h('div'), url = test?.published && pageUrl(test.slug);
  return [h('h2', {}, t('testPage')), url ? h('div', { className: 'row' }, h('a', { className: 'grow', href: url, target: '_blank', rel: 'noopener' }, url), h('button', { className: 'ghost', onclick: busy(async () => { await navigator.clipboard.writeText(url); toast(t('copied')) }) }, t('copy'))) : h('p', { className: 'sub' }, t('notPublished')),
    people && testers(id, people),
    h('h2', {}, t('notes')), notes.length ? notes.map(c => h('div', { className: 'item' }, h('div', { className: 'sub' }, `${c.from} · ${when(c.created_at)}` + (c.page_version ? ` · v${c.page_version}` : '')), h('p', {}, c.body))) : h('p', { className: 'sub' }, t('noNotes')),
    h('h2', {}, t('files')), files.length ? files.map(f => h('div', { className: 'item row' },
      h('div', { className: 'grow' }, f.path, h('div', { className: 'sub' }, `v${f.version} · ${kb(f.bytes)} · ${when(f.updated_at)} · ${f.author}`)),
      f.removed ? h('span', { className: 'tag' }, t('removed')) : h('button', { className: 'ghost', onclick: busy(async () => { viewer(box, await rpc('read_file', { p_space: id, p_path: f.path }), id); box.scrollIntoView({ block: 'nearest' }) }) }, t('view'))))
      : h('p', { className: 'sub' }, t('noFiles')), box,
    h('h2', {}, t('feedback')), revs.length ? revs.map(r => h('div', { className: 'item' },
      h('div', { className: 'row' }, h('span', { className: 'tag' }, t('s_' + r.status)), h('span', { className: 'sub' }, when(r.created_at))),
      r.message && h('p', {}, r.message), r.reply && h('p', {}, h('b', {}, '↳ '), r.reply))) : h('p', { className: 'sub' }, t('noReviews'))];
}
// 이름을 보여 주고 한 번 더 확인한 뒤 지움 표시한다
const removeBtn = s => h('button', { className: 'bad', onclick: busy(async () => { if (!confirm(`"${s.name}"\n\n${t('delAsk')}`)) return; await rpc('remove_project', { p_space: s.space_id, p_confirm_name: s.name }); await home(); toast(t('delDone')) }) }, t('delProject'));
const removedList = l => l.length > 0 && [h('h2', {}, t('delList')), h('section', { className: 'card' }, l.map(s => h('div', { className: 'item row' },
  h('div', { className: 'grow' }, s.name, h('div', { className: 'sub' }, `${t('delBy')}: ${s.removed_by} · ${when(s.removed_at)}`), h('div', { className: 'sub' }, `${t('delUntil')}: ${when(s.restore_until)}`)),
  h('button', { className: 'ghost', onclick: busy(async () => { await rpc('restore_project', { p_space: s.space_id }); await home(); toast(t('restored')) }) }, t('restore')))))];
const spaceCard = (s, test) => { const body = h('div'); let on = false;
  const role = { '담당자': 'owner', '참여자': 'member' }[s.role] || 'admin';
  const b = h('button', { className: 'ghost', onclick: busy(async () => { if (on) body.replaceChildren(); else body.replaceChildren(...(await spaceBody(s.space_id, test)).flat().filter(Boolean), ...(role === 'owner' ? [h('p', {}, removeBtn(s))] : [])); on = !on; b.textContent = t(on ? 'close' : 'open') }) }, t('open'));
  return h('section', { className: 'card' }, h('div', { className: 'row' }, h('div', { className: 'grow' }, h('h3', {}, s.name), s.description && h('p', { className: 'sub' }, s.description)), h('span', { className: 'tag' }, t(role)), b), body) };
async function home() {
  let spaces, tests, make, gone; try { [spaces, tests, make, gone] = await Promise.all([rpc('my_spaces'), rpc('my_tests'), rpc('create_status').catch(() => null), rpc('removed_projects').catch(() => [])]) } catch (e) { return denied(e) }
  const mine = tests.filter(x => x.tester);
  let ov = null; try { ov = await rpc('admin_overview'); ov.testers = await rpc('admin_testers').catch(() => null) } catch (e) { if (e.code !== '42501') toast(e.message) }
  show(ov && admin(ov), mine.length > 0 && [h('h2', {}, t('toTest')), ...mine.map(x => h('section', { className: 'card row' }, h('div', { className: 'grow' }, h('h3', {}, x.name), x.description && h('p', { className: 'sub' }, x.description)),
      x.published ? h('a', { className: 'btn', href: pageUrl(x.slug) }, t('open')) : h('span', { className: 'tag' }, t('notReady'))))],
    (spaces.length > 0 || !mine.length) && [h('h2', {}, t('projects')), ...(spaces.length ? spaces.map(s => spaceCard(s, tests.find(x => x.space_id === s.space_id))) : [h('p', {}, t('none'))])],
    !ov && make?.allowed && [h('h2', {}, t('newProject')), make.used >= make.max ? h('p', { className: 'sub' }, t('newFull') + ` (${make.used}/${make.max})`) : h('form', { className: 'card', onsubmit: busy(async e => { const f = e.target.elements; await rpc('create_project', { p_name: f.n.value, p_description: f.d.value }); await home() }) },
      h('label', { htmlFor: 'cn' }, t('projectName')), h('input', { id: 'cn', name: 'n', required: true, maxLength: 80 }), h('label', { htmlFor: 'cd' }, t('projectDesc')), h('input', { id: 'cd', name: 'd', maxLength: 500 }), h('p', {}, h('button', {}, t('create'))))], removedList(gone));
}

// ---- 테스트 페이지 실행 ----
async function run() {
  const slug = new URLSearchParams(location.search).get('p') || '';
  let d; try { d = await rpc('open_page', { p_slug: slug }) } catch (e) {
    if (e.code !== '42501') throw e;
    return show(h('h1', {}, t('testPage')), h('p', {}, t('notTester')), h('p', { className: 'sub' }, user.email), h('button', { className: 'ghost', onclick: () => draw() }, t('retry')));
  }
  document.title = d.name;
  if (!d.published) return show(h('h1', {}, d.name), h('p', {}, t('notReady')), h('button', { className: 'ghost', onclick: () => draw() }, t('retry')));
  const say = h('textarea', { rows: 3, maxLength: 2000, required: true, 'aria-label': t('comment') });
  const form = h('form', { hidden: true, onsubmit: busy(async () => { await rpc('send_comment', { p_space: d.space_id, p_body: say.value }); say.value = ''; form.hidden = true; toast(t('sent')) }) }, say, h('div', { className: 'row' }, h('button', {}, t('send')), h('button', { type: 'button', className: 'ghost', onclick: () => { form.hidden = true } }, t('close'))));
  show(h('div', { className: 'bar row' }, h('b', { className: 'grow' }, d.name), h('span', { className: 'tag' }, t('noPw')), h('button', { className: 'ghost', onclick: () => { form.hidden = false; say.focus() } }, t('comment'))), form, frame(d.content, d.space_id, d.name, d.me));
}

// ---- 관리자 (한국어) ----
const stale = p => !p.is_admin && p.active && 'last_seen' in p && Date.now() - new Date(p.last_seen || p.created_at) > 90 * 864e5;
const ACT = { save: '파일 저장', edit: '파일 수정', restore: '버전 복구', remove: '파일 지움', define_table: '표 만들기·변경', remove_table: '표 지움', row_add: '데이터 넣기', row_change: '데이터 수정', row_remove: '데이터 지움', publish_page: '페이지 게시', unpublish_page: '게시 중단', comment: '의견 남김',
  request_review: '검토 요청', add_tester: '테스트 직원 초대', remove_tester: '테스트 직원 제거', create_project: '프로젝트 만들기', remove_project: '프로젝트 삭제', restore_project: '프로젝트 복구', purge_project: '프로젝트 비움', denied: '⚠ 거절됨', reset: '초기화', admin_create_space: '프로젝트 만들기', admin_set_space_active: '프로젝트 열기·닫기',
  admin_add_member: '구성원 추가', admin_remove_member: '구성원 제외', admin_set_person_active: '접속 막기·허용', admin_answer_review: '검토 답변', admin_save_rule: '규칙 변경', admin_set_creator: '만들기 권한 변경', admin_export: '백업 내려받기' };
function records() {
  const box = h('div'), more = h('button', { className: 'ghost' }, '더 보기'); let last = null, only = null;
  const load = async first => { const l = await rpc('admin_activity', { p_before: first ? null : last, p_only: only }); if (first) box.replaceChildren(); last = l.at(-1)?.id ?? last; more.hidden = l.length < 50;
    if (first && !l.length) box.append(h('p', { className: 'sub' }, '기록이 없습니다.'));
    box.append(...l.map(a => h('div', { className: 'item' }, h('div', { className: 'row' }, h('b', { className: 'grow' }, ACT[a.action] || a.action), h('span', { className: 'sub' }, when(a.at))), h('div', { className: 'sub' }, [a.email, a.project, a.detail].filter(Boolean).join(' · '))))) };
  more.onclick = busy(() => load(false)); more.hidden = true;
  return h('section', { className: 'card' }, h('div', { className: 'row' }, [['전체', null], ['거절된 시도', 'denied'], ['사람 초대·제거', 'people']].map(([n, k]) => h('button', { className: 'ghost', onclick: busy(() => { only = k; return load(true) }) }, n))), box, more);
}

function admin(ov) {
  const act = fn => busy(async e => { await fn(e); await home(); toast('저장했습니다.') });
  const name = id => ov.spaces.find(s => s.space_id === id)?.name || '';
  const val = (e, n) => e.target.elements[n].value.trim();
  const live = ov.spaces.filter(s => s.active);
  return [h('h1', {}, '관리자'),
    h('h2', {}, `검토 대기 ${ov.open_reviews.length}건`),
    ov.open_reviews.map(r => { const reply = h('textarea', { rows: 3, id: 'rv' + r.id }); const box = h('div');
      const go = st => act(async () => { if (st !== 'approved' && !reply.value.trim()) throw new Error('의견을 적어 주세요.'); await rpc('admin_answer_review', { p_review: r.id, p_status: st, p_reply: reply.value.trim() }) });
      return h('section', { className: 'card' }, h('h3', {}, name(r.space_id)), h('p', { className: 'sub' }, `${r.requested_by} · ${when(r.created_at)}`), r.message && h('p', {}, r.message),
        h('div', { className: 'row' }, Object.entries(r.snapshot).map(([p, v]) => h('button', { className: 'ghost', onclick: busy(async () => viewer(box, await rpc('read_file', { p_space: r.space_id, p_path: p, p_version: v }), r.space_id)) }, `${p} v${v}`))), box,
        h('label', { htmlFor: 'rv' + r.id }, '의견'), reply,
        h('div', { className: 'row' }, h('button', { onclick: go('approved') }, '채택'), h('button', { className: 'ghost', onclick: go('changes') }, '수정 요청'), h('button', { className: 'ghost', onclick: go('rejected') }, '보류'))) }),
    h('h2', {}, '새 프로젝트'),
    h('form', { className: 'card', onsubmit: act(e => rpc('admin_create_space', { p_name: val(e, 'n'), p_description: val(e, 'd') })) },
      h('label', { htmlFor: 'n' }, '이름'), h('input', { id: 'n', name: 'n', required: true, maxLength: 80 }), h('label', { htmlFor: 'd' }, '설명'), h('input', { id: 'd', name: 'd' }), h('p', {}, h('button', {}, '만들기'))),
    [h('h2', {}, 'Claude로 만들 사람 초대'), h('form', { className: 'card', onsubmit: act(e => val(e, 's') ? rpc('admin_add_member', { p_space: val(e, 's'), p_email: val(e, 'm'), p_name: val(e, 'pn'), p_role: val(e, 'r') }) : rpc('admin_set_creator', { p_email: val(e, 'm'), p_name: val(e, 'pn'), p_allowed: true })) },
      h('label', { htmlFor: 's' }, '프로젝트'), h('select', { id: 's', name: 's' }, h('option', { value: '' }, '프로젝트 없이 초대 (본인이 만듦)'), live.map(s => h('option', { value: s.space_id }, s.name))),
      h('label', { htmlFor: 'm' }, '구글 계정 메일'), h('input', { id: 'm', name: 'm', type: 'email', required: true }), h('label', { htmlFor: 'pn' }, '이름'), h('input', { id: 'pn', name: 'pn' }),
      h('label', { htmlFor: 'r' }, '역할'), h('select', { id: 'r', name: 'r' }, h('option', { value: 'owner' }, '담당자'), h('option', { value: 'member' }, '참여자')), h('p', { className: 'sub' }, '역할은 프로젝트를 골랐을 때만 적용됩니다.'), h('p', {}, h('button', {}, '초대')))],
    h('h2', {}, '프로젝트와 구성원'),
    ov.spaces.map(s => h('section', { className: 'card' }, h('div', { className: 'row' }, h('div', { className: 'grow' }, h('h3', {}, s.name), h('div', { className: 'sub' }, `${kb(s.bytes)} 사용${s.active ? '' : ' · 닫힘'}`)),
        h('button', { className: 'ghost', onclick: act(async () => { if (s.active && !confirm(`"${s.name}" 프로젝트를 닫을까요? 자료는 남고 구성원은 들어올 수 없습니다.`)) throw new Error('취소했습니다.'); await rpc('admin_set_space_active', { p_space: s.space_id, p_active: !s.active }) }) }, s.active ? '닫기' : '다시 열기'), removeBtn(s)),
      s.members.map(m => h('div', { className: 'item row' }, h('span', { className: 'grow' }, m.email), h('span', { className: 'tag' }, m.role === 'owner' ? '담당자' : '참여자'),
        h('button', { className: 'bad', onclick: act(async () => { if (!confirm(`${m.email}을(를) 이 프로젝트에서 뺄까요?`)) throw new Error('취소했습니다.'); await rpc('admin_remove_member', { p_space: s.space_id, p_email: m.email }) }) }, '빼기'))),
      (ov.testers || []).filter(x => x.space_id === s.space_id).map(x => h('div', { className: 'item row' }, h('div', { className: 'grow' }, x.email, x.name && h('span', { className: 'sub' }, ' ' + x.name), h('div', { className: 'sub' }, `초대: ${x.added_by} · ${when(x.added_at)}`)), h('span', { className: 'tag' }, '테스트 직원'),
        h('button', { className: 'bad', onclick: act(async () => { if (!confirm(`${x.email}을(를) 이 테스트에서 뺄까요?`)) throw new Error('취소했습니다.'); await rpc('remove_tester', { p_space: s.space_id, p_email: x.email }) }) }, '빼기'))))),
    h('h2', {}, '초대한 사람'),
    h('section', { className: 'card' }, ov.people.map(p => h('div', { className: 'item row person' }, h('span', { className: 'grow' }, p.email, p.name && h('span', { className: 'sub' }, ' ' + p.name), 'last_seen' in p && h('div', { className: 'sub' }, p.last_seen ? `마지막 사용: ${when(p.last_seen)}` : '아직 사용하지 않음')), stale(p) && h('span', { className: 'tag warn' }, '90일 이상 미사용'), p.is_admin ? h('span', { className: 'tag' }, '관리자') : [h('button', { className: 'ghost', onclick: act(() => rpc('admin_set_creator', { p_email: p.email, p_name: '', p_allowed: !p.can_create })) }, p.can_create ? '만들기 권한 끄기' : '만들기 권한 켜기'),
      h('button', { className: p.active ? 'bad' : 'ghost', onclick: act(async () => { if (p.active && !confirm(`${p.email}의 접속을 막을까요?`)) throw new Error('취소했습니다.'); await rpc('admin_set_person_active', { p_email: p.email, p_active: !p.active }) }) }, p.active ? '접속 막기' : '다시 허용')]))),
    ov.testers && [h('h2', {}, '사용 기록'), records(), h('h2', {}, '백업'), h('section', { className: 'card' }, h('p', { className: 'sub' }, '모든 프로젝트의 표, 데이터, 현재 파일, 의견을 JSON 파일 하나로 내려받습니다. 자동 백업이 없으니 주 1회를 권합니다.'),
      h('button', { onclick: busy(async () => { const out = { saved_at: new Date().toISOString(), people: ov.people, projects: [] }; for (const s of ov.spaces) out.projects.push(await rpc('admin_export', { p_space: s.space_id }));
        const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' })), download: `innovation-kanaan-mcp-${new Date().toISOString().slice(0, 10)}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); toast('내려받았습니다. 메일 주소가 들어 있으니 안전한 곳에 보관하세요.') }) }, '전체 내려받기'))]].flat(2);
}

async function draw() {
  document.documentElement.lang = lang; $('out').textContent = t('logout'); $('out').hidden = !user; $('who').textContent = user?.email || '';
  if (!user) return login();
  show(h('p', {}, t('loading')));
  try { await (page === 'consent' ? consent() : page === 'run' ? run() : home()) } catch (e) { show(h('p', {}, t('fail') + ': ' + e.message), h('button', { onclick: () => draw() }, t('retry'))) }
}
(async () => {
  const q = new URLSearchParams(location.search), h2 = new URLSearchParams(location.hash.slice(1));
  const err = q.get('error_description') || h2.get('error_description');
  const { data } = await sb.auth.getSession(); user = data.session?.user || null;
  const back = user && seen() && Date.now() - seen() >= IDLE && !q.has('code'); if (user && !back) { lastMark = 0; mark() }
  const slug = q.get('p');
  if (page === 'home' && (location.search || location.hash)) history.replaceState(null, '', location.pathname);
  if (page === 'run' && (q.size > 1 || location.hash)) history.replaceState(null, '', location.pathname + (slug ? '?p=' + encodeURIComponent(slug) : ''));
  if (back) await idleOut(); else await draw(); if (err) toast(err);
})();
})();
