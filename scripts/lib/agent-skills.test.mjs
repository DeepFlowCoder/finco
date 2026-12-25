// Intent: rules that only some sessions need live as skills in .agents/skills/, and AGENTS.md keeps a pointer
// to each. Claude Code reads project skills only from .claude/skills/, so that folder is a relative link to
// .agents/skills/ (measured: Claude Code 2.1.348 lists every skill through the folder link). A skill no
// harness loads, or a pointer to a skill that does not exist, leaves a session without the rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKILLS = join(ROOT, ".agents", "skills");
const CLAUDE_SKILLS = join(ROOT, ".claude", "skills");
const AGENTS = readFileSync(join(ROOT, "AGENTS.md"), "utf8");

const entries = readdirSync(SKILLS, { withFileTypes: true });
const skillNames = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();

// The Agent Skills format: a lowercase hyphenated name of at most 64 characters, a description of at most 1024.
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split("\n")) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2].trim();
  }
  return fields;
}

test(".agents/skills/ holds only skill folders, each with a SKILL.md that names its folder and says when to use it", () => {
  assert.ok(skillNames.length > 0, ".agents/skills/ has no skill");
  const strays = entries.filter((e) => !e.isDirectory()).map((e) => e.name);
  assert.deepEqual(strays, [], `entries of .agents/skills/ that are not skill folders: ${strays.join(", ")}`);
  const faults = [];
  for (const name of skillNames) {
    const fields = frontmatter(readFileSync(join(SKILLS, name, "SKILL.md"), "utf8"));
    if (!fields) {
      faults.push(`${name}: SKILL.md does not open with a --- frontmatter block`);
      continue;
    }
    if (fields.name !== name) faults.push(`${name}: frontmatter name is "${fields.name}"`);
    if (!NAME.test(name) || name.length > 64) faults.push(`${name}: not a lowercase hyphenated name of 64 characters or fewer`);
    if (!fields.description) faults.push(`${name}: no description`);
    else if (fields.description.length > 1024) faults.push(`${name}: description over 1024 characters`);
  }
  assert.deepEqual(faults, []);
});

test(".claude/skills is a relative link to .agents/skills, so Claude Code loads every skill", () => {
  assert.ok(lstatSync(CLAUDE_SKILLS).isSymbolicLink(), ".claude/skills is not a link");
  assert.equal(readlinkSync(CLAUDE_SKILLS), "../.agents/skills");
  const unreached = skillNames.filter(
    (name) => realpathSync(join(CLAUDE_SKILLS, name, "SKILL.md")) !== realpathSync(join(SKILLS, name, "SKILL.md"))
  );
  assert.deepEqual(unreached, [], `skills .claude/skills does not reach: ${unreached.join(", ")}`);
});

test("AGENTS.md points to every skill, and every skill it points to exists", () => {
  const pointed = [...new Set([...AGENTS.matchAll(/\bskill `([^`\n]+)`/gi)].map((m) => m[1]))].sort();
  const broken = pointed.filter((name) => !skillNames.includes(name));
  assert.deepEqual(broken, [], `AGENTS.md points to skills that do not exist: ${broken.join(", ")}`);
  const unpointed = skillNames.filter((name) => !pointed.includes(name));
  assert.deepEqual(unpointed, [], `skills with no pointer in AGENTS.md: ${unpointed.join(", ")}`);
});
