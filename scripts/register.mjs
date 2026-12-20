// Refreshes the generated parts of RECORD_REGISTER.md from git: the step register and the full commit log.
// Run `npm run register` before each commit that changes code, then commit the register with the code.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../RECORD_REGISTER.md', import.meta.url);
const log = execFileSync('git', ['log', '--reverse', '--format=%h%x09%ad%x09%s', '--date=format-local:%Y-%m-%d %H:%M'], {
  encoding: 'utf8',
  env: { ...process.env, TZ: 'UTC' },
})
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => {
    const [hash, date, ...rest] = l.split('\t');
    return { hash, date, subject: rest.join('\t') };
  });

const cell = (s) => s.replace(/\|/g, '\\|');
const steps = [];
for (const c of log) {
  const m = /^Steps? (\d+)(?:-(\d+))?: (.*)$/.exec(c.subject);
  if (!m) continue;
  steps.push(`| ${m[2] ? `${m[1]}-${m[2]}` : m[1]} | ${cell(m[3])} | ${c.date} | ${c.hash} |`);
}
const stepTable = ['| Step | What | Date (UTC) | Commit |', '| --- | --- | --- | --- |', ...steps].join('\n');
const logTable = ['| Date (UTC) | Commit | Change |', '| --- | --- | --- |', ...log.map((c) => `| ${c.date} | ${c.hash} | ${cell(c.subject)} |`)].join('\n');

let text = readFileSync(FILE, 'utf8');
const put = (name, body) => {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(text)) throw new Error(`RECORD_REGISTER.md has no ${name} markers`);
  text = text.replace(re, `$1\n${body}\n$2`);
};
put('steps', stepTable);
put('commits', logTable);
writeFileSync(FILE, text);
console.log(`register: ${steps.length} step commits, ${log.length} commits`);
