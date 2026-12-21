#!/usr/bin/env node
// merge.mjs — run 스냅샷(runs/YYYY-MM-DD.json)을 data/*에 병합. 네트워크 없음, 결정론적.
// 사용: node collector/merge.mjs runs/2026-10-24.json
import fs from 'node:fs';
import path from 'node:path';
import { asEvidence, asStringArray } from './evidence.mjs';
import { dedupePostings, dedupeEvents, metaNote, isStaleDup } from './dedupe.mjs';

const repo = path.resolve(import.meta.dirname, '..');
// 사람 강제 병합 규칙(data/dedupe_overrides.json) — 매처가 못 잡는 중복을 오너 판단으로
// 합친다. 매일의 dedupe 재계산이 표시를 지우고 다시 그리므로, 강제 병합도 여기서
// 매번 재적용된다(멱등). 파일이 없으면 빈 규칙.
const loadOverrides = () => {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'dedupe_overrides.json'), 'utf8'));
    return { postings: o.postings || [], events: o.events || [] };
  } catch { return { postings: [], events: [] }; }
};
const overrides = loadOverrides();
const runPath = process.argv[2];
if (!runPath) { console.error('usage: node collector/merge.mjs runs/YYYY-MM-DD.json'); process.exit(2); }
const run = JSON.parse(fs.readFileSync(runPath, 'utf8'));
const date = run.date || path.basename(runPath, '.json');
const read = f => JSON.parse(fs.readFileSync(path.join(repo, 'data', f), 'utf8'));
// 반쪽 쓰기 방지(F5): 임시 파일에 쓴 뒤 바꿔치기한다 — 쓰기 도중 크래시로 data/*.json 이
// 잘린 채 남는 경로(changelog 반쪽 쓰기)를 원자적으로 막는다.
const write = (f, obj) => {
  const tmp = path.join(repo, 'data', `.${f}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, path.join(repo, 'data', f));
};
const dayDiff = (from, to) => Math.round((new Date(to) - new Date(from)) / 864e5);

// postings 의 evidence 는 { quote, field } 객체 배열, events 는 문자열 배열 (collector/evidence.mjs)
const QUOTE_OBJECTS = { quoteObjects: true };
const postingFields = inc => ({
  ...inc,
  evidence: asEvidence(inc.evidence, QUOTE_OBJECTS),
  positions: asStringArray(inc.positions),
  ...(inc.urls_research !== undefined ? { urls_research: asStringArray(inc.urls_research) } : {}),
  ...(inc.tags !== undefined ? { tags: asStringArray(inc.tags) } : {}),
});
// strings/단일 값 evidence 가 들어와도 저장 전에 배열로 — 원천 차단
const eventFields = inc => ({
  ...inc,
  evidence: asEvidence(inc.evidence),
  ...(inc.tags !== undefined ? { tags: asStringArray(inc.tags) } : {}),
});

// cadence 는 '아직 지나지 않은 가장 가까운 마감' 기준이다. 가장 이른 마감을 보면 접수(apply) 마감만
// 지나고 제출(submit) 마감이 남은 열린 이벤트가 archive_candidate 로 찍혀(2026-12-22 실측 9건,
// 제출 마감 4~5일 전 포함) 제출 임박에도 주간 재방문으로 밀린다. 마감이 전부 지났을 때만 보관 후보.
const cadence = (deadlines, today) => {
  const ds = deadlines.filter(Boolean).sort();
  if (!ds.length) return 'weekly';
  const next = ds.find((x) => x >= today);
  if (!next) return 'archive_candidate';
  const d = dayDiff(today, next);
  return d <= 14 ? 'daily' : 'weekly';
};
const S = { date, new_postings: [], policy_changed: [], deadline_changed: [], status_changed: [], new_events: [], event_status_changed: [], event_deadline_changed: [], updated_postings: 0, updated_events: 0, merged_postings: [], merged_events: [], checked: [], sources: run.sources || [], notes: run.notes || '' };

// run.checked — 이번 런에서 “확인했음”을 기록한 id 목록 [{id, via?, note?}].
// 위비티 배지 스윕·잡코리아 검색 노출 같은 리스트 기반 확인도 1회 확인으로 인정해
// last_checked 를 갱신한다(2026-11-21 개선: 확인 기록이 안 남아 open 38건 중 31건이
// 케이던스 초과로 보이던 거짓 경보 해소). via·note 는 감사용으로 run 파일에만 남는다.
const applyCheckedTo = (rows) => {
  const byId = new Map(rows.map(r => [r.id, r]));
  for (const c of run.checked || []) {
    const direct = byId.get(c.id);
    if (!direct) continue;                       // 다른 종류(postings/events)일 수 있다
    const target = resolveTarget(byId, c.id);    // 재등록 구 공고의 확인은 그 행 자체에 남는다
    if (target.last_checked !== date) { target.last_checked = date; S.checked.push(target.id); }
  }
};

// 병합 표시가 붙은 id 로 갱신이 들어오면 대표행에게 적용한다(merge 가 dedupe 를 매번
// 다시 계산하므로, 숨겨진 중복 행이 스크린 대표행보다 새로워지는 일을 막는다).
// 단, 재등록 구 공고는 제외다(2026-12-16): 마감일이 대표행보다 이른 그림자행은 '마감 후
// 새 gno·ix 로 재등록된 옛 공고'다. 구 공고로 들어오는 종결·구 마감일·evidence 를 대표행으로
// 흘리면 살아 있는 재등록 공고가 닫힌다 — 펜타시큐리티(11-28, D-58 생존), 룩캐스트 2건
// (12-08 오기록 → 12-16 발견, 8일간 오종결). 이 경우 갱신은 그림자행 자체에 남는다:
// 열린 대표행이 자기 소스의 다음 확인까지 늦게 닫히는 비용 < 살아 있는 공고가 닫히는 비용.
// 마감일이 같은 이중 게재(같은 공고 두 게시·교차 소스)는 기존대로 대표행으로 흐른다.
// 판정(isStaleDup)과 합산 제외 규칙은 dedupe.mjs 가 단일 공급원이다.
const resolveTarget = (byId, id) => {
  const direct = byId.get(id);
  if (!direct || !direct.merged_into) return direct;
  const rep = byId.get(direct.merged_into);
  if (!rep || isStaleDup(rep, direct)) return direct;
  return rep;
};
// 갱신이 재등록 구 공고(그림자행)에 머물렀는가 — 상태·마감·정책 변경을 대표행 몫으로
// 보고(changelog)하지 않고, history 에 왜 묵혔는지 남긴다.
const keptOnShadow = (byId, id, ex) => { const d = byId.get(id); return Boolean(d && d.merged_into && ex === d); };
const staleKept = [];

// 대표행 종결 전파(2026-12-01 매경 사고): 그림자행(merged_into)을 가진 대표행이
// closed/gone 되면 그림자행도 동기 종결한다 — 안 하면 다음 dedupe 재계산의 pickRep 가
// OPENISH 선호로 아직 open 인 그림자행을 새 대표로 뒤집어, 종료된 대회가 open 로
// 화면에 부활한다(매경 AI 광고공모전 111903↔112073 실측). history 에 근거를 남긴다.
const propagateClosure = (byId, ex, status, date) => {
  if (status !== 'closed' && status !== 'gone') return;
  for (const r of byId.values()) {
    if (r.merged_into !== ex.id) continue;
    if (!['open', 'upcoming', 'judging'].includes(r.status)) continue;   // 이미 종결 상태는 건드리지 않는다(soop 선례) — 위험은 open 그림자행뿐
    r.history = [...(r.history || []), { date, event: 'status_changed', from: r.status, to: status, note: `rep(${ex.id}) 종결 동기` }];
    r.status = status;
  }
};

// ---- postings ----
const postings = read('postings.json');
const pById = new Map(postings.map(p => [p.id, p]));
for (const inc of run.postings || []) {
  if (!inc.id) continue;
  const ex = resolveTarget(pById, inc.id);
  const shadowed = keptOnShadow(pById, inc.id, ex);
  const via = shadowed ? { note: '재등록 구공고 — 대표행 미전파' } : {};
  const fields = postingFields(inc);
  // 이중 게재(리다이렉트)로 마감이 대표행에 반영되면 그림자행도 같은 마감으로 맞춘다 —
  // 한쪽만 바뀐 날짜 차이를 다음 런이 재등록으로 오판해, 뒤따르는 진짜 종결을 막는 일 방지.
  const direct = pById.get(inc.id);
  if (direct && direct !== ex && inc.deadline) direct.deadline = inc.deadline;
  if (!ex) {
    pById.set(inc.id, { ...fields, first_seen: date, last_seen: date, last_checked: date,
      check_cadence: cadence([inc.deadline], date), review: inc.review || 'auto',
      history: [{ date, event: 'created', ai_policy: inc.ai_policy }] });
    S.new_postings.push(inc.id); continue;
  }
  const hist = [...(ex.history || [])];
  if (inc.ai_policy && inc.ai_policy !== ex.ai_policy) {
    hist.push({ date, event: 'policy_changed', from: ex.ai_policy, to: inc.ai_policy, evidence: fields.evidence[0]?.quote || '', ...via });
    ex.ai_policy = inc.ai_policy; if (!shadowed) S.policy_changed.push(ex.id);
  }
  if (inc.deadline && inc.deadline !== ex.deadline) {
    hist.push({ date, event: 'deadline_changed', from: ex.deadline, to: inc.deadline, ...via });
    ex.deadline = inc.deadline; if (!shadowed) S.deadline_changed.push(ex.id);
  }
  if (inc.status && inc.status !== ex.status) {
    hist.push({ date, event: 'status_changed', from: ex.status, to: inc.status, ...via });
    ex.status = inc.status;
    if (shadowed) staleKept.push(`${inc.id}(${ex.merged_into})`); else { S.status_changed.push(ex.id); propagateClosure(pById, ex, inc.status, date); }
  }
  ex.history = hist; ex.last_seen = date; ex.last_checked = date;
  if (fields.evidence.length) ex.evidence = fields.evidence;
  if (inc.positions !== undefined) ex.positions = fields.positions;
  if (inc.url) ex.url = inc.url;
  S.updated_postings++;
}
const mergedPostings = [...pById.values()];
// 기존 레코드에 남아 있는 문자열 evidence 도 이번 병합에서 배열로 정리한다(멱등)
for (const p of mergedPostings) {
  p.evidence = asEvidence(p.evidence, QUOTE_OBJECTS);
  p.positions = asStringArray(p.positions);
  if (p.urls_research !== undefined) p.urls_research = asStringArray(p.urls_research);
  if (p.tags !== undefined) p.tags = asStringArray(p.tags);
}
for (const p of mergedPostings) p.check_cadence = (p.status === 'closed' || p.status === 'gone' || p.status === 'no_hiring') ? 'none' : cadence([p.deadline], date);
// 교차 소스·재게시 중복 제거(스펙 1-2) — 병합 로직은 merge 안에 산다: 매일 루틴이 이 파일을 쓴다.
// changelog 에는 이번에 새로 붙은 병합 표시만 남긴다(F5): 이미 병합된 그룹이 매일
// '중복병합'으로 재기록되는 노이즈를 끊는다.
const newMerges = (rows, dedupe) => {
  const marksBefore = new Map(rows.map((r) => [r.id, r.merged_into || null]));
  const fresh = [];
  for (const g of dedupe(rows))
    for (const d of g.dups) if (marksBefore.get(d) !== g.rep) fresh.push(`${d}->${g.rep}`);
  return fresh;
};
S.merged_postings = newMerges(mergedPostings, rows => dedupePostings(rows, overrides.postings));
applyCheckedTo(mergedPostings);
write('postings.json', mergedPostings);

// ---- events ----
const events = read('events.json');
const eById = new Map(events.map(e => [e.id, e]));
for (const inc of run.events || []) {
  if (!inc.id) continue;
  const ex = resolveTarget(eById, inc.id);
  const shadowed = keptOnShadow(eById, inc.id, ex);
  const via = shadowed ? { note: '재등록 구공고 — 대표행 미전파' } : {};
  const fields = eventFields(inc);
  const direct = eById.get(inc.id);   // 이중 게재 마감 동기화(postings 와 같은 이유)
  if (direct && direct !== ex) for (const f of ['apply_deadline', 'submit_deadline']) if (inc[f]) direct[f] = inc[f];
  if (!ex) {
    eById.set(inc.id, { ...fields, first_seen: date, last_checked: date,
      check_cadence: cadence([inc.apply_deadline, inc.submit_deadline], date), review: inc.review || 'auto',
      history: [{ date, event: 'created', status: inc.status }] });
    S.new_events.push(inc.id); continue;
  }
  const hist = [...(ex.history || [])];
  if (inc.status && inc.status !== ex.status) {
    hist.push({ date, event: 'status_changed', from: ex.status, to: inc.status, ...via });
    ex.status = inc.status;
    if (shadowed) staleKept.push(`${inc.id}(${ex.merged_into})`); else { S.event_status_changed.push(ex.id); propagateClosure(eById, ex, inc.status, date); }
  }
  if (inc.hiring_link !== undefined && inc.hiring_link !== ex.hiring_link) {
    hist.push({ date, event: 'hiring_link_changed', from: ex.hiring_link, to: inc.hiring_link });
    ex.hiring_link = inc.hiring_link;
  }
  for (const f of ['apply_deadline', 'submit_deadline'])
    if (inc[f] && inc[f] !== ex[f]) {
      hist.push({ date, event: 'deadline_changed', field: f, from: ex[f], to: inc[f], ...via });
      ex[f] = inc[f]; if (!shadowed) S.event_deadline_changed.push(ex.id);
    }
  for (const f of ['result_date', 'prize', 'title', 'url'])
    if (inc[f] !== undefined && inc[f] !== null) ex[f] = inc[f];
  if (fields.evidence.length) ex.evidence = fields.evidence;
  ex.history = hist; ex.last_checked = date;
  S.updated_events++;
}
const mergedEvents = [...eById.values()];
for (const e of mergedEvents) e.evidence = asEvidence(e.evidence);   // 레거시 문자열 정리(멱등)
for (const e of mergedEvents) e.check_cadence = e.status === 'closed' ? 'none' : cadence([e.apply_deadline, e.submit_deadline], date);
S.merged_events = newMerges(mergedEvents, rows => dedupeEvents(rows, overrides.events));
applyCheckedTo(mergedEvents);
// checked id 정산 — 양쪽 어디에도 없는 id 는 경고만 남기고 넘긴다(타이포 허용, 커밋 잠금 아님)
{
  const known = new Set([...mergedPostings.map(r => r.id), ...mergedEvents.map(r => r.id)]);
  const unknown = (run.checked || []).filter(c => c && c.id && !known.has(c.id)).map(c => c.id);
  if (unknown.length) console.error(`merge: checked 미확인 id ${unknown.length}건 스킵 — ${unknown.join(', ')}`);
}
write('events.json', mergedEvents);
if (staleKept.length) console.error(`merge: 재등록 구공고 상태변경 ${staleKept.length}건 그림자행에 보관(대표행 미전파) — ${staleKept.join(', ')}`);

// ---- changelog / meta ----
const cl = read('changelog.json');
// 같은 날짜 재병합은 발견·변경 기록을 지우지 않는다(멱등) — 첫 병합의 new/changed 목록을 이어 받는다
const prevSameDay = cl.events.find(c => c.date === date) || null;
const unionIds = (prev, now) => [...new Set([...(prev || []), ...(now || [])])];
if (prevSameDay) {
  for (const f of ['new_postings', 'new_events', 'policy_changed', 'deadline_changed', 'status_changed', 'event_status_changed', 'event_deadline_changed', 'merged_postings', 'merged_events', 'checked'])
    S[f] = unionIds(prevSameDay[f], S[f]);
  // 카운터는 정보성 — 재실행이 첫 병합의 실측을 덮어쓰지 않게 한다
  S.updated_postings = prevSameDay.updated_postings ?? S.updated_postings;
  S.updated_events = prevSameDay.updated_events ?? S.updated_events;
  // sources·notes 는 같은 날 재병합에서 유실되지 않게 이어 받는다(F5) — 첫 런의 감사
  // 기록이 빈 run 파일의 재실행으로 지워지는 공백을 막는다.
  for (const s of prevSameDay.sources || [])
    if (!S.sources.some((x) => x.id === s.id)) S.sources.push(s);
  if (!S.notes && prevSameDay.notes) S.notes = prevSameDay.notes;
}
cl.events = cl.events.filter(c => c.date !== date);
cl.events.push({ date, ...S,
  summary: `+${S.new_postings.length}공고 +${S.new_events.length}이벤트 · 정책변경 ${S.policy_changed.length} · 상태변경 ${S.status_changed.length + S.event_status_changed.length} · 마감변경 ${S.deadline_changed.length + S.event_deadline_changed.length} · 중복병합 ${S.merged_postings.length + S.merged_events.length}` });
cl.events.sort((a, b) => a.date < b.date ? -1 : 1);
write('changelog.json', cl);

const meta = read('meta.json');
meta.last_run = date;
meta.counts = { platforms: meta.counts.platforms, postings: mergedPostings.length, news: meta.counts.news, events: mergedEvents.length };
meta.note = metaNote(date, meta.seed_date);   // 허위 상태 고침(스펙 1-3) — last_run 에서 파생
meta.events_breakdown = {
  status: Object.fromEntries([...new Set(mergedEvents.map(e => e.status))].map(s => [s, mergedEvents.filter(e => e.status === s).length])),
  hiring_link: mergedEvents.filter(e => e.hiring_link).length,
};
write('meta.json', meta);

console.log(JSON.stringify(S, null, 2));
