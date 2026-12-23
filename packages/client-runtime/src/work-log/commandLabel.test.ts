import { describe, expect, it } from "vite-plus/test";

import {
  commandDisplayText,
  commandHighlightLanguage,
  commandProgramName,
} from "./commandLabel.ts";

describe("commandProgramName", () => {
  it("strips a continuation after a quoted expansion", () => {
    expect(commandProgramName('x="$(echo \'"\')" \\\ngit status')).toBe("git");
  });

  it.each([
    ['bash -euo pipefail -c "ls -la"', "ls"],
    ["bash -oe pipefail -c 'git status'", "git"],
    ["bash -oO pipefail globstar -c 'git status'", "git"],
    ["bash -c -oe pipefail 'git status'", "git"],
    ["zsh -lc 'CI=1 env -u DEBUG sudo -u root vp test run'", "vp"],
    // regression: #9371 a multiline script whose later line re-quotes must still label its first program
    ["/bin/zsh -lc 'git status\nsed -n '\"'1,20p' apps/web/src/components/DiffPanel.tsx\"", "git"],
    ['powershell -NoP -exec bypass -c "git status"', "git"],
    ['powershell -Command ".venv\\Scripts\\python.exe -m pytest"', "python.exe"],
    ['cmd /c "node_modules\\.bin\\vitest run"', "vitest"],
    ["cmd /c node_modules\\.bin\\vitest.cmd run", "vitest.cmd"],
    // cmd strips the outer pair of doubled quotes, leaving the spaced path quoted
    ['cmd /s /c ""C:\\Program Files\\Git\\cmd\\git.exe" status"', "git.exe"],
    // one quoted pair cannot be told from an inline script: the first word is the program
    ['cmd /c "C:\\Python312\\python scripts\\build.bat"', "python"],
    // cmd reads a payload attached to /c or /k
    ['cmd /c"npm test"', "npm"],
    ["cmd.exe /s /Kgit status", "git"],
    // POSIX shells read `\` as an escape, not a path separator
    ["bash -c 'my\\tool --version'", "mytool"],
    // fish option values: separate, attached, and long, before the script
    ["fish -C 'set -x CI 1' -c 'git status'", "git"],
    ["fish -dcomplete -lc 'git status'", "git"],
    ["fish --debug-output fish.log -c 'git status'", "git"],
    // Bash's `-O` takes a shopt name; zsh's is a flag
    ["bash -O extglob -c 'git status'", "git"],
    ["zsh -O -c 'git status'", "git"],
    // zsh's `--emulate` takes the emulation mode as the next word
    ["zsh --emulate sh -c 'git status'", "git"],
    ["bash -n +n -c 'printf SHOULD_RUN'", "printf"],
  ])("unwraps shell scripts without executing them: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    ["sudo -u root pnpm test", "pnpm"],
    ["zsh script.sh -c 'git status'", "zsh"],
    ["my\\tool --version", "mytool"],
    ["a\\b\\c --version", "abc"],
    // PowerShell's call operator needs no space before a quoted executable
    ['&"C:\\Program Files\\Git\\cmd\\git.exe" status', "git.exe"],
    ["&'C:\\tools\\run.exe' -Release", "run.exe"],
    // a backtick is literal inside PowerShell single quotes
    ["&'C:\\tools\\my`tool.exe' -Release", "my`tool.exe"],
    ["bash -nc 'printf SHOULD_NOT_RUN'", "bash"],
    ["zsh +o exec -c 'printf SHOULD_NOT_RUN'", "zsh"],
  ])("preserves ordinary programs and actual shell launches: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    [".venv\\Scripts\\python.exe -m pytest", "python.exe"],
    ["node_modules\\.bin\\vitest run", "vitest"],
    ["bash -c 'my\\tool --version'", "mytool"],
  ])("reads bare backslash paths as Windows paths on a Windows host: %s", (command, program) => {
    expect(commandProgramName(command, true)).toBe(program);
  });

  it.each(["pwsh -NoProfile -Command -", "powershell -c -", "powershell.exe -File -"])(
    "does not take a PowerShell stdin marker for a program: %s",
    (command) => {
      expect(commandProgramName(command)).toBeNull();
    },
  );

  it.each([
    ["vp test && git status", "vp"],
    ["cd packages/client-runtime && vp test run", "vp"],
    ["# first comment\n  # second comment\ngit status", "git"],
    ["source ~/.nvm/nvm.sh && nvm use", "nvm"],
    ['DIR="$(python3 -c "import sys; print(sys.version)")" && pnpm test', null],
  ])("skips shell setup unless an assignment runs a command: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    ["arr[0]=1 git status", "git"],
    ["map[a[1]]+=x vp test", "vp"],
    ["bash -c 'arr[0]=1 git status'", "git"],
  ])("skips indexed array assignments before the program: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    ["timeout 10s python3 script.py", "python3"],
    ['script -qec "cd /app && pytest -q" /dev/null', "pytest"],
    ["script -q -a /dev/null git status", "git"],
    [`script --quiet --return -c "git status" /dev/null`, "git"],
    [`script -qc"npm test" /dev/null`, "npm"],
    ["nice make -j8", "make"],
    ['nice -n -5 python3 -c "print(1)"', "python3"],
    ["nice --adjustment=10 cargo test", "cargo"],
    ["nice -10 cargo test", "cargo"],
    ["nice -n 10 -- git status", "git"],
    ["time -p -- git status", "git"],
  ])("unwraps process-launch wrappers: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each(["nice -n 10", "nice -n invalid cargo"])(
    "keeps nice as the program without a valid wrapped command: %s",
    (command) => {
      expect(commandProgramName(command)).toBe("nice");
    },
  );

  it.each([
    ["! git diff --quiet", "git"],
    ["bash -c '! grep -q x f && npm test'", "grep"],
    // negation flips which branch runs, so a later branch must not supply the label
    ["! true || npm test", null],
  ])("labels a pipeline negated with `!` by its own program: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    "command -v git",
    "command -v rg || exit 1",
    "if test -f package.json; then vp test; fi",
  ])(
    "does not treat shell syntax, lookups, and commandless wrapper forms as executions: %s",
    (command) => {
      expect(commandProgramName(command)).toBeNull();
    },
  );

  it.each([
    ['>"" git status', "git"],
    ["2>'' git status", "git"],
    ['nohup >"" git status', "git"],
    ['command sudo >"" git status', "git"],
    ["command nohup 2>err git status", "git"],
    ["command nohup > out git status", "git"],
    ['command <<<"" -p git status', "git"],
    ['builtin <<<"" -- echo hi', "echo"],
  ])(
    "skips redirections, including empty quoted targets, before the program: %s",
    (command, program) => {
      expect(commandProgramName(command)).toBe(program);
    },
  );

  it.each([
    ["command -v pnpm >/dev/null && pnpm install", "pnpm"],
    ["command -pv node && node build.js", "node"],
    ["command -V rg >/dev/null 2>&1 || exit 1; rg TODO", "rg"],
  ])("labels the command after a lookup guard: %s", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });

  it.each([
    [String.raw`bash -lc 'cd x\ #tag; git --version'`, "git"],
    [String.raw`/bin/zsh -lc 'cd /tmp && cd x\;#tag && git --version'`, "git"],
    [String.raw`bash -lc 'cd x\\ #tag; git --version'`, null],
    // Bare commands may be PowerShell, where backslash escapes nothing.
    [String.raw`cd repo\ # note; git --version`, null],
    [String.raw`Set-Location C:\repo\ # note; git --version`, null],
    [String.raw`pwsh -Command 'cd C:\repo\ # note; git --version'`, null],
    [String.raw`bash -lc "pwsh -Command 'cd C:\repo\ # note; git --version'"`, null],
  ])(
    "keeps a hash after an escaped boundary out of comments only in POSIX shell scripts: %s",
    (command, program) => {
      expect(commandProgramName(command)).toBe(program);
    },
  );

  it("applies POSIX escapes to a bare command from a tool known to run a POSIX shell", () => {
    expect(commandProgramName(String.raw`cd x\ #tag; git --version`, false, "posix")).toBe("git");
    expect(commandProgramName(String.raw`cd x\\ #tag; git --version`, false, "posix")).toBeNull();
    // Git Bash on Windows still uses POSIX escapes when the tool reports shell: "posix".
    expect(commandProgramName(String.raw`cd x\ #tag; git --version`, true, "posix")).toBe("git");
    expect(
      commandProgramName(String.raw`pwsh -Command 'cd C:\repo\ # note; git --version'`, true),
    ).toBeNull();
  });

  it.each([
    // bash decodes an ANSI-C quoted delimiter, so the body ends at `EOF`
    ["cd repo <<$'E\\x4fF'\nbody\nEOF\ngit status", "git"],
    // `$$` is literal, so the quote after it is an ordinary one: the delimiter is `$$x`
    ["cd repo <<$$'x'\nbody\n$$x\ngit status", "git"],
  ])("labels the command after a heredoc: %j", (command, program) => {
    expect(commandProgramName(command)).toBe(program);
  });
});

describe("commandDisplayText with shell option terminators", () => {
  it.each([
    ['bash -eo pipefail -c "printf ok"', "printf ok"],
    ["zsh --emulate sh -c 'printf ok'", "printf ok"],
    [
      `bash -c "$(printf '%s' 'printf x; printf y')"`,
      `bash -c "$(printf '%s' 'printf x; printf y')"`,
    ],
    ["bash -c `cat script.sh`", "bash -c `cat script.sh`"],
    ["bash -c '$(printf x); `printf y`'", "$(printf x); `printf y`"],
    ["bash -o noexec -c 'printf SHOULD_NOT_RUN'", "bash -o noexec -c 'printf SHOULD_NOT_RUN'"],
    ["zsh --no-exec -c 'printf SHOULD_NOT_RUN'", "zsh --no-exec -c 'printf SHOULD_NOT_RUN'"],
    ["bash -n +n -c 'printf SHOULD_RUN'", "printf SHOULD_RUN"],
    ["zsh -n -o exec -c 'printf SHOULD_RUN'", "printf SHOULD_RUN"],
    ["zsh -n -o _EXEC_ -c 'printf SHOULD_RUN'", "printf SHOULD_RUN"],
    ["zsh -oextendedglob -c 'printf SHOULD_RUN'", "printf SHOULD_RUN"],
    ["zsh -onoexec -c 'printf SHOULD_NOT_RUN'", "zsh -onoexec -c 'printf SHOULD_NOT_RUN'"],
  ])("shows %j as %j", (input, expected) => {
    expect(commandDisplayText(input)).toBe(expected);
  });
});

describe("commandDisplayText with line continuations", () => {
  it("preserves a literal continuation inside a quoted expansion", () => {
    expect(commandDisplayText("bash -c \"echo ${x:-'a\\\nb'}\"")).toBe("echo ${x:-'a\\\nb'}");
  });

  it("strips a continuation after a quoted expansion", () => {
    expect(commandDisplayText('bash -c "echo ${HOME} A\\\nB"')).toBe("echo ${HOME} AB");
  });

  it("strips a continuation after a joined heredoc delimiter", () => {
    expect(commandDisplayText('bash -c "cat <<EOF\na\nEO\\\nF\n"')).toBe("cat <<EOF\na\nEOF");
  });

  it.each([
    ['bash -c "cat <<EO\\\nF\nhel\\\nlo\nEOF\n"', "cat <<EOF\nhello\nEOF"],
    ['bash -c "cat <<\\\n EOF\nhello\nEOF\n"', "cat << EOF\nhello\nEOF"],
    ['bash -c "cat <<\\"EO\\\nF\\"\nhello\nEOF\n"', 'cat <<"EOF"\nhello\nEOF'],
  ])("unwraps a heredoc with a continued delimiter word: %j", (input, expected) => {
    expect(commandDisplayText(input)).toBe(expected);
  });
});

describe("ANSI-C byte escapes", () => {
  it.each([
    ["bash -c $'caf\\xc3\\xa9 --version'", "café", "café --version"],
    ["bash -c $'caf\\303\\251 --version'", "café", "café --version"],
    ["bash -c $'echo \\xef\\xbb\\xbfhi'", "echo", "echo \uFEFFhi"],
  ])("decodes %j as UTF-8", (input, program, display) => {
    expect([commandProgramName(input), commandDisplayText(input)]).toEqual([program, display]);
  });
});

describe("fish command payloads", () => {
  it.each<[input: string, program: string | null, display?: string]>([
    ["fish -c'git status'", "git", "git status"],
    ["fish -lc'git status'", "git", "git status"],
    ["fish --command='git status'", "git", "git status"],
    ['fish -c"echo a\ngit status"', "echo", "echo a\ngit status"],
    ["fish -dcomplete -c'git status'", "git", "git status"],
    ["fish -c'git status' extra", "git"],
    ["fish -c'echo a' -c'echo b'", "echo"],
    ["fish --command=", null],
  ])("labels and displays %j", (input, program, display = input) => {
    expect([commandProgramName(input), commandDisplayText(input)]).toEqual([program, display]);
  });
});

describe("commandDisplayText with redacted Codex commands", () => {
  // Codex replaces secrets in command text before sending it
  // (codex-rs/secrets/src/sanitizer.rs). Usually the quoting survives.
  it("unwraps a redacted command whose quoting is intact", () => {
    expect(
      commandDisplayText(
        `/bin/zsh -lc 'curl -H "Authorization: Bearer [REDACTED_SECRET]" https://example.com'`,
      ),
    ).toBe('curl -H "Authorization: Bearer [REDACTED_SECRET]" https://example.com');
  });
});

describe("commandDisplayText with Windows shell wrappers", () => {
  it.each([
    [
      `"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command "Get-Date -Format 'yyyy-MM-dd HH:mm:ss'"`,
      "Get-Date -Format 'yyyy-MM-dd HH:mm:ss'",
    ],
    ['cmd.exe /c "npm test"', "npm test"],
    ['cmd.exe /c"npm test"', "npm test"],
    ["pwsh -NoProfile -Command -", "pwsh -NoProfile -Command -"],
  ])("shows %j as %j", (input, expected) => {
    expect(commandDisplayText(input)).toBe(expected);
  });
});

describe("commandHighlightLanguage", () => {
  it.each([
    ["& ./build.ps1 -Release", "powershell"],
    ["&'C:\\tools\\run.ps1'", "powershell"],
    ["&>/dev/null npm test", "shellscript"],
    ["&>>build.log make", "shellscript"],
    ["cd C:\\repo; & ./build.ps1", "powershell"],
    ["case $x in a) echo a;& b) echo b;; esac", "shellscript"],
  ] as const)("detects %s as %s", (command, language) => {
    expect(commandHighlightLanguage(command)).toBe(language);
  });
});
