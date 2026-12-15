import mongoose from "mongoose";
import {
  LIVE_CHAT_ACTIVE_INDEX_NAME,
  LIVE_CHAT_COLLECTION_NAME,
  planActiveKeyBackfill,
  validateActiveIndex,
  type ActiveKeyDocument,
} from "../src/livechat-active-index.js";

/**
 * Idempotent deployment helper for the live-chat active-conversation index.
 *
 * Dry run (default): reads only, prints the plan.
 * Apply: `--apply` ends duplicate active conversations in place (history is
 * preserved), marks one canonical chat per customer as active, then creates
 * and verifies the unique partial index.
 *
 * It never deletes documents. It does not read or modify any environment file:
 * MONGODB_URI must already be set in the shell.
 */

const APPLY = process.argv.includes("--apply");

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.error(
      "MONGODB_URI is required. Set it in the environment for this command; no file is read or changed.",
    );
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(uri);
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB connection has no database handle");
    const collection = db.collection(LIVE_CHAT_COLLECTION_NAME);

    const documents = (await collection
      .find(
        {
          $or: [
            { status: { $in: ["WAITING", "ASSIGNED"] } },
            // An ended chat with a stale guard value blocks the unique index.
            { status: "ENDED", activeKey: "ACTIVE" },
          ],
        },
        {
          projection: {
            _id: 1,
            tenantId: 1,
            customerId: 1,
            status: 1,
            assignedAgentId: 1,
            lastMessageAt: 1,
            activeKey: 1,
          },
        },
      )
      .toArray()) as unknown as ActiveKeyDocument[];

    const plan = planActiveKeyBackfill(documents);
    const activeScanned = documents.filter((document) => document.status !== "ENDED").length;
    console.log(`Active conversations scanned: ${activeScanned}`);
    console.log(`Customers with active chats: ${plan.groups}`);
    console.log(`Canonical conversations to keep: ${plan.canonical.length}`);
    console.log(`Duplicate active conversations to end in place: ${plan.duplicates.length}`);
    console.log(`Canonical conversations missing activeKey: ${plan.needsActiveKey.length}`);
    console.log(`Ended conversations with stale activeKey: ${plan.staleEnded.length}`);

    const existingIndexes = await collection.indexes().catch(() => []);
    const existingCheck = validateActiveIndex(existingIndexes);
    console.log(
      existingCheck.ok
        ? `Index ${LIVE_CHAT_ACTIVE_INDEX_NAME} is already present and valid.`
        : `Index check: ${existingCheck.error}`,
    );

    if (!APPLY) {
      console.log("Dry run only. Re-run with --apply to backfill and create the index.");
      return;
    }

    const now = new Date();
    const operations = [
      ...plan.duplicates.map((id) => ({
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(id) },
          update: {
            $set: {
              status: "ENDED",
              endedAt: now,
              activeKey: null,
              // The chat is over: it must not keep an assigned agent.
              assignedAgentId: null,
              updatedAt: now,
            },
          },
        },
      })),
      ...plan.needsActiveKey.map((id) => ({
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(id) },
          update: { $set: { activeKey: "ACTIVE", updatedAt: now } },
        },
      })),
      ...plan.staleEnded.map((id) => ({
        updateOne: {
          filter: {
            _id: new mongoose.Types.ObjectId(id),
            status: "ENDED",
            activeKey: "ACTIVE",
          },
          update: { $set: { activeKey: null, updatedAt: now } },
        },
      })),
    ];

    if (operations.length > 0) {
      const result = await collection.bulkWrite(operations, { ordered: true });
      console.log(`Conversations updated: ${result.modifiedCount}`);
    } else {
      console.log("No conversation updates needed.");
    }

    try {
      await collection.createIndex(
        { tenantId: 1, customerId: 1, activeKey: 1 },
        {
          name: LIVE_CHAT_ACTIVE_INDEX_NAME,
          unique: true,
          partialFilterExpression: { activeKey: "ACTIVE" },
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/E11000|duplicate key/i.test(message)) {
        throw new Error(
          `Index creation failed because duplicate active conversations remain. ` +
            `Re-run the dry run, inspect the duplicates, then re-run with --apply. MongoDB said: ${message}`,
        );
      }
      throw new Error(
        `Index creation failed: ${message}. Inspect existing indexes with ` +
          `db.${LIVE_CHAT_COLLECTION_NAME}.getIndexes() before retrying.`,
      );
    }

    const verified = validateActiveIndex(await collection.indexes());
    if (!verified.ok) throw new Error(`Index verification failed: ${verified.error}`);
    console.log(`Verified unique partial index ${LIVE_CHAT_ACTIVE_INDEX_NAME}.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
