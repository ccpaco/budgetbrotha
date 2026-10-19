// Runs the TypeScript compiler in watch mode and a static server side by side.
import { spawn } from "node:child_process";

const run = (cmd) => spawn(cmd, { stdio: "inherit", shell: true });

run("npx tsc --watch --preserveWatchOutput");
run("npx serve . -l 3000");
