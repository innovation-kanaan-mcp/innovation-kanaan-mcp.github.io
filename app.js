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
const show = (...x) => app.replaceChildren(...x.flat().filter(Boolean));
let timer; const toast = m => { $('toast').textContent = m; $('toast').className = 'on'; clearTimeout(timer); timer = setTimeout(() => $('toast').className = '', 5000) };
const when = s => new Date(s).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
const kb = n => n < 1024 ? n + ' B' : (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
const busy = fn => async e => { e.preventDefault?.(); const b = e.submitter || e.currentTarget; b.disabled = true;
  try { await fn(e) } catch (x) { toast(t('fail') + ': ' + (x.message || x)) } finally { b.disabled = false } };

if (window.top !== window.self) { show(h('p', {}, 'Blocked.')); return }          // 다른 사이트 안에 끼워 넣기 차단
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(KMCP.url)) { show(h('p', {}, t('setup'))); return }
const sb = supabase.createClient(KMCP.url, KMCP.key, { auth: { flowType: 'pkce', storageKey: 'kmcp-auth' } });
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data };
let user = null;

for (const c of codes) $('lang').append(h('option', { value: c, selected: c === lang }, LANGS[c]));
$('lang').onchange = e => { lang = e.target.value; store.setItem('kmcp-lang', lang); draw() };
$('out').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); user = null; draw() };

const login = () => show(h('h1', {}, page === 'consent' ? t('cTitle') : 'Kanaan MCP'), h('p', {}, t('intro')),
  h('button', { onclick: busy(async () => {
    const here = new URL(location.href), id = here.searchParams.get('authorization_id');
    here.hash = ''; here.search = id && page === 'consent' ? '?authorization_id=' + encodeURIComponent(id) : '';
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
const denied = e => show(h('h1', {}, 'Kanaan MCP'),
  e.code === '42501' ? h('p', {}, t('notInvited')) : h('p', {}, t('fail') + ': ' + e.message), h('p', { className: 'sub' }, user.email),
  h('button', { className: 'ghost', onclick: () => draw() }, t('retry')));

// ---- 프로젝트 보기 ----
function viewer(box, f) {
  const x = h('button', { className: 'ghost', onclick: () => box.replaceChildren() }, t('close'));
  const head = h('div', { className: 'row' }, h('b', { className: 'grow' }, `${f.path} · v${f.version}`), x);
  if (!/\.html?$/i.test(f.path)) return box.replaceChildren(head, h('pre', {}, f.content));
  // 직원이 만든 화면은 로그인 정보와 외부 통신이 차단된 틀 안에서만 연다
  const fr = h('iframe', { title: f.path, src: root + 'preview.html' }); fr.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
  const once = e => { if (e.source === fr.contentWindow && e.data === 'preview-ready') { removeEventListener('message', once); fr.contentWindow.postMessage({ html: f.content }, '*') } };
  addEventListener('message', once); box.replaceChildren(head, fr);
}
async function spaceBody(id) {
  const [files, revs] = await Promise.all([rpc('list_files', { p_space: id }), rpc('read_feedback', { p_space: id })]);
  const box = h('div');
  return [h('h2', {}, t('files')), files.length ? files.map(f => h('div', { className: 'item row' },
      h('div', { className: 'grow' }, f.path, h('div', { className: 'sub' }, `v${f.version} · ${kb(f.bytes)} · ${when(f.updated_at)} · ${f.author}`)),
      f.removed ? h('span', { className: 'tag' }, t('removed')) : h('button', { className: 'ghost', onclick: busy(async () => { viewer(box, await rpc('read_file', { p_space: id, p_path: f.path })); box.scrollIntoView({ block: 'nearest' }) }) }, t('view'))))
      : h('p', { className: 'sub' }, t('noFiles')), box,
    h('h2', {}, t('feedback')), revs.length ? revs.map(r => h('div', { className: 'item' },
      h('div', { className: 'row' }, h('span', { className: 'tag' }, t('s_' + r.status)), h('span', { className: 'sub' }, when(r.created_at))),
      r.message && h('p', {}, r.message), r.reply && h('p', {}, h('b', {}, '↳ '), r.reply))) : h('p', { className: 'sub' }, t('noReviews'))];
}
const spaceCard = s => { const body = h('div'); let on = false;
  const role = { '담당자': 'owner', '참여자': 'member' }[s.role] || 'admin';
  const b = h('button', { className: 'ghost', onclick: busy(async () => { if (on) body.replaceChildren(); else body.replaceChildren(...(await spaceBody(s.space_id)).flat().filter(Boolean)); on = !on; b.textContent = t(on ? 'close' : 'open') }) }, t('open'));
  return h('section', { className: 'card' }, h('div', { className: 'row' }, h('div', { className: 'grow' }, h('h3', {}, s.name), s.description && h('p', { className: 'sub' }, s.description)), h('span', { className: 'tag' }, t(role)), b), body) };
async function home() {
  let spaces; try { spaces = await rpc('my_spaces') } catch (e) { return denied(e) }
  let ov = null; try { ov = await rpc('admin_overview') } catch (e) { if (e.code !== '42501') toast(e.message) }
  show(ov && admin(ov), h('h2', {}, t('projects')), spaces.length ? spaces.map(spaceCard) : h('p', {}, t('none')));
}

// ---- 관리자 (한국어) ----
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
        h('div', { className: 'row' }, Object.entries(r.snapshot).map(([p, v]) => h('button', { className: 'ghost', onclick: busy(async () => viewer(box, await rpc('read_file', { p_space: r.space_id, p_path: p, p_version: v }))) }, `${p} v${v}`))), box,
        h('label', { htmlFor: 'rv' + r.id }, '의견'), reply,
        h('div', { className: 'row' }, h('button', { onclick: go('approved') }, '채택'), h('button', { className: 'ghost', onclick: go('changes') }, '수정 요청'), h('button', { className: 'ghost', onclick: go('rejected') }, '보류'))) }),
    h('h2', {}, '새 프로젝트'),
    h('form', { className: 'card', onsubmit: act(e => rpc('admin_create_space', { p_name: val(e, 'n'), p_description: val(e, 'd') })) },
      h('label', { htmlFor: 'n' }, '이름'), h('input', { id: 'n', name: 'n', required: true, maxLength: 80 }), h('label', { htmlFor: 'd' }, '설명'), h('input', { id: 'd', name: 'd' }), h('p', {}, h('button', {}, '만들기'))),
    live.length ? [h('h2', {}, '사람 초대'), h('form', { className: 'card', onsubmit: act(e => rpc('admin_add_member', { p_space: val(e, 's'), p_email: val(e, 'm'), p_name: val(e, 'pn'), p_role: val(e, 'r') })) },
      h('label', { htmlFor: 's' }, '프로젝트'), h('select', { id: 's', name: 's' }, live.map(s => h('option', { value: s.space_id }, s.name))),
      h('label', { htmlFor: 'm' }, '구글 계정 메일'), h('input', { id: 'm', name: 'm', type: 'email', required: true }), h('label', { htmlFor: 'pn' }, '이름'), h('input', { id: 'pn', name: 'pn' }),
      h('label', { htmlFor: 'r' }, '역할'), h('select', { id: 'r', name: 'r' }, h('option', { value: 'owner' }, '담당자'), h('option', { value: 'member' }, '참여자')), h('p', {}, h('button', {}, '초대')))] : [],
    h('h2', {}, '프로젝트와 구성원'),
    ov.spaces.map(s => h('section', { className: 'card' }, h('div', { className: 'row' }, h('div', { className: 'grow' }, h('h3', {}, s.name), h('div', { className: 'sub' }, `${kb(s.bytes)} 사용${s.active ? '' : ' · 닫힘'}`)),
        h('button', { className: 'ghost', onclick: act(async () => { if (s.active && !confirm(`"${s.name}" 프로젝트를 닫을까요? 자료는 남고 구성원은 들어올 수 없습니다.`)) throw new Error('취소했습니다.'); await rpc('admin_set_space_active', { p_space: s.space_id, p_active: !s.active }) }) }, s.active ? '닫기' : '다시 열기')),
      s.members.map(m => h('div', { className: 'item row' }, h('span', { className: 'grow' }, m.email), h('span', { className: 'tag' }, m.role === 'owner' ? '담당자' : '참여자'),
        h('button', { className: 'bad', onclick: act(async () => { if (!confirm(`${m.email}을(를) 이 프로젝트에서 뺄까요?`)) throw new Error('취소했습니다.'); await rpc('admin_remove_member', { p_space: s.space_id, p_email: m.email }) }) }, '빼기'))))),
    h('h2', {}, '초대한 사람'),
    h('section', { className: 'card' }, ov.people.map(p => h('div', { className: 'item row' }, h('span', { className: 'grow' }, p.email, p.name && h('span', { className: 'sub' }, ' ' + p.name)), p.is_admin ? h('span', { className: 'tag' }, '관리자')
      : h('button', { className: p.active ? 'bad' : 'ghost', onclick: act(async () => { if (p.active && !confirm(`${p.email}의 접속을 막을까요?`)) throw new Error('취소했습니다.'); await rpc('admin_set_person_active', { p_email: p.email, p_active: !p.active }) }) }, p.active ? '접속 막기' : '다시 허용'))))].flat(2);
}

async function draw() {
  document.documentElement.lang = lang; $('out').textContent = t('logout'); $('out').hidden = !user; $('who').textContent = user?.email || '';
  if (!user) return login();
  show(h('p', {}, t('loading')));
  try { await (page === 'consent' ? consent() : home()) } catch (e) { show(h('p', {}, t('fail') + ': ' + e.message), h('button', { onclick: () => draw() }, t('retry'))) }
}
(async () => {
  const q = new URLSearchParams(location.search), h2 = new URLSearchParams(location.hash.slice(1));
  const err = q.get('error_description') || h2.get('error_description');
  const { data } = await sb.auth.getSession(); user = data.session?.user || null;
  if (page === 'home' && (location.search || location.hash)) history.replaceState(null, '', location.pathname);
  await draw(); if (err) toast(err);
})();
})();
