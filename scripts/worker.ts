import { processNextJob } from "../lib/jobs";
import prisma from "../lib/prisma";
import { writeFile } from "node:fs/promises";

let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
console.log("LedgerGuard worker ready");
while (!stopping) {
  try {
    await writeFile(
      process.env.WORKER_HEARTBEAT ?? "/tmp/ledgerguard-worker-heartbeat",
      String(Date.now()),
    );
    if (!(await processNextJob()))
      await new Promise((resolve) => setTimeout(resolve, 750));
  } catch (e) {
    console.error(
      "Worker iteration failed:",
      e instanceof Error ? e.message : "unknown error",
    );
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
await prisma.$disconnect();
