import assert from "node:assert/strict";
import { requestBodyFingerprint } from "./request-idempotency";

assert.equal(
  requestBodyFingerprint({ b: 2, a: 1 }),
  requestBodyFingerprint({ a: 1, b: 2 })
);

assert.equal(
  requestBodyFingerprint({ a: 1, b: undefined }),
  requestBodyFingerprint({ a: 1 })
);

assert.notEqual(
  requestBodyFingerprint({ a: 1, list: ["x", "y"] }),
  requestBodyFingerprint({ a: 1, list: ["y", "x"] })
);

assert.equal(
  requestBodyFingerprint({ title: "Café" }),
  requestBodyFingerprint({ title: "Cafe\u0301" })
);

const circular: Record<string, unknown> = {};
circular.self = circular;
assert.throws(() => requestBodyFingerprint(circular), /Circular/);
