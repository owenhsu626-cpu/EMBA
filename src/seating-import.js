import { groups } from './catalog.js';

const MAX_ROWS = 2500;
const text = (value) => typeof value === 'string' ? value.trim() : '';
const compact = (value) => text(value).normalize('NFKC').replace(/\s+/gu, '').toLowerCase();
const gradeKey = (value) => compact(value).replace(/[級屆]$/u, '');
const departmentNames = new Map(groups.flatMap((name) => [
  [compact(name), compact(name)],
  [compact(name.replace(/組$/u, '')), compact(name)],
]));
for (const [alias, full] of Object.entries({
  企管: '企業管理組', 財金: '財務金融組', 科健: '科技創新健康管理組',
  會管: '會計與管理決策組', 事經: '事業經營組', 企領: '企業領袖組',
})) {
  departmentNames.set(alias, compact(full));
  departmentNames.set(alias + '組', compact(full));
}
const groupKey = (value) => departmentNames.get(compact(value)) ?? compact(value);

function person(row, data) {
  return {
    id: row.id,
    name: text(data.name),
    grade: text(data.grade === '其他' ? data.gradeOther : data.grade),
    group: text(data.group === '其他' ? data.groupOther : data.group),
    table: row.table_number || '',
    revision: row.revision,
  };
}

function matchesIdentity(input, record) {
  return (!input.name || compact(input.name) === compact(record.name))
    && (!input.grade || gradeKey(input.grade) === gradeKey(record.grade))
    && (!input.group || groupKey(input.group) === groupKey(record.group));
}

function review(source, rows) {
  const byId = new Map();
  const byName = new Map();
  const participants = new Set();
  const changes = [];
  const matched = [];
  const missing = [];
  const issues = [];
  const byRegistration = new Map();
  for (const row of source) {
    const data = JSON.parse(row.data);
    const record = person(row, data);
    byId.set(compact(record.id), record);
    const name = compact(record.name);
    const namesakes = byName.get(name) || [];
    namesakes.push(record);
    byName.set(name, namesakes);
    if (Array.isArray(data.participants)) {
      for (const member of data.participants) participants.add(compact(member?.name));
    }
  }
  for (const row of rows) {
    const identity = {
      id: text(row?.id), name: text(row?.name), grade: text(row?.grade), group: text(row?.group),
      table: text(row?.table), line: row?.line,
    };
    const issue = (reason) => issues.push({ ...identity, reason });
    const key = compact(identity.name);
    const namesakes = key ? byName.get(key) || [] : [];
    let target;
    if (identity.id) {
      target = byId.get(compact(identity.id));
      if (target && !matchesIdentity(identity, target)) {
        issue('報名編號與姓名、級別或組別不符');
        continue;
      }
      if (!target && (namesakes.length || participants.has(key))) {
        issue('報名編號找不到，但已有同名資料，請核對');
        continue;
      }
    } else if (identity.name) {
      const candidates = namesakes.filter((record) => matchesIdentity(identity, record));
      if (candidates.length > 1) {
        issue('有多筆相符報名，請填寫報名編號');
        continue;
      }
      target = candidates[0];
      if (!target && namesakes.length) {
        issue('有同名報名，但級別或組別不符');
        continue;
      }
      if (!target && participants.has(key)) {
        issue('姓名在認桌成員名單中，請核對其座位');
        continue;
      }
    } else {
      issue('請填寫姓名或報名編號');
      continue;
    }
    if (!target) {
      missing.push(identity);
      continue;
    }
    if (!identity.table || identity.table.length > 50) {
      issue(identity.table ? '桌次最多 50 個字元' : '桌次欄位空白');
      continue;
    }
    const assignments = byRegistration.get(target.id) || { target, entries: [] };
    assignments.entries.push(identity);
    byRegistration.set(target.id, assignments);
  }

  const newTables = new Map();
  for (const { target, entries } of byRegistration.values()) {
    const table = entries[0].table;
    if (entries.some((entry) => entry.table !== table)) {
      for (const entry of entries) issues.push({ ...entry, reason: '同一報名在檔案內有不同桌次' });
      continue;
    }
    newTables.set(target.id, table);
    const row = {
      id: target.id, name: target.name, grade: target.grade, group: target.group,
      table, previous: target.table, lines: entries.map((entry) => entry.line),
    };
    matched.push(row);
    if (target.table !== table) changes.push({ ...row, revision: target.revision });
  }

  const unseated = [...byId.values()].filter((record) => !(newTables.get(record.id) || record.table.trim()))
    .map(({ id, name, grade, group }) => ({ id, name, grade, group }));
  return { matched, missing, issues, unseated, changes };
}

const writeTargets = `
WITH incoming AS MATERIALIZED (
  SELECT json_extract(value,'$.id') AS id, json_extract(value,'$.table') AS next_table,
         json_extract(value,'$.previous') AS previous_table, json_extract(value,'$.revision') AS revision
  FROM json_each(?)
),
target_rows AS MATERIALIZED (
  SELECT i.* FROM incoming i JOIN registrations r
  ON r.id=i.id AND r.revision=i.revision AND r.table_number=i.previous_table
),
ready AS (
  SELECT (SELECT count(*) FROM target_rows)=(SELECT count(*) FROM incoming) AS ok
)`;

export async function seatingImport(req, env, actor, { body, fail, hash, json, now }) {
  const action = new URL(req.url).pathname.split('/').at(-1);
  if (req.method !== 'POST' || !['preview', 'apply'].includes(action)) fail('找不到此功能', 404);
  const input = await body(req);
  const source = input?.rows;
  if (!Array.isArray(source) || !source.length) fail('工作表沒有可比對的桌次資料');
  if (source.length > MAX_ROWS) fail('每次最多可匯入 2500 列');
  if (source.some((row) => !Number.isSafeInteger(row?.line) || row.line < 2)) fail('工作表列號不正確');
  const load = async () => (await env.DB.prepare(
    'SELECT id,data,table_number,revision FROM registrations ORDER BY created_at,id',
  ).all()).results;
  const { changes, ...plan } = review(await load(), source);
  const serialized = JSON.stringify(changes);
  const version = await hash(serialized);
  if (action === 'preview') return json({ ...plan, changed: changes.length, version });
  if (input.version !== version) fail('桌次或報名資料已更新，請重新比對後再儲存', 409);
  if (!changes.length) return json({ ...plan, changed: 0, updated: 0 });
  const time = now();
  const [, result] = await env.DB.batch([
    env.DB.prepare(writeTargets + `
      INSERT INTO audit(registration_id,actor,action,detail,created_at)
      SELECT id,?,'table-import',json_object('before',previous_table,'after',next_table),?
      FROM target_rows WHERE (SELECT ok FROM ready)`).bind(serialized, actor.email, time),
    env.DB.prepare(writeTargets + `
      UPDATE registrations SET table_number=target_rows.next_table,updated_at=?,revision=registrations.revision+1
      FROM target_rows WHERE registrations.id=target_rows.id AND (SELECT ok FROM ready)
      RETURNING id`).bind(serialized, time),
  ]);
  if (result.results.length !== changes.length) fail('桌次或報名資料已更新，請重新比對後再儲存', 409);
  const { changes: remaining, ...updated } = review(await load(), source);
  return json({ ...updated, changed: remaining.length, updated: result.results.length });
}
