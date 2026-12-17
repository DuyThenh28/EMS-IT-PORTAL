import assert from "node:assert/strict";
import { notificationDedupeKey, notificationJobId } from "./notification-dedupe";

assert.equal(
  notificationDedupeKey("comment", "User@Example.com ", { request: { b: 2, a: 1 }, list: ["x", "y"] }),
  notificationDedupeKey("comment", " user@example.com", { list: ["x", "y"], request: { a: 1, b: 2 } })
);

assert.notEqual(
  notificationDedupeKey("comment", "user@example.com", { request: { a: 1 }, list: ["x", "y"] }),
  notificationDedupeKey("comment", "user@example.com", { request: { a: 1 }, list: ["y", "x"] })
);

assert.match(notificationJobId("email", "comment:user@example.com:abc"), /^email-[a-f0-9]{32}$/);
