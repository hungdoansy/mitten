#!/bin/sh
# PostToolUse hook for Edit and Write: formats the file just written with oxfmt, so an agent's
# edit never leaves `pnpm check` red over spacing. Formatting only: lint fixes can delete an
# import the agent is about to use. Never fails the tool call; `pnpm verify` is the real gate.
file=$(node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input?.file_path??"")}catch{}})' 2>/dev/null)
case "$file" in
  *.ts | *.tsx | *.js | *.mjs | *.cjs | *.json | *.css) ;;
  *) exit 0 ;;
esac
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
node_modules/.bin/oxfmt --write "$file" >/dev/null 2>&1
exit 0
