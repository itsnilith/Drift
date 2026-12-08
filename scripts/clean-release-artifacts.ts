import { existsSync, rmSync, statSync } from "node:fs";
import path from "node:path";

if (process.platform !== "win32") process.exit(0);

const metadata = Bun.spawnSync(["cargo", "metadata", "--no-deps", "--format-version", "1"]);
if (metadata.exitCode !== 0) throw new Error(metadata.stderr.toString());
const release = path.join(JSON.parse(metadata.stdout.toString()).target_directory, "release");
const executable = path.join(release, "drift.exe");
const duplicate = path.join(release, "deps", "drift.exe");

if (existsSync(duplicate)) {
    const built = statSync(executable, { bigint: true });
    const linked = statSync(duplicate, { bigint: true });
    if (built.dev !== linked.dev || built.ino !== linked.ino) {
        throw new Error(`Expected ${duplicate} to be a hard link to ${executable}`);
    }
    rmSync(duplicate, { force: true });
    console.log(`Removed Cargo hard link: ${duplicate}`);
}

console.log(`Release executable: ${executable}`);
