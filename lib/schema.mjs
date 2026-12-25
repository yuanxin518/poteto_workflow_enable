const LAYERS = new Set(['architecture', 'types', 'tests', 'docs']);
const ID_RE = /^R\d+\.\d+$/;
const CHECK_ID_RE = /^[a-z0-9-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);

function checkDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function validateRules(obj) {
  const errors = [];
  const at = (p) => `rules.json ${p}`;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [at('根节点必须是对象')];
  if (obj.schemaVersion !== 1) errors.push(at('schemaVersion 必须为 1'));
  if (!Array.isArray(obj.rules) || obj.rules.length === 0) {
    errors.push(at('rules 必须是非空数组'));
    return errors;
  }
  const seen = new Set();
  obj.rules.forEach((r, i) => {
    const p = at(`rules[${i}]`);
    if (!r || typeof r !== 'object') {
      errors.push(`${p} 必须是对象`);
      return;
    }
    if (typeof r.id !== 'string' || !ID_RE.test(r.id)) errors.push(`${p}.id 必须匹配 R<数字>.<数字>`);
    else if (seen.has(r.id)) errors.push(`${p}.id 重复: ${r.id}`);
    else seen.add(r.id);
    if (typeof r.article !== 'string' || !/^\d{2}$/.test(r.article)) errors.push(`${p}.article 必须是两位文章编号`);
    if (!nonEmpty(r.title) || r.title.length > 80) errors.push(`${p}.title 必须是 1..80 字符的非空字符串`);
    if (!nonEmpty(r.requirement) || r.requirement.length > 200) errors.push(`${p}.requirement 必须是 1..200 字符的非空字符串`);
    if (!LAYERS.has(r.layer)) errors.push(`${p}.layer 必须是 architecture|types|tests|docs 之一`);
    if (!Array.isArray(r.enforcedBy) || r.enforcedBy.length === 0) errors.push(`${p}.enforcedBy 必须是非空数组`);
    else {
      r.enforcedBy.forEach((id, j) => {
        if (typeof id !== 'string' || !CHECK_ID_RE.test(id)) errors.push(`${p}.enforcedBy[${j}] 必须是检查 id（小写字母、数字、连字符）`);
      });
      if (new Set(r.enforcedBy).size !== r.enforcedBy.length) errors.push(`${p}.enforcedBy 不得有重复项`);
    }
  });
  return errors;
}

export function validateIteration(obj) {
  const errors = [];
  const at = (p) => `iteration ${p}`;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [at('根节点必须是对象')];
  if (obj.schemaVersion !== 1) errors.push(at('schemaVersion 必须为 1'));
  if (typeof obj.id !== 'string' || !/^\d{2}$/.test(obj.id)) errors.push(at('id 必须是两位数字字符串'));
  if (!isInt(obj.seq) || obj.seq < 1) errors.push(at('seq 必须是正整数'));
  else if (typeof obj.id === 'string' && obj.seq !== Number(obj.id)) errors.push(at('seq 必须等于 id 的数值'));
  if (typeof obj.slug !== 'string' || !/^[a-z0-9-]+$/.test(obj.slug)) errors.push(at('slug 必须是小写字母数字连字符'));
  if (!nonEmpty(obj.title)) errors.push(at('title 必填'));
  if (!checkDate(obj.date)) errors.push(at('date 必须是有效 YYYY-MM-DD'));
  const intent = obj.intent;
  if (!intent || typeof intent !== 'object' || Array.isArray(intent)) errors.push(at('intent 必须是对象'));
  else {
    if (!nonEmpty(intent.restatement)) errors.push(at('intent.restatement 必填'));
    if (!nonEmpty(intent.goal)) errors.push(at('intent.goal 必填'));
    for (const key of ['acceptance', 'nonGoals']) {
      if (!Array.isArray(intent[key]) || intent[key].length === 0 || !intent[key].every(nonEmpty)) {
        errors.push(at(`intent.${key} 必须是非空字符串数组`));
      }
    }
  }
  for (const key of ['changes']) {
    if (!Array.isArray(obj[key]) || obj[key].length === 0 || !obj[key].every(nonEmpty)) errors.push(at(`${key} 必须是非空字符串数组`));
  }
  if (!Array.isArray(obj.proof) || obj.proof.length === 0) errors.push(at('proof 必须是非空数组'));
  else {
    obj.proof.forEach((p, i) => {
      if (!p || typeof p !== 'object') {
        errors.push(at(`proof[${i}] 必须是对象`));
        return;
      }
      if (!nonEmpty(p.command)) errors.push(at(`proof[${i}].command 必填`));
      if (!nonEmpty(p.result)) errors.push(at(`proof[${i}].result 必填`));
      if (p.evidence !== undefined && !nonEmpty(p.evidence)) errors.push(at(`proof[${i}].evidence 不能为空`));
    });
  }
  const o = obj.outcome;
  if (!o || typeof o !== 'object' || Array.isArray(o)) errors.push(at('outcome 必须是对象'));
  else {
    if (!['pass', 'fail'].includes(o.result)) errors.push(at('outcome.result 必须是 pass|fail'));
    for (const k of ['checksTotal', 'checksPassed', 'checksFailed', 'rulesTotal', 'rulesCovered']) {
      if (!isInt(o[k]) || o[k] < 0) errors.push(at(`outcome.${k} 必须是非负整数`));
    }
  }
  if (!nonEmpty(obj.next)) errors.push(at('next 必填'));
  return errors;
}

export function validateLessons(text) {
  const items = [];
  const errors = [];
  const lines = String(text)
    .split(/\r?\n/)
    .map((l, i) => [i + 1, l.trim()])
    .filter(([, l]) => l.length > 0);
  if (lines.length === 0) errors.push('lessons.jsonl 不能为空');
  for (const [n, line] of lines) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      errors.push(`lessons.jsonl 第 ${n} 行不是合法 JSON`);
      continue;
    }
    const p = `lessons.jsonl 第 ${n} 行`;
    if (!nonEmpty(obj.class)) errors.push(`${p}.class 必填`);
    if (!isInt(obj.occurrences) || obj.occurrences < 1) errors.push(`${p}.occurrences 必须是 ≥1 的整数`);
    if (obj.enforcedBy !== undefined && (typeof obj.enforcedBy !== 'string' || !CHECK_ID_RE.test(obj.enforcedBy))) {
      errors.push(`${p}.enforcedBy 必须是检查 id 字符串`);
    }
    if (obj.firstSeen !== undefined && (typeof obj.firstSeen !== 'string' || !/^iter-\d{2}$/.test(obj.firstSeen))) {
      errors.push(`${p}.firstSeen 必须形如 iter-01`);
    }
    items.push(obj);
  }
  return { items, errors };
}

export function validateExceptions(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['exceptions.json 根节点必须是对象'];
  if (obj.schemaVersion !== 1) errors.push('exceptions.json schemaVersion 必须为 1');
  if (!Array.isArray(obj.exceptions)) {
    errors.push('exceptions.json exceptions 必须是数组');
    return errors;
  }
  obj.exceptions.forEach((e, i) => {
    const p = `exceptions.json exceptions[${i}]`;
    if (!e || typeof e !== 'object') {
      errors.push(`${p} 必须是对象`);
      return;
    }
    if (!nonEmpty(e.file)) errors.push(`${p}.file 必填`);
    if (!isInt(e.line) || e.line < 1) errors.push(`${p}.line 必须是 ≥1 的整数`);
    if (!nonEmpty(e.reason)) errors.push(`${p}.reason 必填`);
    if (!checkDate(e.expires)) errors.push(`${p}.expires 必须是有效 YYYY-MM-DD`);
    if (!nonEmpty(e.approvedBy)) errors.push(`${p}.approvedBy 必填`);
  });
  return errors;
}

export { checkDate };
